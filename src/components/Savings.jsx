import { useEffect, useMemo, useRef, useState } from 'react'
import {
  PiggyBank,
  Plus,
  Minus,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  Trash2,
  X,
  Loader2,
  CheckCircle2,
  Pencil,
  Archive,
  MoreVertical,
} from 'lucide-react'
import MovementForm from './MovementForm'
import AmountInput from './AmountInput'
import Money from './Money'
import {
  parseAmount,
  formatInputNumber,
  todayISO,
} from '../lib/formatters'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'
import ModalShell from './ModalShell'
import { useSwipeActions } from '../hooks/useSwipeActions'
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
  const [menuOpenId, setMenuOpenId] = useState(null)
  const menuRef = useRef(null)
  const swipe = useSwipeActions(132)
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

  useEffect(() => {
    if (!menuOpenId) return
    const onMouseDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpenId(null)
      }
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpenId(null)
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpenId])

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
    setMenuOpenId(null)
    setMoveType(type)
    setMoveGoalId(goal.id)
  }

  const openEdit = (goal) => {
    setEditingGoalId(editingGoalId === goal.id ? null : goal.id)
    setEditGoalForm({
      name: goal.name || '',
      kind: goal.kind || 'fund',
      target_amount: goal.target_amount != null ? formatInputNumber(goal.target_amount) : '',
      currency: goal.currency || 'USDT',
    })
  }

  const openClose = (goal) => {
    setMenuOpenId(null)
    setEditingGoalId(null)
    setCloseGoalId(goal.id)
    setCloseAccountId(activeAccounts[0]?.id || '')
    setCloseError('')
  }

  const visibleGoals = goals
    .filter((g) => showArchived || !g.archived_at)
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-ink">Ahorro</h2>
          <p className="text-xs text-ink-subtle">
            {goals.filter((g) => !g.archived_at).length} apartado
            {goals.filter((g) => !g.archived_at).length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowArchived((prev) => !prev)}
            aria-pressed={showArchived}
            aria-label={showArchived ? 'Ocultar archivados' : 'Mostrar archivados'}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              showArchived
                ? 'border-accent/40 bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted hover:border-border-strong hover:text-ink'
            }`}
          >
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Archivados</span>
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="press inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink shadow-xs transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Nuevo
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
          <p className="text-sm font-medium text-ink-muted">Todavía no tienes apartados de ahorro</p>
          <p className="mt-1 text-xs text-ink-subtle">
            Separa algo de tu dinero para un imprevisto o para esa meta que tienes en mente.
          </p>
          <button
            type="button"
            onClick={openNewForm}
            className="press mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            Nuevo apartado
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
                className={`relative min-w-0 ${
                  isArchived ? 'opacity-70' : ''
                } ${menuOpenId === goal.id ? 'z-20' : ''}`}
              >
                <div className="relative overflow-hidden rounded-2xl border border-border bg-surface sm:overflow-visible">
                  {!isArchived && (
                    <div
                      className="absolute inset-y-0 left-0 flex w-[132px] sm:hidden"
                      aria-hidden={!swipe.isOpen(goal.id) && !swipe.isDragging(goal.id)}
                    >
                      <button
                        type="button"
                        tabIndex={swipe.isOpen(goal.id) ? 0 : -1}
                        onClick={() => {
                          swipe.close()
                          setMenuOpenId(null)
                          openEdit(goal)
                        }}
                        className="flex flex-1 flex-col items-center justify-center gap-1 border-r border-border bg-surface-subtle px-1 text-[10px] font-semibold text-ink active:bg-surface"
                      >
                        <Pencil className="h-4 w-4 text-ink-subtle" />
                        Editar
                      </button>
                      <button
                        type="button"
                        tabIndex={swipe.isOpen(goal.id) ? 0 : -1}
                        aria-label={
                          current > 0.005
                            ? 'Cerrar y devolver saldo'
                            : 'Eliminar apartado'
                        }
                        onClick={() => {
                          swipe.close()
                          openClose(goal)
                        }}
                        className={`flex flex-1 flex-col items-center justify-center gap-1 px-1 text-[10px] font-semibold ${
                          current > 0.005
                            ? 'bg-warning-soft text-warning active:bg-warning-soft/70'
                            : 'bg-negative-soft text-negative active:bg-negative/15'
                        }`}
                      >
                        {current > 0.005 ? (
                          <Archive className="h-4 w-4" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                        {current > 0.005 ? 'Cerrar' : 'Eliminar'}
                      </button>
                    </div>
                  )}

                  <div
                    {...swipe.getCardHandlers(goal.id)}
                    onClick={(e) =>
                      swipe.handleCardClick(e, goal.id, () => {
                        if (!isArchived) openMove(goal, 'deposit')
                      })
                    }
                    style={{ transform: `translateX(${swipe.getOffset(goal.id)}px)` }}
                    className={`touch-pan-y bg-surface p-4 sm:p-5 ${
                      !isArchived && !swipe.isOpen(goal.id)
                        ? 'cursor-pointer active:bg-surface-subtle/70 sm:cursor-default sm:active:bg-surface'
                        : ''
                    } ${
                      swipe.isDragging(goal.id) ? '' : 'transition-transform duration-[250ms] ease-[var(--motion-ease-drawer)]'
                    }`}
                  >
                {/* Encabezado: misma estructura que Movimientos y Deudas */}
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-warning-soft text-warning sm:h-9 sm:w-9">
                    <PiggyBank className="h-4 w-4" />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-ink sm:text-base">
                            {goal.name}
                          </h3>
                          {isArchived && (
                            <span className="shrink-0 rounded-md bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                              Archivado
                            </span>
                          )}
                        </div>
                        {goalCompleted && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-positive">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Meta completada
                          </p>
                        )}
                      </div>

                      <div className="flex max-w-[50%] shrink-0 items-center gap-1 text-right">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-bold tabular-nums text-ink sm:text-base">
                            <Money amount={current} currency={goal.currency} />
                          </p>
                          {goal.kind === 'goal' && target > 0 && (
                            <p className="text-[11px] tabular-nums text-ink-subtle">
                              de <Money amount={target} currency={goal.currency} />
                            </p>
                          )}
                        </div>
                        {!isArchived && (
                          <ChevronRight
                            className="h-3.5 w-3.5 shrink-0 text-ink-subtle sm:hidden"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Estado */}
                {((goal.kind === 'goal' && target > 0) || replenish > 0.005) && (
                  <div className="mt-4 space-y-2">
                    {goal.kind === 'goal' && target > 0 && (
                      <div>
                        <div className="mb-1 flex items-center justify-between text-[11px] font-medium tabular-nums text-ink-muted">
                          <span>Progreso</span>
                          <span>{pct.toFixed(0)}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className={`progress-fill h-full rounded-full ${
                              goalCompleted ? 'bg-positive' : 'bg-accent'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {replenish > 0.005 && (
                      <div className="flex w-full items-start gap-1.5 rounded-xl bg-warning-soft px-3 py-2 text-xs font-medium tabular-nums text-warning">
                        <RotateCcw className="mt-0.5 h-3 w-3 shrink-0" />
                        <span className="min-w-0 break-words">
                          Por reponer: <Money amount={replenish} currency={goal.currency} />
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Acciones */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-1 flex-wrap items-center gap-2 sm:flex-none">
                    {!isArchived && (
                      <>
                        <button
                          type="button"
                          onClick={() => openMove(goal, 'deposit')}
                          className="hidden items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:inline-flex"
                        >
                          <Plus className="h-3.5 w-3.5" /> Aportar
                        </button>
                        <button
                          type="button"
                          onClick={() => openMove(goal, 'withdraw')}
                          disabled={current <= 0}
                          className="hidden items-center gap-1 rounded-lg border border-border bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-50 sm:inline-flex"
                        >
                          <Minus className="h-3.5 w-3.5" /> Retirar
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : goal.id)}
                      aria-expanded={isExpanded}
                      aria-controls={`historial-${goal.id}`}
                      className="mr-auto inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-medium text-ink-subtle transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:mr-0"
                    >
                      Historial
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {!isArchived && (
                    <div
                      ref={menuOpenId === goal.id ? menuRef : null}
                      className="relative hidden sm:block"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setMenuOpenId(menuOpenId === goal.id ? null : goal.id)
                        }
                        aria-haspopup="menu"
                        aria-expanded={menuOpenId === goal.id}
                        aria-label={`Más opciones de ${goal.name}`}
                        title="Más opciones"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-ink-muted transition hover:border-border-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>

                      {menuOpenId === goal.id && (
                        <div
                          role="menu"
                          aria-label={`Acciones de ${goal.name}`}
                          className="absolute right-0 top-full z-30 mt-1.5 w-48 overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-xl"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuOpenId(null)
                              openEdit(goal)
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            <Pencil className="h-3.5 w-3.5 text-ink-subtle" />
                            Editar
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => openClose(goal)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-negative transition hover:bg-negative-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            {current > 0.005 ? (
                              <>
                                <Archive className="h-3.5 w-3.5" />
                                Cerrar y devolver saldo
                              </>
                            ) : (
                              <>
                                <Trash2 className="h-3.5 w-3.5" />
                                Eliminar apartado
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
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
                    onClick={(e) => e.stopPropagation()}
                    className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-subtle/60 p-3 sm:grid-cols-2"
                  >
                    <div>
                      <label
                        htmlFor={`edit-goal-name-${goal.id}`}
                        className="mb-1 block text-[11px] font-medium text-ink-muted"
                      >
                        Nombre
                      </label>
                      <input
                        id={`edit-goal-name-${goal.id}`}
                        type="text"
                        required
                        value={editGoalForm.name}
                        onChange={(e) =>
                          setEditGoalForm({ ...editGoalForm, name: e.target.value })
                        }
                        className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`edit-goal-kind-${goal.id}`}
                        className="mb-1 block text-[11px] font-medium text-ink-muted"
                      >
                        Tipo
                      </label>
                      <select
                        id={`edit-goal-kind-${goal.id}`}
                        value={editGoalForm.kind}
                        onChange={(e) =>
                          setEditGoalForm({ ...editGoalForm, kind: e.target.value })
                        }
                        className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                      >
                        <option value="fund">Fondo general</option>
                        <option value="goal">Meta con objetivo</option>
                      </select>
                    </div>
                    {editGoalForm.kind === 'goal' && (
                      <div>
                        <label
                          htmlFor={`edit-goal-target-${goal.id}`}
                          className="mb-1 block text-[11px] font-medium text-ink-muted"
                        >
                          Monto objetivo
                        </label>
                        <AmountInput
                          id={`edit-goal-target-${goal.id}`}
                          value={editGoalForm.target_amount}
                          onChange={(e) =>
                            setEditGoalForm({ ...editGoalForm, target_amount: e.target.value })
                          }
                          className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                        />
                      </div>
                    )}
                    <div>
                      <label
                        htmlFor={`edit-goal-currency-${goal.id}`}
                        className="mb-1 block text-[11px] font-medium text-ink-muted"
                      >
                        Moneda
                      </label>
                      <select
                        id={`edit-goal-currency-${goal.id}`}
                        value={editGoalForm.currency}
                        disabled={state.history.length > 0}
                        onChange={(e) =>
                          setEditGoalForm({ ...editGoalForm, currency: e.target.value })
                        }
                        className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent disabled:opacity-60"
                      >
                        {CURRENCY_OPTIONS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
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
                  <div
                    id={`historial-${goal.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="mt-3 border-t border-border pt-3"
                  >
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                      Movimientos
                    </p>
                    <div className="hide-scrollbar max-h-64 space-y-1.5 overflow-y-auto pr-1 sm:max-h-none">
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
                                  {Number(m.fee_amount) > 0 ? (
                                    <>
                                      {' '}
                                      · comisión{' '}
                                      <Money
                                        amount={m.fee_amount}
                                        currency={m.fee_currency || m.currency}
                                      />
                                    </>
                                  ) : null}
                                </p>
                              )}
                              {Number(m.replenish_delta) !== 0 && (
                                <p className="mt-0.5 text-[11px] text-ink-subtle">
                                  {m.replenish_delta > 0 ? 'Marcado por reponer' : 'Repuso pendiente'}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Money
                                amount={isDeposit ? Math.abs(Number(m.amount) || 0) : -Math.abs(Number(m.amount) || 0)}
                                currency={goal.currency}
                                signed
                                className={`whitespace-nowrap font-semibold tabular-nums ${
                                  isDeposit ? 'text-positive' : 'text-warning'
                                }`}
                              />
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
                  </div>
                )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Modal crear apartado */}
      {showForm && (
        <ModalShell
          open={showForm}
          onClose={() => setShowForm(false)}
          labelledBy="savings-modal-title"
          className="max-h-[92dvh] overflow-hidden sm:max-h-[90vh]"
        >
          <div className="hide-scrollbar min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1 sm:p-6">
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
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    setFormError('')
                  }}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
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
                  className="press inline-flex w-2/3 items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitting ? 'Creando...' : 'Crear apartado'}
                </button>
              </div>
            </form>
          </div>
        </ModalShell>
      )}

      {/* Modal aportar / retirar */}
      {moveGoal && (
        <ModalShell
          open={Boolean(moveGoal)}
          onClose={() => setMoveGoalId(null)}
          labelledBy="savings-move-title"
          className="max-h-[92dvh] overflow-hidden sm:max-h-[90vh]"
        >
          <div className="hide-scrollbar min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 id="savings-move-title" className="text-base font-bold text-ink">
                  Movimiento · {moveGoal.name}
                </h3>
                <p className="mt-0.5 text-xs text-ink-subtle">
                  Saldo actual:{' '}
                  <Money
                    amount={goalStates.get(moveGoal.id)?.current || 0}
                    currency={moveGoal.currency}
                  />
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
            <div className="mb-4 inline-flex w-full rounded-xl bg-surface-subtle p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setMoveType('deposit')}
                aria-pressed={moveType === 'deposit'}
                className={`flex-1 rounded-lg px-4 py-2 transition ${
                  moveType === 'deposit'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Aportar
              </button>
              <button
                type="button"
                onClick={() => setMoveType('withdraw')}
                aria-pressed={moveType === 'withdraw'}
                disabled={(goalStates.get(moveGoal.id)?.current || 0) <= 0}
                className={`flex-1 rounded-lg px-4 py-2 transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  moveType === 'withdraw'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Retirar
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
        </ModalShell>
      )}

      {/* Modal cerrar apartado */}
      {closeGoal && (
        <ModalShell
          open={Boolean(closeGoal)}
          onClose={() => setCloseGoalId(null)}
          labelledBy="close-goal-title"
          className="sm:max-w-sm"
        >
          <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1 sm:p-6">
            <h3 id="close-goal-title" className="text-base font-bold text-ink">
              {closeCurrent > 0.005 ? 'Cerrar apartado y devolver saldo' : 'Cerrar apartado'}
            </h3>
            <p className="mt-2 text-xs text-ink-muted">
              {closeCurrent > 0.005 ? (
                <>
                  Se creará un retiro por{' '}
                  <Money amount={closeCurrent} currency={closeGoal.currency} /> hacia la cuenta
                  elegida y el apartado quedará archivado.
                </>
              ) : (
                'Si el apartado no tiene movimientos se eliminará; si tiene historial se archivará.'
              )}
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
                className="press inline-flex w-1/2 items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:opacity-50"
              >
                {closing && <Loader2 className="h-4 w-4 animate-spin" />}
                {closing ? 'Procesando...' : closeCurrent > 0.005 ? 'Cerrar y devolver' : 'Confirmar'}
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {/* Modal anular movimiento de ahorro */}
      {voidTarget && (
        <ModalShell
          open={Boolean(voidTarget)}
          onClose={() => setVoidTarget(null)}
          labelledBy="void-savings-title"
          className="sm:max-w-sm"
        >
          <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1 sm:p-6">
            <h3 id="void-savings-title" className="text-base font-bold text-ink">
              Anular movimiento de ahorro
            </h3>
            <p className="mt-2 text-xs text-ink-muted">
              Se conservará en el historial como anulado y el saldo de la meta se recalculará.
            </p>
            <div className="mt-3 rounded-xl bg-surface-subtle/60 px-3 py-2 text-xs text-ink">
              <strong>{MOVEMENT_TYPE_LABELS[voidTarget.type] || voidTarget.type}</strong> ·{' '}
              <Money amount={voidTarget.amount} currency={voidTarget.currency} />
            </div>
            <div className="mt-3">
              <label
                htmlFor="savings-void-reason"
                className="mb-1 block text-[11px] font-medium text-ink-muted"
              >
                Motivo (opcional)
              </label>
              <input
                id="savings-void-reason"
                type="text"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </div>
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
                className="press inline-flex w-1/2 items-center justify-center gap-2 rounded-xl bg-negative py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {voiding && <Loader2 className="h-4 w-4 animate-spin" />}
                {voiding ? 'Anulando...' : 'Anular'}
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  )
}
