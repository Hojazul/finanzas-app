import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Mic,
  MicOff,
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  Trash2,
  Play,
  Keyboard,
  Sparkles,
  Check,
} from 'lucide-react'
import MovementForm from './MovementForm'
import VoiceBatchReview from './VoiceBatchReview'
import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import { useCloudRecorder } from '../hooks/useCloudRecorder'
import { parseVoiceCommand, parseVoiceCommands } from '../lib/ledger/voiceParser'
import { buildKeyterms } from '../lib/ledger/voiceKeyterms'
import { MOVEMENT_TYPE_LABELS, CURRENCY_LABELS } from '../lib/ledger/constants'
import { formatInputNumber } from '../lib/formatters'

export default function VoiceMovementPanel({
  data,
  rate,
  bcvRate,
  actions,
  onCompleted,
}) {
  const [step, setStep] = useState('input') // input | draft
  const [text, setText] = useState('')
  const [parsed, setParsed] = useState(null)
  const [batch, setBatch] = useState(null)
  const [selectedDebtId, setSelectedDebtId] = useState('')
  const [selectedGoalId, setSelectedGoalId] = useState('')
  const [parseError, setParseError] = useState('')
  const [needsAlternatives, setNeedsAlternatives] = useState(false)
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  )
  const [useCloud, setUseCloud] = useState(() => {
    // Voz precisa por defecto; si el usuario eligió navegador, se respeta.
    if (typeof window === 'undefined') return true
    try {
      return window.localStorage.getItem('finanzas_voice_mode') !== 'browser'
    } catch {
      return true
    }
  })
  const draftKeyRef = useRef(0)
  const textRef = useRef(null)

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const on = () => setOffline(false)
    const off = () => setOffline(true)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  const handleParse = (raw) => {
    const trimmed = String(raw || '').trim()
    if (!trimmed) {
      setParseError('Di o escribe un comando primero')
      return
    }
    setParseError('')
    // Primero se intenta interpretar como lote: si la frase describe varias
    // operaciones, se muestran en tarjetas para revisarlas y guardarlas juntas.
    const multi = parseVoiceCommands(trimmed, data)
    if (multi.segments.length > 1) {
      setBatch(multi)
      setParsed(null)
      setStep('draft')
      return
    }
    setBatch(null)
    const result = parseVoiceCommand(trimmed, data)
    setParsed(result)
    // Alternativas como sugerencias: solo si la interpretación principal
    // tiene advertencias o campos faltantes y el navegador devolvió otras.
    setNeedsAlternatives(
      Boolean(speech.alternatives.length) &&
        (result.warnings.length > 0 || result.missing.length > 0)
    )
    setSelectedDebtId(result.draft.debt_id || '')
    setSelectedGoalId(result.draft.savings_goal_id || '')
    draftKeyRef.current += 1
    setStep('draft')
  }

  const useAlternative = (alt) => {
    setText(alt)
    handleParse(alt)
  }

  const speech = useSpeechRecognition()
  const cloud = useCloudRecorder()

  // El texto que llega de la nube se convierte en el comando editable.
  // Si ya había texto (seguir dictando), se acumula en vez de reemplazarlo.
  const cloudBaseRef = useRef('')
  useEffect(() => {
    if (!cloud.transcript) return
    const base = cloudBaseRef.current.trim()
    const incoming = cloud.transcript.trim()
    cloudBaseRef.current = ''
    setText(base && incoming ? `${base} ${incoming}` : incoming || base)
  }, [cloud.transcript])

  // La transcripción confirmada alimenta el campo editable; ya no se
  // interpreta automáticamente al terminar de hablar.
  useEffect(() => {
    if (speech.transcript) setText(speech.transcript)
  }, [speech.transcript])

  const hasText = Boolean(text.trim())

  // Seguir dictando: acumula la nueva frase sobre el texto actual.
  const handleContinue = () => {
    speech.start({ append: true, baseText: text })
  }

  const handleRetry = () => {
    speech.start({ append: false })
  }

  const handleClear = () => {
    speech.reset()
    cloud.reset()
    setText('')
    setParseError('')
  }

  const backToInput = () => {
    speech.reset()
    cloud.reset()
    setStep('input')
    setParsed(null)
    setBatch(null)
    setParseError('')
    setSelectedDebtId('')
    setSelectedGoalId('')
  }

  // Vocabulario para Deepgram: términos del dominio + nombres reales del
  // usuario (cuentas, metas, deudas, métodos) para que priorice esas palabras.
  const keyterms = buildKeyterms(data)

  const cloudActive = useCloud
  const isRecording = cloudActive ? cloud.recording : speech.listening
  const toggleCloud = () => {
    if (cloud.busy) return
    // Los dos micrófonos son excluyentes.
    if (speech.listening) speech.stop()
    const next = !useCloud
    setUseCloud(next)
    cloud.reset()
    try {
      window.localStorage.setItem(
        'finanzas_voice_mode',
        next ? 'cloud' : 'browser'
      )
    } catch {
      // ignore
    }
  }

  const handleCloudMic = async () => {
    if (cloud.recording) {
      cloud.stop()
      return
    }
    if (cloud.busy) return
    await cloud.start({ keyterms })
  }

  // --- Descarte de la grabación en curso ------------------------------------
  // Al tocar el micrófono se envía, así que hace falta una salida explícita
  // para cuando el dictado salió mal.
  const discardRecording = useCallback(() => {
    if (cloudActive) cloud.reset()
    else speech.reset()
    setDiscardConfirm(false)
  }, [cloudActive, cloud, speech])

  const [discardConfirm, setDiscardConfirm] = useState(false)
  const [holdActive, setHoldActive] = useState(false)
  const [holdProgress, setHoldProgress] = useState(0)
  // El candado permite dictar sin mantener el dedo pulsado.
  const [locked, setLocked] = useState(false)
  // Ignora el click que el navegador dispara después de un gesto táctil.
  const suppressClickRef = useRef(false)
  // Detección de dispositivo táctil: (pointer: coarse) es fiable en móviles.
  const [isTouchDevice] = useState(() => {
    if (typeof window === 'undefined') return false
    try {
      return (
        window.matchMedia?.('(pointer: coarse)')?.matches ||
        'ontouchstart' in window
      )
    } catch {
      return false
    }
  })

  // Escape también descarta mientras se graba.
  useEffect(() => {
    if (!isRecording) {
      setDiscardConfirm(false)
      return undefined
    }
    const onKey = (e) => {
      if (e.key === 'Escape') discardRecording()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isRecording, discardRecording])

  // --- Gesto móvil: mantener pulsado para grabar, deslizar arriba cancela ---
  const HOLD_THRESHOLD = 80 // px de desplazamiento vertical para cancelar
  const holdRef = useRef({ active: false, startY: 0, cancelled: false, started: 0 })

  // El contenedor sobrevive al cambio a "grabando"; el botón del micrófono no.
  // Por eso los listeners viven en el contenedor y el botón solo los dispara.
  const holdAreaRef = useRef(null)

  const beginRecording = async () => {
    if (cloudActive) {
      // Guarda el texto actual: la transcripción de la nube lo reemplaza y
      // ese texto debe acumularse, no perderse.
      cloudBaseRef.current = text
      await cloud.start({ keyterms })
    } else {
      // "Seguir dictando": el audio nuevo se acumula sobre el texto existente.
      await speech.start({ append: true, baseText: text })
    }
  }

  const abortRecording = () => {
    if (cloudActive) cloud.reset()
    else speech.reset()
  }

  const finishRecording = () => {
    // Llamar sin condición: el closure puede tener un `recording` desfasado.
    if (cloudActive) cloud.stop()
    else speech.stop()
  }

  /**
   * El permiso del micrófono tarda: si el dedo se suelta antes de que
   * `start()` resuelva, la grabación arrancaría después de soltar y seguiría
   * sola. Se guarda la intención y se aplica en cuanto `start()` termina.
   */
  const intentRef = useRef(null)
  const beginWithIntent = async () => {
    intentRef.current = 'pending'
    await beginRecording()
    const pending = intentRef.current
    intentRef.current = null
    if (pending === 'stop') finishRecording()
    else if (pending === 'abort') abortRecording()
  }
  const requestStop = () => {
    if (intentRef.current === 'pending') intentRef.current = 'stop'
    else finishRecording()
  }
  const requestAbort = () => {
    if (intentRef.current === 'pending') intentRef.current = 'abort'
    else abortRecording()
  }

  // Funciones y estado frescos para los listeners nativos (evita closures viejos).
  const handlersRef = useRef({})
  handlersRef.current = {
    begin: beginWithIntent,
    abort: requestAbort,
    finish: requestStop,
    isRecording,
    locked,
    busy: cloud.busy || speech.starting,
  }

  useEffect(() => {
    const el = holdAreaRef.current
    if (!el || !isTouchDevice) return undefined

    const insideMic = (target) =>
      target instanceof Element && Boolean(target.closest('[data-mic-trigger]'))

    const onStart = (e) => {
      // Solo si el dedo empezó sobre el botón del micrófono.
      if (!insideMic(e.target)) return
      if (handlersRef.current.busy) return
      // Clave: preventDefault en touchstart evita selección, menú y scroll.
      e.preventDefault()
      suppressClickRef.current = true
      // Si el click sintético nunca llega (el botón se desmonta al grabar),
      // el flag quedaría activo y se comería el siguiente toque. Se libera solo.
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 400)
      setLocked(false)
      const touch = e.touches?.[0]
      holdRef.current = {
        active: true,
        startY: touch?.clientY ?? 0,
        cancelled: false,
        started: Date.now(),
      }
      setHoldActive(true)
      setHoldProgress(0)
      if (!handlersRef.current.isRecording) handlersRef.current.begin()
    }

    const onMove = (e) => {
      if (!holdRef.current.active) return
      e.preventDefault()
      const touch = e.touches?.[0]
      if (!touch) return
      const dy = holdRef.current.startY - touch.clientY // arriba es positivo
      const ratio = Math.min(1, Math.max(0, dy / HOLD_THRESHOLD))
      setHoldProgress(ratio)
      if (ratio >= 1) holdRef.current.cancelled = true
    }

    const onEnd = () => {
      if (!holdRef.current.active) return
      const state = holdRef.current
      holdRef.current = { active: false, startY: 0, cancelled: false, started: 0 }
      setHoldActive(false)
      setHoldProgress(0)

      // Deslizar arriba cancela la grabación por completo.
      if (state.cancelled) {
        setLocked(false)
        handlersRef.current.abort()
        return
      }

      // Toque corto: fue accidental. Se aborta para no crear grabaciones fantasma.
      if (Date.now() - state.started < 400) {
        setLocked(false)
        handlersRef.current.abort()
        return
      }

      // Con candado activo, soltar no detiene la grabación.
      if (handlersRef.current.locked) return

      handlersRef.current.finish()
    }

    const onCancel = () => {
      if (!holdRef.current.active) return
      holdRef.current = { active: false, startY: 0, cancelled: false, started: 0 }
      setHoldActive(false)
      setHoldProgress(0)
      handlersRef.current.abort()
    }

    const onContext = (e) => {
      if (insideMic(e.target)) e.preventDefault()
    }

    el.addEventListener('touchstart', onStart, { passive: false })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd, { passive: false })
    el.addEventListener('touchcancel', onCancel, { passive: false })
    el.addEventListener('contextmenu', onContext)

    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onCancel)
      el.removeEventListener('contextmenu', onContext)
    }
  }, [isTouchDevice])

  const toggleLock = () => {
    const next = !locked
    setLocked(next)
    // Al desbloquear con el dedo levantado, se cierra la grabación.
    if (!next && !holdRef.current.active) finishRecording()
  }

  const draft = parsed?.draft
  const debtModes =
    draft?.type === 'debt_payment' || draft?.type === 'debt_collection'
  const savingsModes =
    draft?.type === 'savings_deposit' || draft?.type === 'savings_withdrawal'

  const debtOptions = (data.debts || []).filter(
    (d) =>
      !d.archived_at &&
      (draft?.type === 'debt_payment'
        ? (d.direction || 'payable') === 'payable'
        : d.direction === 'receivable')
  )
  const goalOptions = (data.savings_goals || []).filter((g) => !g.archived_at)

  const selectedDebt = debtModes
    ? (data.debts || []).find(
        (d) => d.id === (selectedDebtId || draft?.debt_id)
      ) || null
    : null
  const selectedGoal = savingsModes
    ? (data.savings_goals || []).find(
        (g) => g.id === (selectedGoalId || draft?.savings_goal_id)
      ) || null
    : null

  const canRenderForm =
    draft &&
    (!debtModes || selectedDebt) &&
    (!savingsModes || selectedGoal)

  if (step === 'input') {
    const canStart = speech.supported && speech.secureContext
    const cloudReady = cloud.supported
    return (
      <div className="space-y-3.5">
        <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-border bg-surface-subtle/50 p-4 text-center">
          <div
            ref={holdAreaRef}
            className="flex w-full flex-col items-center gap-2.5 select-none"
            style={{ touchAction: 'manipulation' }}
          >
          {isRecording ? (
            <div className="flex flex-col items-center gap-2">
              <div className="relative">
                <div
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-negative text-white shadow-lg"
                  aria-hidden="true"
                >
                  <MicOff className="h-5 w-5" />
                </div>
                {holdActive && holdProgress > 0 && (
                  <div
                    className="pointer-events-none absolute inset-0 rounded-full border-4 border-warning transition-opacity"
                    style={{ opacity: holdProgress }}
                    aria-hidden="true"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {isTouchDevice && (
                  <button
                    type="button"
                    onClick={toggleLock}
                    aria-pressed={locked}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                      locked
                        ? 'border-warning bg-warning-soft text-warning'
                        : 'border-border bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {locked ? 'Desbloquear' : 'Fijar'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={finishRecording}
                  className="rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
                >
                  <Check className="mr-1 inline h-3.5 w-3.5" />
                  Usar audio
                </button>
                {discardConfirm ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={discardRecording}
                      className="rounded-xl bg-negative px-3 py-2 text-xs font-semibold text-white"
                    >
                      Sí, descartar
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscardConfirm(false)}
                      className="rounded-xl border border-border bg-surface px-2.5 py-2 text-xs font-medium text-ink"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDiscardConfirm(true)}
                    className="rounded-xl border border-negative/40 bg-surface px-3.5 py-2 text-xs font-semibold text-negative transition hover:bg-negative-soft"
                  >
                    <Trash2 className="mr-1 inline h-3.5 w-3.5" />
                    Descartar
                  </button>
                )}
              </div>
            </div>
          ) : (
            <button
              data-mic-trigger
              type="button"
              disabled={
                cloudActive ? !cloudReady || cloud.uploading : !canStart || speech.starting
              }
              onClick={() => {
                // El gesto táctil ya gestionó la grabación; ignora el click
                // sintético que el navegador dispara al soltar.
                if (suppressClickRef.current) {
                  suppressClickRef.current = false
                  return
                }
                if (cloudActive) handleCloudMic()
                else speech.start({ append: true, baseText: text })
              }}
              style={{ touchAction: 'none', WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
              className="flex h-14 w-14 select-none items-center justify-center rounded-full bg-accent text-accent-ink transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
              aria-label={
                cloud.uploading
                  ? 'Transcribiendo'
                  : cloudActive
                  ? 'Mantén pulsado para grabar con voz precisa'
                  : 'Mantén pulsado para grabar'
              }
            >
              <Mic className="h-5 w-5" />
            </button>
          )}
          <p className="text-xs font-medium text-ink">
            {isRecording
              ? holdActive
                ? holdProgress >= 1
                  ? 'Suelta para cancelar'
                  : 'Suelta para enviar · desliza arriba para cancelar'
                : cloudActive
                ? `Grabando… ${cloud.seconds}s de ${cloud.maxSeconds}s`
                : 'Escuchando… habla ahora'
              : cloudActive
              ? cloud.uploading
                ? 'Transcribiendo…'
                : !cloudReady
                ? 'Este navegador no puede grabar. Usa el micrófono del navegador.'
                : hasText
                ? 'Mantén pulsado para seguir dictando'
                : 'Mantén pulsado y dicta; suelta para enviar'
              : speech.starting
              ? 'Iniciando micrófono…'
              : !speech.secureContext
              ? 'La voz requiere HTTPS o localhost; escribe el comando abajo.'
              : speech.supported
              ? hasText
                ? 'Mantén pulsado para seguir dictando'
                : 'Mantén pulsado y dicta el movimiento'
              : 'Tu navegador no soporta voz; escribe el comando abajo.'}
          </p>
          {!isRecording && !cloud.uploading && (
            <p className="text-[11px] text-ink-subtle">
              {isTouchDevice
                ? 'Mantén pulsado para grabar y suelta para enviar. Desliza hacia arriba para cancelar.'
                : 'Haz clic para iniciar y otra vez para detener. Esc descarta la grabación.'}
            </p>
          )}
          <p className="text-[11px] text-ink-subtle">
            Habla o escribe; nunca se guarda sin tu confirmación.
          </p>
          <p className="max-w-xs text-[10px] leading-snug text-ink-subtle">
            {cloudActive
              ? 'El audio se envía a un servicio de transcripción para convertirlo en texto. La app no guarda grabaciones.'
              : 'El audio lo procesa el servicio de voz de tu navegador; la app no guarda grabaciones.'}
          </p>
          <button
            type="button"
            onClick={toggleCloud}
            disabled={cloud.busy || speech.listening}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[10px] font-medium text-ink-muted transition hover:bg-surface-subtle hover:text-ink disabled:opacity-40"
          >
            <Sparkles className="h-3 w-3" />
            {cloudActive ? 'Usar voz del navegador' : 'Usar voz precisa'}
          </button>
          </div>
        </div>

        {(cloudActive ? cloud.error : speech.error) && (
          <p className="rounded-xl bg-negative-soft px-3 py-2 text-xs font-medium text-negative">
            {cloudActive ? cloud.error : speech.error}
          </p>
        )}

        {speech.errorCode === 'network' && (
          <p className="rounded-xl bg-warning-soft px-3 py-2 text-[11px] text-warning">
            Revisa tu conexión o VPN. También puedes seguir con el modo texto.
          </p>
        )}

        {offline && (
          <p className="rounded-xl bg-warning-soft px-3 py-2 text-[11px] text-warning">
            Sin conexión: el dictado por voz no funcionará hasta que vuelvas a
            estar en línea. Puedes escribir el comando.
          </p>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            Comando (editable)
          </label>
          <textarea
            ref={textRef}
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
          />
          <p className="mt-1 text-[11px] text-ink-subtle">
            {cloudActive ? (
              cloud.recording
                ? `Grabando… ${cloud.seconds}s de ${cloud.maxSeconds}s`
                : cloud.uploading
                ? 'Enviando audio para transcribir…'
                : hasText
                ? 'Texto listo para revisar e interpretar.'
                : 'Graba y el texto aparecerá aquí.'
            ) : (
              <>
                Transcripción en vivo:{' '}
                {[speech.transcript, speech.interim].filter(Boolean).join(' ') ||
                  '—'}
              </>
            )}
          </p>
          <p className="mt-1 text-[11px] text-ink-subtle">
            Puedes dictar varias operaciones a la vez: “gasté 5$ a Vivian por un yogur,
            compré 30$ BCV en comida y cambié 30 USDT a 1089,32”.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!cloudActive && speech.supported && !speech.listening && hasText && (
            <button
              type="button"
              disabled={!canStart || speech.starting}
              onClick={handleContinue}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:bg-surface-subtle disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" />
              Seguir dictando
            </button>
          )}
          {(cloudActive ? cloud.error : speech.error) && (
            <button
              type="button"
              disabled={
                cloudActive ? !cloud.supported || cloud.busy : !canStart || speech.starting
              }
              onClick={cloudActive ? () => handleCloudMic() : handleRetry}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:bg-surface-subtle disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reintentar
            </button>
          )}
          {!speech.supported && !cloud.supported && (
            <button
              type="button"
              onClick={() => textRef.current?.focus()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:bg-surface-subtle"
            >
              <Keyboard className="h-3.5 w-3.5" />
              Usar texto
            </button>
          )}
          {hasText && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Limpiar
            </button>
          )}
        </div>

        {parseError && (
          <p className="rounded-xl bg-negative-soft px-3 py-2 text-xs font-medium text-negative">
            {parseError}
          </p>
        )}

        <button
          type="button"
          onClick={() => handleParse(text)}
          className="w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover"
        >
          Interpretar comando
        </button>
      </div>
    )
  }

  if (!draft && batch) {
    return (
      <VoiceBatchReview
        parsed={batch}
        data={data}
        rate={rate}
        bcvRate={bcvRate}
        actions={actions}
        onCompleted={onCompleted}
        onBack={backToInput}
      />
    )
  }

  if (!draft) return null

  const typeLabel = MOVEMENT_TYPE_LABELS[draft.type] || draft.type
  const currencyHint =
    draft.amount_currency && draft.amount_currency !== 'VES'
      ? CURRENCY_LABELS[draft.amount_currency]
      : draft.amount_currency === 'VES'
      ? 'Bs.'
      : null
  const entityLabel =
    (debtModes && selectedDebt
      ? selectedDebt.creditor || selectedDebt.description
      : null) ||
    (savingsModes && selectedGoal ? selectedGoal.name : null) ||
    null
  const typeIsUnsure =
    parsed.warnings.some((w) => w.includes('No identifiqué')) ||
    (debtModes && !selectedDebt) ||
    (savingsModes && !selectedGoal)

  return (
    <div className="space-y-3">
      <div
        className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-xs ${
          typeIsUnsure
            ? 'bg-warning-soft text-warning'
            : 'bg-accent-soft text-accent'
        }`}
      >
        <span className="font-semibold">
          {typeIsUnsure ? 'Tipo por revisar' : 'Detectado'}
        </span>
        <span className="rounded-full bg-surface px-2 py-0.5 font-semibold text-ink">
          {typeLabel}
        </span>
        {entityLabel && (
          <span className="rounded-full bg-surface px-2 py-0.5 text-ink-muted">
            {entityLabel}
          </span>
        )}
        {currencyHint && (
          <span className="rounded-full bg-surface px-2 py-0.5 text-ink-muted">
            {draft.amount ? `${formatInputNumber(draft.amount)} ` : ''}
            {currencyHint}
          </span>
        )}
        {typeIsUnsure && (
          <span className="text-[11px]">
            No estoy seguro del tipo; revísalo antes de guardar.
          </span>
        )}
      </div>

      <div className="rounded-xl bg-surface-subtle/60 px-3 py-2 text-xs text-ink-muted">
        <p className="italic">“{parsed.transcript}”</p>
      </div>

      {parsed.warnings.length > 0 && (
        <div className="space-y-1 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
          {parsed.warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {parsed.missing.length > 0 && (
        <p className="rounded-xl bg-surface-subtle px-3 py-2 text-[11px] text-ink-muted">
          Faltó interpretar:{' '}
          <strong className="text-ink">{parsed.missing.join(', ')}</strong>.
          Complétalo en el formulario.
        </p>
      )}

      {needsAlternatives && speech.alternatives.length > 0 && (
        <div className="rounded-xl border border-dashed border-accent/40 bg-surface-subtle/60 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted">
            <Sparkles className="h-3.5 w-3.5" />
            ¿No era lo que dijiste? Prueba otra interpretación
          </p>
          <ul className="mt-1.5 space-y-1">
            {speech.alternatives.map((alt) => (
              <li key={alt}>
                <button
                  type="button"
                  onClick={() => useAlternative(alt)}
                  className="flex w-full items-start gap-1.5 rounded-lg px-2 py-1 text-left text-[11px] text-ink-subtle transition hover:bg-surface hover:text-accent"
                >
                  <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>“{alt}”</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {debtModes && !selectedDebt && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            ¿A qué deuda corresponde?
          </label>
          <select
            value={selectedDebtId}
            onChange={(e) => {
              setSelectedDebtId(e.target.value)
              draftKeyRef.current += 1
            }}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
          >
            <option value="">Selecciona una deuda</option>
            {debtOptions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.creditor} · {d.description}
              </option>
            ))}
          </select>
        </div>
      )}

      {savingsModes && !selectedGoal && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            ¿A qué apartado corresponde?
          </label>
          <select
            value={selectedGoalId}
            onChange={(e) => {
              setSelectedGoalId(e.target.value)
              draftKeyRef.current += 1
            }}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
          >
            <option value="">Selecciona un apartado</option>
            {goalOptions.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.currency})
              </option>
            ))}
          </select>
        </div>
      )}

      {debtModes && debtOptions.length === 0 && (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
          No hay deudas abiertas de ese tipo. Regístrala primero en Deudas.
        </p>
      )}
      {savingsModes && goalOptions.length === 0 && (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
          No hay apartados activos. Crea uno primero en Ahorros.
        </p>
      )}

      {canRenderForm ? (
        <div className="border-t border-border pt-3">
          <MovementForm
            key={`${draftKeyRef.current}-${parsed.transcript}-${selectedDebt?.id || ''}-${selectedGoal?.id || ''}`}
            mode={draft.type}
            data={data}
            rate={rate}
            bcvRate={bcvRate}
            debt={selectedDebt}
            goal={selectedGoal}
            initial={{
              account_id: draft.account_id,
              target_account_id: draft.target_account_id,
              amount: draft.amount,
              amount_currency: draft.amount_currency,
              category_id: draft.category_id,
              method_id: draft.method_id,
              fee_amount: draft.fee_amount,
              date: draft.date,
              note: draft.note,
              rate_used: draft.rate_used,
              bcv_rate_used: draft.bcv_rate_used,
              replenish: draft.replenish,
            }}
            onCancel={backToInput}
            onSubmit={async (payload) => {
              const res = await actions.addMovement(payload)
              if (res.ok) onCompleted?.()
              return res
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={backToInput}
          className="w-full rounded-xl border border-border bg-surface-subtle py-2.5 text-sm font-medium text-ink"
        >
          Volver a dictar
        </button>
      )}

      {canRenderForm && (
        <button
          type="button"
          onClick={backToInput}
          className="w-full rounded-xl border border-border bg-surface-subtle py-2 text-xs font-medium text-ink-muted hover:text-ink"
        >
          Volver a dictar
        </button>
      )}
    </div>
  )
}
