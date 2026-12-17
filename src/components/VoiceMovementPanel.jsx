import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, AlertTriangle } from 'lucide-react'
import MovementForm from './MovementForm'
import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import { parseVoiceCommand } from '../lib/ledger/voiceParser'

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
  const [selectedDebtId, setSelectedDebtId] = useState('')
  const [selectedGoalId, setSelectedGoalId] = useState('')
  const [parseError, setParseError] = useState('')
  const draftKeyRef = useRef(0)

  const handleParse = (raw) => {
    const trimmed = String(raw || '').trim()
    if (!trimmed) {
      setParseError('Di o escribe un comando primero')
      return
    }
    setParseError('')
    const result = parseVoiceCommand(trimmed, data)
    setParsed(result)
    setSelectedDebtId(result.draft.debt_id || '')
    setSelectedGoalId(result.draft.savings_goal_id || '')
    draftKeyRef.current += 1
    setStep('draft')
  }

  const speech = useSpeechRecognition({ lang: 'es-VE' })

  // La transcripción confirmada alimenta el campo editable; ya no se
  // interpreta automáticamente al terminar de hablar.
  useEffect(() => {
    if (speech.transcript) setText(speech.transcript)
  }, [speech.transcript])

  const backToInput = () => {
    speech.reset()
    setStep('input')
    setParsed(null)
    setParseError('')
    setSelectedDebtId('')
    setSelectedGoalId('')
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

  const examples = [
    'Gasté 120 bolívares en comida con pago móvil',
    'Recibí 50 USDT por freelance en Binance Pay',
    'Cambié 100 USDT a bolívares a 52,30',
    'Aporté 30 USDT a la meta Laptop',
  ]

  if (step === 'input') {
    return (
      <div className="space-y-3.5">
        <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-border bg-surface-subtle/50 p-4 text-center">
          <button
            type="button"
            disabled={!speech.supported || speech.starting}
            onClick={() => (speech.listening ? speech.stop() : speech.start())}
            className={`flex h-14 w-14 items-center justify-center rounded-full transition ${
              speech.listening
                ? 'animate-pulse bg-negative text-white'
                : 'bg-accent text-accent-ink hover:bg-accent-hover'
            } disabled:cursor-not-allowed disabled:opacity-40`}
            aria-label={
              speech.starting
                ? 'Iniciando micrófono'
                : speech.listening
                ? 'Detener grabación'
                : 'Grabar voz'
            }
          >
            {speech.listening ? (
              <MicOff className="h-5 w-5" />
            ) : (
              <Mic className="h-5 w-5" />
            )}
          </button>
          <p className="text-xs font-medium text-ink">
            {speech.starting
              ? 'Iniciando micrófono…'
              : speech.listening
              ? 'Escuchando… habla ahora'
              : speech.supported
              ? 'Toca el micrófono y dicta el movimiento'
              : 'Tu navegador no soporta voz; escribe el comando abajo.'}
          </p>
          <p className="text-[11px] text-ink-subtle">
            Habla o escribe; nunca se guarda sin tu confirmación.
          </p>
        </div>

        {speech.error && (
          <p className="rounded-xl bg-negative-soft px-3 py-2 text-xs font-medium text-negative">
            {speech.error}
          </p>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            Comando (editable)
          </label>
          <textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
          />
          <p className="mt-1 text-[11px] text-ink-subtle">
            Transcripción en vivo:{' '}
            {[speech.transcript, speech.interim].filter(Boolean).join(' ') || '—'}
          </p>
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

        <div className="rounded-xl border border-dashed border-border p-3">
          <p className="text-[11px] font-semibold text-ink-muted">Ejemplos</p>
          <ul className="mt-1 space-y-1 text-[11px] text-ink-subtle">
            {examples.map((ex) => (
              <li key={ex}>
                <button
                  type="button"
                  onClick={() => setText(ex)}
                  className="text-left hover:text-accent hover:underline"
                >
                  “{ex}”
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    )
  }

  if (!draft) return null

  return (
    <div className="space-y-3">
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
              category_id: draft.category_id,
              method_id: draft.method_id,
              fee_amount: draft.fee_amount,
              date: draft.date,
              note: draft.note,
              rate_used: draft.rate_used,
              bcv_rate_used: draft.bcv_rate_used,
              replenish: draft.replenish,
            }}
            submitLabel="Confirmar movimiento"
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
