import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import MovementForm from './MovementForm'
import { MOVEMENT_TYPE_LABELS, CURRENCY_LABELS } from '../lib/ledger/constants'
import { formatInputNumber } from '../lib/formatters'

function currencyLabel(currency) {
  if (!currency) return null
  if (currency === 'VES') return 'Bs.'
  return CURRENCY_LABELS[currency] || currency
}

function entityLabel(segment, data) {
  const draft = segment.draft
  if (draft.debt_id) {
    const debt = (data.debts || []).find((d) => d.id === draft.debt_id)
    return debt?.creditor || debt?.description || null
  }
  if (draft.savings_goal_id) {
    const goal = (data.savings_goals || []).find((g) => g.id === draft.savings_goal_id)
    return goal?.name || null
  }
  return null
}

function accountLabel(segment, data) {
  const draft = segment.draft
  if (!draft.account_id) return null
  const acc = (data.accounts || []).find((a) => a.id === draft.account_id)
  return acc?.name || null
}

function segmentStatus(segment) {
  if (segment.superseded) return 'skip'
  if (segment.saved) return 'saved'
  if (segment.error) return 'error'
  if (segment.missing.length > 0) return 'missing'
  if (segment.warnings.length > 0) return 'review'
  return 'ready'
}

const STATUS_STYLES = {
  ready: 'border-border bg-surface',
  review: 'border-warning/40 bg-warning-soft/40',
  missing: 'border-warning/50 bg-warning-soft/50',
  error: 'border-negative/50 bg-negative-soft/60',
  saved: 'border-positive/40 bg-positive-soft/50',
  skip: 'border-border bg-surface-subtle/40 opacity-60',
}

const STATUS_BADGE = {
  ready: { text: 'Listo', className: 'bg-accent-soft text-accent' },
  review: { text: 'Revisar', className: 'bg-warning-soft text-warning' },
  missing: { text: 'Falta completar', className: 'bg-warning-soft text-warning' },
  error: { text: 'Error', className: 'bg-negative-soft text-negative' },
  saved: { text: 'Guardado', className: 'bg-positive-soft text-positive' },
  skip: { text: 'No se intentó', className: 'bg-surface-subtle text-ink-subtle' },
}

export default function VoiceBatchReview({
  parsed,
  data,
  rate,
  bcvRate,
  actions,
  onCompleted,
  onBack,
}) {
  const [segments, setSegments] = useState(() => {
    const uids = (parsed.segments || []).map(
      (_, i) => `seg-${i}-${Math.random().toString(36).slice(2, 8)}`
    )
    return (parsed.segments || []).map((seg, i) => ({
      ...seg,
      uid: uids[i],
      // Las dependencias llegan por índice; se convierten a id estable para
      // que sigan siendo válidas si se quita una tarjeta.
      dependsOnUids: (seg.dependsOn || []).map((idx) => uids[idx]).filter(Boolean),
      saving: false,
      saved: false,
      error: '',
      superseded: false,
      editing: false,
    }))
  })
  const [openId, setOpenId] = useState(null)
  const [saving, setSaving] = useState(false)
  const [reorder, setReorder] = useState(true)
  const [confirmRemove, setConfirmRemove] = useState(null)
  const [confirmSaveAll, setConfirmSaveAll] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)

  const order = useMemo(() => {
    if (!reorder) return segments.map((_, i) => i)
    const exchanges = segments
      .map((seg, i) => ({ seg, i }))
      .filter(({ seg }) => seg.draft.type === 'exchange')
      .map(({ i }) => i)
    const rest = segments.map((seg, i) => i).filter((i) => !exchanges.includes(i))
    return [...exchanges, ...rest]
  }, [segments, reorder])

  const movedExchanges = useMemo(() => {
    if (!reorder) return 0
    return order.findIndex((idx) => segments[idx]?.draft.type !== 'exchange')
  }, [order, segments, reorder])

  const hasCriticalMissing = segments.some(
    (seg) => !seg.saved && seg.missing.length > 0
  )
  const confirmedCount = segments.filter((seg) => seg.saved || seg.payload).length
  const pendingCount = segments.filter((seg) => !seg.saved).length
  const unconfirmedCount = segments.filter((seg) => !seg.saved && !seg.payload).length

  // Resumen del lote para la confirmación: solo suma montos de una misma
  // moneda; mezclar USDT con Bs. daría un total falso.
  const pendingAmounts = segments
    .filter((seg) => !seg.saved)
    .map((seg) => ({
      amount: Number(seg.payload?.amount ?? seg.draft.amount) || 0,
      currency: seg.payload?.currency || seg.draft.amount_currency || seg.draft.currency,
    }))
  const currencies = [...new Set(pendingAmounts.map((p) => p.currency).filter(Boolean))]
  const uniformCurrency = currencies.length === 1 ? currencies[0] : null
  const totalToSave = uniformCurrency
    ? pendingAmounts
        .filter((p) => p.currency === uniformCurrency)
        .reduce((sum, item) => sum + item.amount, 0)
    : null
  const cur = uniformCurrency ? currencyLabel(uniformCurrency) || '' : ''

  const updateSegment = (index, patch) => {
    setSegments((prev) =>
      prev.map((seg, i) => (i === index ? { ...seg, ...patch } : seg))
    )
  }

  // Quitar una tarjeta del lote: es la salida cuando el dictado creó un
  // movimiento que no existe. Si no queda ninguna, se vuelve a dictar.
  const removeSegment = (index) => {
    const next = segments.filter((_, i) => i !== index)
    setOpenId(null)
    setConfirmRemove(null)
    if (next.length === 0) {
      onBack?.()
      return
    }
    setSegments(next)
  }

  const handleSave = async () => {
    if (saving || hasCriticalMissing || unconfirmedCount > 0) return
    setSaving(true)

    const pending = order.filter((index) => {
      const seg = segments[index]
      return seg && !seg.saved && seg.payload
    })

    // Los cambios se guardan en un primer pase para que los gastos que
    // dependen de ellos encuentren saldo. Un solo reload por pase.
    // Si el usuario desactivó el reordenamiento, se respeta el orden dictado.
    const exchangeIdxs = reorder
      ? pending.filter((i) => segments[i].draft.type === 'exchange')
      : []
    const restingIdxs = reorder
      ? pending.filter((i) => segments[i].draft.type !== 'exchange')
      : pending

    const failedExchanges = new Set()
    let okCount = 0
    let failCount = 0

    const mapResults = (idxs, result) => {
      const savedSet = new Set((result?.saved || []).map((s) => s.index))
      const errorMap = new Map((result?.failed || []).map((f) => [f.index, f.error]))
      idxs.forEach((segIndex, pos) => {
        if (savedSet.has(pos)) {
          updateSegment(segIndex, { saving: false, saved: true, error: '' })
          okCount += 1
        } else {
          if (segments[segIndex].draft.type === 'exchange') {
            failedExchanges.add(segments[segIndex].uid)
          }
          updateSegment(segIndex, {
            saving: false,
            error: errorMap.get(pos) || 'No se pudo guardar',
          })
          failCount += 1
        }
      })
    }

    if (exchangeIdxs.length) {
      exchangeIdxs.forEach((i) => updateSegment(i, { saving: true, error: '' }))
      mapResults(
        exchangeIdxs,
        await actions.addMovements(exchangeIdxs.map((i) => segments[i].payload))
      )
    }

    // Los dependientes de un cambio fallido no se intentan.
    const runnable = []
    restingIdxs.forEach((segIndex) => {
      const seg = segments[segIndex]
      const blockedUid = (seg?.dependsOnUids || []).find((uid) =>
        failedExchanges.has(uid)
      )
      if (blockedUid) {
        const depPos = segments.findIndex((s) => s.uid === blockedUid)
        updateSegment(segIndex, {
          superseded: true,
          error: `No se intentó: el cambio del movimiento ${depPos + 1} falló`,
        })
        failCount += 1
        return
      }
      runnable.push(segIndex)
    })

    if (runnable.length) {
      runnable.forEach((i) => updateSegment(i, { saving: true, error: '' }))
      mapResults(runnable, await actions.addMovements(runnable.map((i) => segments[i].payload)))
    }

    setSaving(false)
    if (failCount === 0 && okCount > 0) onCompleted?.()
  }

  const handleSaveOne = async (index) => {
    const seg = segments[index]
    if (!seg?.payload) {
      updateSegment(index, { error: 'Abre la tarjeta y revisa este movimiento' })
      return
    }
    updateSegment(index, { saving: true, error: '' })
    try {
      const res = await actions.addMovement(seg.payload)
      if (res?.ok) updateSegment(index, { saving: false, saved: true })
      else updateSegment(index, { saving: false, error: res?.error || 'No se pudo guardar' })
    } catch (err) {
      updateSegment(index, { saving: false, error: err?.message || 'No se pudo guardar' })
    }
  }

  const allSaved = segments.length > 0 && segments.every((seg) => seg.saved)

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-accent-soft px-3 py-2 text-xs text-accent">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Detecté {segments.length} movimientos</span>
          {confirmedCount > 0 && (
            <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-muted">
              {confirmedCount} de {segments.length} revisados
            </span>
          )}
          {hasCriticalMissing && (
            <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-warning">
              completa los pendientes
            </span>
          )}
        </div>
        <p className="mt-1 text-[11px] opacity-90">“{parsed.transcript}”</p>
      </div>

      {parsed.warnings?.length > 0 && (
        <div className="space-y-1 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
          {parsed.warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {movedExchanges > 0 && (
        <label className="flex items-start gap-2 rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-[11px] text-ink-muted">
          <input
            type="checkbox"
            checked={reorder}
            onChange={(e) => setReorder(e.target.checked)}
            className="mt-0.5 rounded border-border-strong accent-accent"
          />
          <span>
            Los <strong className="text-ink">cambios</strong> se guardarán primero para que
            los gastos encuentren saldo. Desactiva para respetar el orden dictado.
          </span>
        </label>
      )}

      <ul className="space-y-2">
        {segments.map((seg, index) => {
          const status = segmentStatus(seg)
          const badge = STATUS_BADGE[status]
          const typeLabel = MOVEMENT_TYPE_LABELS[seg.draft.type] || seg.draft.type
          const entity = entityLabel(seg, data)
          const account = accountLabel(seg, data)
          const cur = currencyLabel(seg.draft.amount_currency || seg.draft.currency)
          const isOpen = openId === index

          return (
            <li
              key={seg.uid || index}
              className={`rounded-xl border transition ${STATUS_STYLES[status]}`}
            >
              <div className="flex items-start gap-1 px-1.5">
                <button
                  type="button"
                  onClick={() => setOpenId(isOpen ? null : index)}
                  className="flex flex-1 items-start justify-between gap-2 px-1.5 py-2.5 text-left"
                  aria-expanded={isOpen}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-ink-subtle">
                        {index + 1}.
                      </span>
                      <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink">
                        {typeLabel}
                      </span>
                      {entity && (
                        <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-ink-muted">
                          {entity}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                      >
                        {badge.text}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-ink-muted">
                      {seg.draft.amount
                        ? `${formatInputNumber(seg.draft.amount)} ${cur || ''}`
                        : 'Sin monto'}
                      {account ? ` · ${account}` : ''}
                      {seg.draft.note ? ` · ${seg.draft.note}` : ''}
                    </p>
                    {seg.draft.type === 'exchange' && seg.draft.rate_used ? (
                      <p className="text-[11px] text-ink-subtle">
                        Tasa {formatInputNumber(seg.draft.rate_used)}
                      </p>
                    ) : null}
                    {seg.draft.type === 'exchange' &&
                    !seg.draft.target_account_id &&
                    seg.payload ? (
                      <p className="mt-0.5 text-[11px] text-warning">
                        Elige la cuenta destino en el cambio antes de guardar.
                      </p>
                    ) : null}
                  </div>
                  <ChevronDown
                    className={`mt-0.5 h-4 w-4 shrink-0 text-ink-subtle transition ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {!seg.saved && (
                  <div className="flex items-start pt-1.5">
                    {confirmRemove === index ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => removeSegment(index)}
                          className="rounded-lg bg-negative px-2 py-1 text-[10px] font-semibold text-white"
                        >
                          Quitar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemove(null)}
                          className="rounded-lg px-1.5 py-1 text-[10px] font-medium text-ink-muted"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemove(index)}
                        aria-label={`Quitar movimiento ${index + 1}`}
                        className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-negative-soft hover:text-negative"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {seg.error && (
                <p className="mx-3 mb-2 flex items-start gap-1.5 rounded-lg bg-negative-soft px-2 py-1.5 text-[11px] text-negative">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>{seg.error}</span>
                </p>
              )}

              {seg.missing.length > 0 && status !== 'error' && (
                <p className="mx-3 mb-2 rounded-lg bg-warning-soft px-2 py-1.5 text-[11px] text-warning">
                  Falta interpretar: <strong>{seg.missing.join(', ')}</strong>. Abre la
                  tarjeta para completarlo.
                </p>
              )}

              {isOpen && (
                <div className="border-t border-border px-3 py-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-ink-subtle italic">
                      “{seg.transcript}”
                    </p>
                    <div className="flex items-center gap-1.5">
                      {seg.saved ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-positive">
                          <Check className="h-3.5 w-3.5" /> Guardado
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSaveOne(index)}
                          disabled={!seg.payload || seg.saving}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-medium text-ink transition hover:bg-surface-subtle disabled:opacity-40"
                        >
                          {seg.saving ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="h-3 w-3" />
                          )}
                          Guardar solo este
                        </button>
                      )}
                    </div>
                  </div>

                  <MovementForm
                    key={seg.uid}
                    mode={seg.draft.type}
                    debt={
                      (data.debts || []).find((d) => d.id === seg.draft.debt_id) || null
                    }
                    goal={
                      (data.savings_goals || []).find(
                        (g) => g.id === seg.draft.savings_goal_id
                      ) || null
                    }
                    data={data}
                    rate={seg.draft.rate_used || rate}
                    bcvRate={bcvRate}
                    initial={{
                      account_id: seg.draft.account_id,
                      target_account_id: seg.draft.target_account_id,
                      amount: seg.draft.amount,
                      amount_currency: seg.draft.amount_currency,
                      category_id: seg.draft.category_id,
                      method_id: seg.draft.method_id,
                      fee_amount: seg.draft.fee_amount,
                      date: seg.draft.date,
                      note: seg.draft.note,
                      rate_used: seg.draft.rate_used,
                      bcv_rate_used: seg.draft.bcv_rate_used,
                    }}
                    submitLabel="Listo, añadir al lote"
                    allowInsufficientBalance
                    onCancel={() => setOpenId(null)}
                    onSubmit={async (payload) => {
                      updateSegment(index, {
                        payload,
                        error: '',
                        missing: [],
                        saved: false,
                      })
                      setOpenId(null)
                      return { ok: true }
                    }}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>

      <div className="flex flex-col gap-2 sm:flex-row">
        {confirmSaveAll ? (
          <div className="flex-1 rounded-xl border border-accent/40 bg-accent-soft px-3 py-2.5">
            <p className="text-xs font-medium text-accent">
              ¿Guardar {pendingCount} {pendingCount === 1 ? 'movimiento' : 'movimientos'}?
              {totalToSave != null
                ? ` Total: ${formatInputNumber(totalToSave)} ${cur} aprox.`
                : ' Revisa los montos en las tarjetas.'}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmSaveAll(false)
                  handleSave()
                }}
                className="flex-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink"
              >
                Sí, guardar
              </button>
              <button
                type="button"
                onClick={() => setConfirmSaveAll(false)}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink"
              >
                Revisar
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={saving || hasCriticalMissing || unconfirmedCount > 0 || pendingCount === 0}
            onClick={() => setConfirmSaveAll(true)}
            className="press flex-1 rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving
              ? 'Guardando…'
              : unconfirmedCount > 0
              ? `Revisa ${unconfirmedCount} ${unconfirmedCount === 1 ? 'tarjeta' : 'tarjetas'} pendientes`
              : `Guardar ${pendingCount} ${pendingCount === 1 ? 'movimiento' : 'movimientos'}`}
          </button>
        )}

        {confirmCancel ? (
          <div className="flex items-center gap-2 rounded-xl border border-negative/40 bg-negative-soft px-3 py-2">
            <p className="flex-1 text-xs font-medium text-negative">
              ¿Descartar el lote completo?
            </p>
            <button
              type="button"
              onClick={onBack}
              className="rounded-lg bg-negative px-3 py-1.5 text-xs font-semibold text-white"
            >
              Descartar
            </button>
            <button
              type="button"
              onClick={() => setConfirmCancel(false)}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink"
            >
              No
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (segments.some((seg) => seg.payload) || segments.some((seg) => seg.saved)) {
                setConfirmCancel(true)
              } else {
                onBack()
              }
            }}
            className="rounded-xl border border-border bg-surface px-4 py-2.5 text-xs font-medium text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
          >
            <RotateCcw className="mr-1 inline h-3.5 w-3.5" />
            Cancelar lote
          </button>
        )}
      </div>

      {allSaved && (
        <button
          type="button"
          onClick={onCompleted}
          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink"
        >
          Cerrar
        </button>
      )}
    </div>
  )
}
