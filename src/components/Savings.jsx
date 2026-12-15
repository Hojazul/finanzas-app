import { useMemo, useState } from 'react'
import {
  PiggyBank,
  Plus,
  Minus,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Trash2,
  X,
  Loader2,
  CheckCircle2,
  Pencil,
  Archive,
} from 'lucide-react'
import MovementForm from './MovementForm'
import AmountInput from './AmountInput'
import {
  formatCurrency,
  parseAmount,
  formatInputNumber,
  todayISO,
} from '../lib/formatters'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'
import {
  CURRENCY_OPTIONS,
  MOVEMENT_TYPE_LABELS,
  sortAccountsForDisplay,
} from '../lib/ledger/constants'
import {
  buildLegsByMovement,
  getGoalStatesMap,
} from '../lib/ledger/selectors'

export default function Savings({
  data,
  rate,
  bcvRate,
  loadingData = false,
  actions,
}) {
  const [showForm, setShowForm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [name, setName] = useState('')
  const [kind, setKind] = useState('fund')
  const [targetAmount, setTargetAmount] = useState('')
  const [currency, setCurrency] = useState('USDT')
  const [formError, setFormError] = useState('')

  const [showArchived, setShowArchived] = useState(false)
  const [expandedId, setExpandedId] = useState(null)
  const [moveGoalId, setMoveGoalId] = useState(null)
  const [moveType, setMoveType] = useState('deposit')
  const [closeGoalId, setCloseGoalId] = useState(null)
  const [closeAccountId, setCloseAccountId] = useState('')
  const [closeError, setCloseError] = useState('')
  const [closing, setClosing] = useState(false)
  const [voidTarget, setVoidTarget] = useState(null)
  const [voidReason, setVoidReason] = useState('')
  const [voiding, setVoiding] = useState(false)

  const [editingGoalId, setEditingGoalId] = useState(null)
  const [editGoalForm, setEditGoalForm] = useState({
    name: '',
    kind: 'fund',
    target_amount: '',
    currency: 'USDT',
  })
  const [savingEdit, setSavingEdit] = useState(false)

  const goals = data.savings_goals || []
  const accounts = data.accounts || []
  const movements = data.movements || []
  const legs = data.movement_legs || []
  const activeAccounts = useMemo(
    () => sortAccountsForDisplay(accounts.filter((a) => !a.archived_at)),
    [accounts]
  )

  const goalStates = useMemo(() => getGoalStatesMap(goals, movements, legs), [goals, movements, legs])
  const legsByMovement = useMemo(() => buildLegsByMovement(legs), [legs])
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts])
  const methodById = useMemo(
    () => new Map((data.payment_methods || []).map((m) => [m.id, m])),
    [data.payment_methods]
  )

  const moveGoal = moveGoalId ? goals.find((g) => g.id === moveGoalId) : null
  const closeGoal = closeGoalId ? goals.find((g) => g.id === closeGoalId) : null
  const closeCurrent = closeGoal ? goalStates.get(closeGoal.id)?.current || 0 : 0

  useLockBodyScroll(showForm || Boolean(moveGoal) || Boolean(closeGoal) || Boolean(voidTarget))

  const openNewForm = () => {
    setName('')
    setKind('fund')
    setTargetAmount('')
    setCurrency('USDT')
    setFormError('')
    setShowForm(true)
  }

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!name.trim() || submitting) return
    const parsedTarget = parseAmount(targetAmount)
    if (kind === 'goal' && (!Number.isFinite(parsedTarget) || parsedTarget <= 0)) {
      setFormError('Ingresa un monto objetivo válido')
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      const res = await actions.addGoal({
        name: name.trim(),
        kind,
        target_amount: kind === 'goal' ? parsedTarget : null,
        currency,
      })
      if (res.ok) setShowForm(false)
    } finally {
      setSubmitting(false)
    }
  }

  const openMove = (goal, type) => {
    setEditingGoalId(null)
    setMoveType(type)
    setMoveGoalId(goal.id)
  }

  const openClose = (goal) => {
    setCloseGoalId(goal.id)
    setCloseAccountId(activeAccounts[0]?.id || '')
    setCloseError('')
  }

  const visibleGoals = goals
    .filter((g) => showArchived || !g.archived_at)
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-ink">Ahorros y metas</h2>
          <p className="text-xs text-ink-subtle">
            {goals.filter((g) => !g.archived_at).length} apartado
            {goals.filter((g) => !g.archived_at).length === 1 ? '' : 's'} · el dinero en ahorro no se
            cuenta como liquidez disponible
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-border-strong accent-accent"
            />
            Mostrar archivados
          </label>
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            Nuevo apartado
          </button>
        </div>
      </div>

      {loadingData && goals.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 animate-pulse" aria-busy="true">
          {[1, 2].map((i) => (
            <div key={i} className="space-y-4 rounded-2xl border border-border bg-surface p-5">
              <div className="flex justify-between">
                <div className="h-5 w-32 rounded bg-surface-subtle" />
                <div className="h-6 w-20 rounded bg-surface-subtle" />
              </div>
              <div className="h-1.5 w-full rounded-full bg-surface-subtle" />
              <div className="h-8 w-40 rounded bg-surface-subtle" />
            </div>
          ))}
        </div>
      ) : visibleGoals.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface py-14 text-center">
          <p className="text-sm font-medium text-ink-muted">Aún no tienes apartados de ahorro</p>
          <p className="mt-1 text-xs text-ink-subtle">
            Crea un fondo de emergencias o una meta con monto objetivo.
          </p>
          <button
            type="button"
            onClick={openNewForm}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            Crear apartado
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
          {visibleGoals.map((goal) => {
            const state = goalStates.get(goal.id) || {
              current: 0,
              pendingReplenish: 0,
              completed: false,
              progress: 0,
              history: [],
            }
            const current = state.current
            const target = Number(goal.target_amount) || 0
            const replenish = state.pendingReplenish
            const pct = state.progress
            const isExpanded = expandedId === goal.id
            const isArchived = Boolean(goal.archived_at)
            const goalCompleted = state.completed

            return (
              <article
                key={goal.id}
                className={`min-w-0 overflow-hidden rounded-2xl border border-border bg-surface p-4 sm:p-5 ${
                  isArchived ? 'opacity-70' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warning-soft text-warning">
                      <PiggyBank className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="min-w-0 break-words text-base font-semibold leading-snug text-ink">
                          {goal.name}
                        </h3>
                        <span className="shrink-0 rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                          {goal.kind === 'goal' ? 'Meta' : 'Fondo'}
                        </span>
                        <span className="shrink-0 rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                          {goal.currency === 'VES' ? 'Bs.' : goal.currency === 'USD_BCV' ? '$ BCV' : 'USDT'}
                        </span>
                        {isArchived && (
                          <span className="shrink-0 rounded-md bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                            Archivado
                          </span>
                        )}
                      </div>

                      {goalCompleted && (
                        <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-positive">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Meta completada
                        </p>
                      )}

                      {replenish > 0.005 && (
                        <div className="mt-2 flex max-w-full items-start gap-1.5 rounded-lg bg-warning-soft px-2.5 py-1 text-xs font-medium tabular-nums text-warning">
                          <RotateCcw className="mt-0.5 h-3 w-3 shrink-0" />
                          <span className="min-w-0 break-words">
                            Por reponer: {formatCurrency(replenish, goal.currency)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="max-w-[45%] shrink-0 text-right">
                    <p className="break-words text-lg font-bold leading-tight tabular-nums text-ink sm:text-xl">
                      {formatCurrency(current, goal.currency)}
                    </p>
                    {goal.kind === 'goal' && target > 0 && (
                      <p className="mt-0.5 break-words text-[11px] tabular-nums text-ink-subtle">
                        de {formatCurrency(target, goal.currency)} ({pct.toFixed(0)}%)
                      </p>
                    )}
                  </div>
                </div>

                {goal.kind === 'goal' && target > 0 && (
                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className={`h-full rounded-full transition-all ${
                        goalCompleted ? 'bg-positive' : 'bg-accent'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isArchived && (
                      <>
                        <button
                          type="button"
                          onClick={() => openMove(goal, 'deposit')}
                          className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
                        >
                          <Plus className="h-3.5 w-3.5" /> Aportar
                        </button>
                        <button
                          type="button"
                          onClick={() => openMove(goal, 'withdraw')}
                          disabled={current <= 0}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Minus className="h-3.5 w-3.5" /> Retirar
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : goal.id)}
                      aria-expanded={isExpanded}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      Historial ({state.history.length})
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {!isArchived && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGoalId(editingGoalId === goal.id ? null : goal.id)
                            setEditGoalForm({
                              name: goal.name || '',
                              kind: goal.kind || 'fund',
                              target_amount:
                                goal.target_amount != null
                                  ? formatInputNumber(goal.target_amount)
                                  : '',
                              currency: goal.currency || 'USDT',
                            })
                          }}
                          className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-surface-subtle hover:text-ink"
                          aria-label="Editar apartado"
                          title="Editar apartado"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openClose(goal)}
                          className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-negative-soft hover:text-negative"
                          aria-label="Cerrar o eliminar apartado"
                          title={current > 0 ? 'Cerrar y devolver saldo' : 'Eliminar apartado'}
                        >
                          {current > 0.005 ? <Archive className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {editingGoalId === goal.id && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      if (savingEdit) return
                      const parsedTarget = parseAmount(editGoalForm.target_amount)
                      if (!editGoalForm.name.trim()) return
                      if (
                        editGoalForm.kind === 'goal' &&
                        (!Number.isFinite(parsedTarget) || parsedTarget <= 0)
                      ) {
                        return
                      }
                      setSavingEdit(true)
                      try {
                        const res = await actions.updateGoal({
                          goal_id: goal.id,
                          name: editGoalForm.name.trim(),
                          kind: editGoalForm.kind,
                          target_amount:
                            editGoalForm.kind === 'goal' ? parsedTarget : null,
                          currency: editGoalForm.currency,
                        })
                        if (res.ok) setEditingGoalId(null)
                      } finally {
                        setSavingEdit(false)
                      }
                    }}
                    className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-subtle/60 p-3 sm:grid-cols-2"
                  >
                    <input
                      type="text"
                      required
                      value={editGoalForm.name}
                      onChange={(e) =>
                        setEditGoalForm({ ...editGoalForm, name: e.target.value })
                      }
                      placeholder="Nombre"
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    />
                    <select
                      value={editGoalForm.kind}
                      onChange={(e) =>
                        setEditGoalForm({ ...editGoalForm, kind: e.target.value })
                      }
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    >
                      <option value="fund">Fondo general</option>
                      <option value="goal">Meta con objetivo</option>
                    </select>
                    {editGoalForm.kind === 'goal' && (
                      <AmountInput
                        value={editGoalForm.target_amount}
                        onChange={(e) =>
                          setEditGoalForm({ ...editGoalForm, target_amount: e.target.value })
                        }
                        placeholder="Monto objetivo"
                        className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                      />
                    )}
                    <select
                      value={editGoalForm.currency}
                      disabled={state.history.length > 0}
                      onChange={(e) =>
                        setEditGoalForm({ ...editGoalForm, currency: e.target.value })
                      }
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent disabled:opacity-60"
                    >
                      {CURRENCY_OPTIONS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2 sm:col-span-2">
                      <button
                        type="submit"
                        disabled={savingEdit}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-60"
                      >
                        {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {savingEdit ? 'Guardando...' : 'Guardar cambios'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingGoalId(null)}
                        className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                {isExpanded && (
                  <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                    {state.history.length === 0 ? (
                      <p className="text-xs text-ink-subtle">Sin movimientos registrados.</p>
                    ) : (
                      state.history.map((m) => {
                        const isDeposit = m.type === 'savings_deposit'
                        const voided = m.status === 'voided'
                        const mLegs = legsByMovement.get(m.id) || []
                        const accLeg = mLegs.find((l) => l.account_id)
                        const acc = accLeg ? accountById.get(accLeg.account_id) : null
                        const methodLabel =
                          methodById.get(m.method_id)?.name || m.method_name
                        return (
                          <div
                            key={m.id}
                            className={`flex items-start justify-between gap-2 rounded-lg bg-surface-subtle/60 px-2.5 py-2 text-xs sm:px-3 ${
                              voided ? 'opacity-60' : ''
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <span className="whitespace-nowrap tabular-nums text-ink">
                                  {m.date}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                    isDeposit
                                      ? 'bg-positive-soft text-positive'
                                      : 'bg-warning-soft text-warning'
                                  }`}
                                >
                                  {isDeposit ? 'Aporte' : 'Retiro'}
                                </span>
                                {voided && (
                                  <span className="rounded bg-negative-soft px-1.5 py-0.5 text-[10px] font-semibold text-negative">
                                    Anulado
                                  </span>
                                )}
                              </div>
                              {m.note && (
                                <p
                                  className={`mt-0.5 break-words text-[11px] text-ink-muted ${
                                    voided ? 'line-through' : ''
                                  }`}
                                >
                                  {m.note}
                                </p>
                              )}
                              {acc && (
                                <p className="mt-0.5 break-words text-[11px] text-ink-subtle">
                                  {isDeposit ? 'Desde' : 'Hacia'}: {acc.name}
                                </p>
                              )}
                              {methodLabel && (
                                <p className="mt-0.5 break-words text-[11px] text-ink-subtle">
                                  {methodLabel}
                                  {Number(m.fee_amount) > 0
                                    ? ` · comisión ${formatCurrency(
                                        m.fee_amount,
                                        m.fee_currency || m.currency
                                      )}`
                                    : ''}
                                </p>
                              )}
                              {Number(m.replenish_delta) !== 0 && (
                                <p className="mt-0.5 text-[11px] text-ink-subtle">
                                  {m.replenish_delta > 0 ? 'Marcado por reponer' : 'Repuso pendiente'}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span
                                className={`whitespace-nowrap font-semibold tabular-nums ${
                                  isDeposit ? 'text-positive' : 'text-warning'
                                }`}
                              >
                                {isDeposit ? '+' : '-'}
                                {formatCurrency(m.amount, goal.currency)}
                              </span>
                              {!voided && !isArchived && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVoidTarget(m)
                                    setVoidReason('')
                                  }}
                                  aria-label="Anular movimiento"
                                  title="Anular movimiento"
                                  className="rounded-md p-1 text-ink-subtle transition hover:bg-negative-soft hover:text-negative"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}

      {/* Modal crear apartado */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="savings-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 id="savings-modal-title" className="text-base font-bold text-ink">
                Nuevo ahorro o meta
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                aria-label="Cerrar"
                className="rounded-lg p-1.5 text-ink-subtle hover:bg-surface-subtle hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">
                  Nombre del apartado
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Fondo Emergencia, Comida, Laptop"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    setFormError('')
                  }}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                  autoFocus
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">Tipo</label>
                  <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value)}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                  >
                    <option value="fund">Fondo general</option>
                    <option value="goal">Meta con objetivo</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">Moneda</label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                  >
                    {CURRENCY_OPTIONS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {kind === 'goal' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">
                    Monto objetivo
                  </label>
                  <AmountInput
                    required
                    placeholder="0,00"
                    value={targetAmount}
                    onChange={(e) => {
                      setTargetAmount(e.target.value)
                      setFormError('')
                    }}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                  />
                </div>
              )}
              {formError && (
                <p className="rounded-xl bg-negative-soft px-3 py-2 text-xs font-medium text-negative">
                  {formError}
                </p>
              )}
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="w-1/3 rounded-xl border border-border bg-surface-subtle py-2.5 text-sm font-medium text-ink hover:border-border-strong"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-2/3 items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitting ? 'Creando...' : 'Crear apartado'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal aportar / retirar */}
      {moveGoal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="savings-move-title"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 id="savings-move-title" className="text-base font-bold text-ink">
                  {moveType === 'deposit' ? 'Aportar a' : 'Retirar de'} {moveGoal.name}
                </h3>
                <p className="mt-0.5 text-xs text-ink-subtle">
                  Saldo actual: {formatCurrency(goalStates.get(moveGoal.id)?.current || 0, moveGoal.currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoveGoalId(null)}
                aria-label="Cerrar"
                className="rounded-lg p-1.5 text-ink-subtle hover:bg-surface-subtle hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <MovementForm
              key={`${moveGoal.id}:${moveType}`}
              mode={moveType === 'deposit' ? 'savings_deposit' : 'savings_withdrawal'}
              data={data}
              rate={rate}
              bcvRate={bcvRate}
              goal={moveGoal}
              onCancel={() => setMoveGoalId(null)}
              onSubmit={async (payload) => {
                const res = await actions.addMovement(payload)
                if (res.ok) setMoveGoalId(null)
                return res
              }}
            />
          </div>
        </div>
      )}

      {/* Modal cerrar apartado */}
      {closeGoal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-goal-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-xl">
            <h3 id="close-goal-title" className="text-base font-bold text-ink">
              {closeCurrent > 0.005 ? 'Cerrar apartado y devolver saldo' : 'Cerrar apartado'}
            </h3>
            <p className="mt-2 text-xs text-ink-muted">
              {closeCurrent > 0.005
                ? `Se creará un retiro por ${formatCurrency(closeCurrent, closeGoal.currency)} hacia la cuenta elegida y el apartado quedará archivado.`
                : 'Si el apartado no tiene movimientos se eliminará; si tiene historial se archivará.'}
            </p>
            {closeCurrent > 0.005 && (
              <div className="mt-3">
                <label className="mb-1 block text-xs font-medium text-ink-muted">
                  Cuenta destino
                </label>
                <select
                  value={closeAccountId}
                  onChange={(e) => setCloseAccountId(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                >
                  {activeAccounts.length === 0 && <option value="">Sin cuentas activas</option>}
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
                {activeAccounts.length === 0 && (
                  <p className="mt-1 text-[11px] text-warning">
                    Crea una cuenta activa para poder devolver el saldo.
                  </p>
                )}
              </div>
            )}
            {closeError && (
              <p className="mt-2 rounded-lg bg-negative-soft px-2.5 py-1.5 text-[11px] font-medium text-negative">
                {closeError}
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={closing}
                onClick={() => setCloseGoalId(null)}
                className="w-1/2 rounded-xl border border-border bg-surface-subtle py-2.5 text-sm font-medium text-ink disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={closing || (closeCurrent > 0.005 && !closeAccountId)}
                onClick={async () => {
                  if (closing) return
                  if (closeCurrent > 0.005 && !closeAccountId) {
                    setCloseError('Selecciona una cuenta destino')
                    return
                  }
                  setClosing(true)
                  setCloseError('')
                  try {
                    const res = await actions.closeGoal({
                      goal_id: closeGoal.id,
                      account_id: closeCurrent > 0.005 ? closeAccountId : null,
                      rate_used: rate || 1,
                      bcv_rate_used: bcvRate || rate || 1,
                    })
                    if (res.ok) setCloseGoalId(null)
                    else setCloseError(res.error || 'No se pudo cerrar el apartado')
                  } finally {
                    setClosing(false)
                  }
                }}
                className="inline-flex w-1/2 items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-50"
              >
                {closing && <Loader2 className="h-4 w-4 animate-spin" />}
                {closing ? 'Procesando...' : closeCurrent > 0.005 ? 'Cerrar y devolver' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal anular movimiento de ahorro */}
      {voidTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="void-savings-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-xl">
            <h3 id="void-savings-title" className="text-base font-bold text-ink">
              Anular movimiento de ahorro
            </h3>
            <p className="mt-2 text-xs text-ink-muted">
              Se conservará en el historial como anulado y el saldo de la meta se recalculará.
            </p>
            <div className="mt-3 rounded-xl bg-surface-subtle/60 px-3 py-2 text-xs text-ink">
              <strong>{MOVEMENT_TYPE_LABELS[voidTarget.type] || voidTarget.type}</strong> ·{' '}
              {formatCurrency(voidTarget.amount, voidTarget.currency)}
            </div>
            <input
              type="text"
              placeholder="Motivo (opcional)"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="mt-3 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
            />
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={voiding}
                onClick={() => setVoidTarget(null)}
                className="w-1/2 rounded-xl border border-border bg-surface-subtle py-2.5 text-sm font-medium text-ink disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={voiding}
                onClick={async () => {
                  setVoiding(true)
                  try {
                    const res = await actions.voidMovement(voidTarget.id, voidReason)
                    if (res.ok) {
                      setVoidTarget(null)
                      setVoidReason('')
                    }
                  } finally {
                    setVoiding(false)
                  }
                }}
                className="inline-flex w-1/2 items-center justify-center gap-2 rounded-xl bg-negative py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {voiding && <Loader2 className="h-4 w-4 animate-spin" />}
                {voiding ? 'Anulando...' : 'Anular'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
