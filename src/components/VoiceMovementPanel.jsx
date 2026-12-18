import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Mic,
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  Trash2,
  Play,
  Keyboard,
  Sparkles,
  Check,
  X,
  Loader2,
} from 'lucide-react'
import MovementForm from './MovementForm'
import VoiceBatchReview from './VoiceBatchReview'
import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import { useCloudRecorder } from '../hooks/useCloudRecorder'
import { useElapsedSeconds, formatElapsed } from '../hooks/useElapsedSeconds'
import { useBrowserAudioLevel } from '../hooks/useBrowserAudioLevel'
import {
  primeAudio,
  playStart,
  playAccept,
  playCancel,
  vibrate,
} from '../lib/audioFeedback'
import { parseVoiceCommand, parseVoiceCommands } from '../lib/ledger/voiceParser'
import { buildKeyterms } from '../lib/ledger/voiceKeyterms'
import { getDebtStatesMap, getGoalStatesMap } from '../lib/ledger/selectors'
import { MOVEMENT_TYPE_LABELS, CURRENCY_LABELS } from '../lib/ledger/constants'
import { formatInputNumber } from '../lib/formatters'
import { now, recordSample } from '../lib/perf'

// Referencias estables para el paso de entrada: evitar recalcular estados y
// crear arrays nuevos en cada render.
const EMPTY_STATE_MAP = new Map()
const EMPTY_OPTIONS = []
const BAR_GAINS = [0.55, 0.85, 1, 0.75, 0.5]

export default function VoiceMovementPanel({
  data,
  derived = null,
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

  // --- Flujo de grabación: tocar para grabar → Aceptar / Cancelar ------------
  const [starting, setStarting] = useState(false)
  const startTokenRef = useRef(0)

  const isRecording = cloudActive ? cloud.recording : speech.listening
  const transcribing = cloudActive && cloud.uploading
  const busyStarting = starting || (!cloudActive && speech.starting)
  // El cronómetro sigue activo mientras se transcribe: así conserva el valor
  // final en vez de volver a 0:00 entre "grabando" y "transcribiendo".
  const elapsed = useElapsedSeconds(isRecording || transcribing, {
    frozen: transcribing,
  })
  const browserLevel = useBrowserAudioLevel(!cloudActive && isRecording)
  // Fase 4: el nivel se pinta por CSS (`--audio-level`), sin estado de React.
  // La ref apunta al contenedor de barras del visualizador.
  const levelHostRef = cloudActive ? cloud.hostRef : browserLevel.hostRef
  const hasRealLevel = cloudActive ? cloud.levelAvailable : browserLevel.available

  // Perfil fijo por barra para que el visualizador se vea orgánico.

  const beginRecording = async () => {
    if (isRecording || busyStarting || transcribing) return
    // AudioContext debe crearse dentro del gesto del usuario (iOS/Safari).
    primeAudio()
    playStart()
    vibrate(20)
    const token = (startTokenRef.current += 1)
    setStarting(true)
    try {
      if (cloudActive) {
        // Guarda el texto actual: la transcripción lo acumula, no lo pierde.
        cloudBaseRef.current = text
        const ok = await cloud.start({ keyterms })
        // Si el usuario canceló mientras el permiso estaba pendiente, se
        // descarta la grabación recién abierta.
        if (startTokenRef.current !== token) {
          cloud.reset()
          return
        }
        if (!ok) playCancel()
      } else {
        const ok = speech.start({ append: true, baseText: text })
        if (startTokenRef.current !== token) {
          speech.reset()
          return
        }
        if (!ok) playCancel()
      }
    } finally {
      if (startTokenRef.current === token) setStarting(false)
    }
  }

  const acceptRecording = () => {
    if (!isRecording) return
    playAccept()
    vibrate(10)
    if (cloudActive) cloud.stop()
    else speech.stop()
  }

  const cancelRecording = useCallback(() => {
    if (!isRecording && !starting) return
    // Invalida cualquier arranque en curso (permiso de micrófono pendiente).
    startTokenRef.current += 1
    playCancel()
    cloudBaseRef.current = ''
    setStarting(false)
    if (cloudActive) cloud.reset()
    else speech.reset()
  }, [cloudActive, cloud, speech, isRecording, starting])

  // Escape en escritorio cancela la grabación.
  useEffect(() => {
    if (!isRecording) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') cancelRecording()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isRecording, cancelRecording])

  const announce = busyStarting
    ? 'Preparando micrófono'
    : isRecording
    ? 'Grabando'
    : transcribing
    ? 'Transcribiendo'
    : ''


  const draft = parsed?.draft
  const debtModes =
    draft?.type === 'debt_payment' || draft?.type === 'debt_collection'
  const savingsModes =
    draft?.type === 'savings_deposit' || draft?.type === 'savings_withdrawal'

  // Mismo filtro que el parser: las deudas saldadas y las metas completadas
  // no se ofrecen para nuevos abonos o aportes. Se reutiliza el índice
  // compartido cuando la sección lo pasa.
  //
  // Fase 4: en el paso de entrada no se calcula nada. Antes el panel recorría
  // deudas, metas y movimientos al montarse aunque el usuario solo fuera a
  // escribir. Ahora el estado se deriva únicamente al llegar al borrador.
  const needsDraftStates = step === 'draft'
  const debtStates = useMemo(
    () =>
      !needsDraftStates
        ? EMPTY_STATE_MAP
        : derived?.debtStates || getDebtStatesMap(data.debts || [], data.movements || []),
    [needsDraftStates, derived, data.debts, data.movements]
  )
  const goalStates = useMemo(
    () =>
      !needsDraftStates
        ? EMPTY_STATE_MAP
        : derived?.goalStates ||
          getGoalStatesMap(
            data.savings_goals || [],
            data.movements || [],
            data.movement_legs || []
          ),
    [needsDraftStates, derived, data.savings_goals, data.movements, data.movement_legs]
  )

  const debtOptions = !needsDraftStates
    ? EMPTY_OPTIONS
    : (data.debts || []).filter(
        (d) =>
          !d.archived_at &&
          (debtStates.get(d.id)?.remaining || 0) > 0.005 &&
          (draft?.type === 'debt_payment'
            ? (d.direction || 'payable') === 'payable'
            : d.direction === 'receivable')
      )
  const goalOptions = !needsDraftStates
    ? EMPTY_OPTIONS
    : (data.savings_goals || []).filter(
        (g) => !g.archived_at && !goalStates.get(g.id)?.completed
      )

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
          <div className="flex w-full flex-col items-center gap-2.5 select-none">
          <span className="sr-only" aria-live="polite">{announce}</span>
          {isRecording || busyStarting || transcribing ? (
            <div className="flex flex-col items-center gap-3">
              <div className="relative flex h-20 w-20 items-center justify-center">
                {/* Anillos de pulso: solo mientras se graba de verdad */}
                {isRecording && (
                  <>
                    <span className="motion-pulse pointer-events-none absolute inset-0 rounded-full bg-accent/25" aria-hidden="true" />
                    <span
                      className="motion-pulse pointer-events-none absolute inset-0 rounded-full bg-accent/20"
                      style={{ animationDelay: '1s' }}
                      aria-hidden="true"
                    />
                  </>
                )}
                {/* Botón que hace morph al hablar: nunca scale(0) */}
                <div
                  className={`motion-fade relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-accent text-accent-ink shadow-lg transition-[transform,opacity] duration-[220ms] ease-[var(--motion-ease-out)] ${
                    isRecording ? 'scale-100' : 'scale-95 opacity-70'
                  }`}
                  aria-hidden="true"
                >
                  {transcribing || busyStarting ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    <div
                      ref={levelHostRef}
                      className="flex h-8 items-end gap-[3px]"
                      data-has-level={hasRealLevel ? 'true' : 'false'}
                    >
                      {BAR_GAINS.map((gain, i) => (
                        <span
                          key={i}
                          className="audio-bar w-[3px] origin-bottom rounded-full bg-accent-ink transition-transform duration-100 ease-linear"
                          style={{ height: '100%', '--audio-gain': gain }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    transcribing || busyStarting ? 'bg-ink-subtle' : 'bg-negative animate-pulse'
                  }`}
                  aria-hidden="true"
                />
                <span>{transcribing ? 'Transcribiendo' : busyStarting ? 'Preparando micrófono' : 'Grabando'}</span>
                <span className="tabular-nums font-medium text-ink-muted">
                  {formatElapsed(elapsed)}
                  {cloudActive ? ` / ${formatElapsed(cloud.maxSeconds)}` : ''}
                </span>
              </div>

              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={cancelRecording}
                  disabled={transcribing}
                  aria-label="Cancelar grabación"
                  className="press flex h-11 w-11 items-center justify-center rounded-full border border-negative/40 bg-surface text-negative hover:bg-negative-soft disabled:opacity-40"
                >
                  <X className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={acceptRecording}
                  disabled={transcribing || busyStarting}
                  aria-label="Aceptar grabación"
                  className="press flex h-11 w-11 items-center justify-center rounded-full bg-accent text-accent-ink shadow-md hover:bg-accent-hover disabled:opacity-50"
                >
                  {transcribing ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Check className="h-5 w-5" />
                  )}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={cloudActive ? !cloudReady : !canStart}
              onClick={beginRecording}
              aria-label={
                cloudActive
                  ? 'Toca para dictar con voz precisa'
                  : 'Toca para dictar con el micrófono del navegador'
              }
              style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
              className="press flex h-[72px] w-[72px] select-none items-center justify-center rounded-full bg-accent text-accent-ink shadow-lg hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Mic className="h-7 w-7" />
            </button>
          )}
          <p className="text-xs font-medium text-ink">
            {isRecording
              ? 'Habla ahora; pulsa ✓ para continuar'
              : transcribing
              ? 'Transcribiendo tu grabación…'
              : busyStarting
              ? 'Preparando micrófono…'
              : cloudActive
              ? !cloudReady
                ? 'Este navegador no puede grabar. Usa el micrófono del navegador.'
                : hasText
                ? 'Toca para seguir dictando'
                : 'Toca para dictar'
              : !speech.secureContext
              ? 'La voz requiere HTTPS o localhost; escribe el comando abajo.'
              : speech.supported
              ? hasText
                ? 'Toca para seguir dictando'
                : 'Toca para dictar el movimiento'
              : 'Tu navegador no soporta voz; escribe el comando abajo.'}
          </p>
          {!isRecording && !transcribing && !busyStarting && (
            <p className="text-[11px] text-ink-subtle">
              Toca para grabar. Luego decide con Aceptar o Cancelar. Esc cancela.
            </p>
          )}
          {/* El modo alternativo solo se ofrece cuando es útil: sin conexión
              o cuando el modo principal no está disponible. */}
          {(cloudActive ? !cloudReady || offline : !offline && cloudReady) && (
            <button
              type="button"
              onClick={toggleCloud}
              disabled={cloud.busy || speech.listening}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[10px] font-medium text-ink-muted transition hover:bg-surface-subtle hover:text-ink disabled:opacity-40"
            >
              <Sparkles className="h-3 w-3" />
              {cloudActive ? 'Usar voz del navegador' : 'Usar voz precisa'}
            </button>
          )}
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
                ? `Grabando… ${formatElapsed(elapsed)}`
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
              onClick={cloudActive ? beginRecording : handleRetry}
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
          className="press w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover"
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
            derived={derived}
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
