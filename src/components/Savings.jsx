import { useEffect, useState } from 'react'
import { PiggyBank, Plus, Minus, RotateCcw, ChevronDown, ChevronUp, Trash2, X, Loader2 } from 'lucide-react'
import { formatCurrency, todayISO } from '../lib/formatters'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'

export default function Savings({ data, loadingData = false, onAddGoal, onMoveSavings, onDeleteGoal }) {
  const [showForm, setShowForm] = useState(false)
  useLockBodyScroll(showForm)
  const [submitting, setSubmitting] = useState(false)
  const [submittingMove, setSubmittingMove] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState('fund') // 'fund' | 'goal'
  const [targetAmount, setTargetAmount] = useState('')
  const [currency, setCurrency] = useState('USDT')

  const [activeMove, setActiveMove] = useState(null) // { goalId, type: 'deposit' | 'withdraw' }
  const [moveAmount, setMoveAmount] = useState('')
  const [markReplenish, setMarkReplenish] = useState(true)
  const [moveNote, setMoveNote] = useState('')
  const [expandedId, setExpandedId] = useState(null)

  useEffect(() => {
    if (!showForm) return
    const onKey = (e) => {
      if (e.key === 'Escape') setShowForm(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showForm])

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!name.trim() || submitting) return
    setSubmitting(true)
    try {
      await onAddGoal({
        name: name.trim(),
        kind,
        target_amount: kind === 'goal' ? parseFloat(targetAmount) || null : null,
        current_amount: 0,
        to_replenish: 0,
        currency,
      })
      setName('')
      setTargetAmount('')
      setShowForm(false)
    } finally {
      setSubmitting(false)
    }
  }

  const handleMoveSubmit = async (e, goal) => {
    e.preventDefault()
    if (submittingMove) return
    const num = parseFloat(moveAmount)
    if (!num || num <= 0) return

    setSubmittingMove(true)
    try {
      await onMoveSavings(goal, {
        type: activeMove.type,
        amount: num,
        mark_replenish: activeMove.type === 'withdraw' ? markReplenish : false,
        note: moveNote.trim(),
        date: todayISO(),
      })

      setActiveMove(null)
      setMoveAmount('')
      setMoveNote('')
    } finally {
      setSubmittingMove(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Ahorros y metas</h2>
          <p className="text-xs text-ink-subtle">
            {data.savings_goals.length} apartado{data.savings_goals.length === 1 ? '' : 's'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Plus className="h-3.5 w-3.5" />
          Nuevo apartado
        </button>
      </div>

      {/* Lista de Ahorros */}
      {loadingData && data.savings_goals.length === 0 ? (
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
      ) : data.savings_goals.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface py-14 text-center">
          <p className="text-sm font-medium text-ink-muted">Aún no tienes apartados de ahorro</p>
          <p className="mt-1 text-xs text-ink-subtle">
            Crea un fondo de emergencias o una meta con monto objetivo.
          </p>
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            Crear apartado
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.savings_goals.map((goal) => {
            const current = Number(goal.current_amount || 0)
            const target = Number(goal.target_amount || 0)
            const replenish = Number(goal.to_replenish || 0)
            const pct =
              goal.kind === 'goal' && target > 0 ? Math.min(100, (current / target) * 100) : 0
            const movements = data.savings_movements.filter((m) => m.goal_id === goal.id)
            const isExpanded = expandedId === goal.id

            return (
              <div key={goal.id} className="rounded-2xl border border-border bg-surface p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-warning-soft text-warning">
                        <PiggyBank className="h-4 w-4" />
                      </div>
                      <h3 className="text-base font-semibold text-ink">{goal.name}</h3>
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                        {goal.kind === 'goal' ? 'Meta' : 'Fondo'}
                      </span>
                    </div>

                    {replenish > 0 && (
                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-warning-soft px-2.5 py-1 text-xs font-medium tabular-nums text-warning">
                        <RotateCcw className="h-3 w-3" />
                        Por reponer: {formatCurrency(replenish, goal.currency)}
                      </div>
                    )}
                  </div>

                  <div className="text-right">
                    <p className="text-xl font-bold tabular-nums text-ink">
                      {formatCurrency(current, goal.currency)}
                    </p>
                    {goal.kind === 'goal' && target > 0 && (
                      <p className="text-xs tabular-nums text-ink-subtle">
                        de {formatCurrency(target, goal.currency)} ({pct.toFixed(0)}%)
                      </p>
                    )}
                  </div>
                </div>

                {goal.kind === 'goal' && target > 0 && (
                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveMove({ goalId: goal.id, type: 'deposit' })
                        setMoveAmount('')
                        setMoveNote('')
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
                    >
                      <Plus className="h-3.5 w-3.5" /> Aportar
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveMove({ goalId: goal.id, type: 'withdraw' })
                        setMoveAmount('')
                        setMoveNote('')
                        setMarkReplenish(true)
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-border-strong"
                    >
                      <Minus className="h-3.5 w-3.5" /> Retirar
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : goal.id)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      ({movements.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === goal.id}
                    onClick={async () => {
                      setDeletingId(goal.id)
                      try {
                        await onDeleteGoal(goal.id)
                      } finally {
                        setDeletingId(null)
                      }
                    }}
                    aria-label="Eliminar apartado"
                    title="Eliminar ahorro"
                    className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-negative-soft hover:text-negative disabled:opacity-50"
                  >
                    {deletingId === goal.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </button>
                </div>

                {activeMove?.goalId === goal.id && (
                  <form
                    onSubmit={(e) => handleMoveSubmit(e, goal)}
                    className="mt-3 space-y-2.5 rounded-xl border border-border bg-surface-subtle/60 p-3"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="number"
                        step="0.01"
                        required
                        placeholder={`Monto en ${goal.currency}`}
                        value={moveAmount}
                        onChange={(e) => setMoveAmount(e.target.value)}
                        className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                        autoFocus
                      />
                      <input
                        type="text"
                        placeholder={
                          activeMove.type === 'withdraw'
                            ? 'Ej. Para cumpleaños...'
                            : 'Ej. Reposición + ahorro...'
                        }
                        value={moveNote}
                        onChange={(e) => setMoveNote(e.target.value)}
                        className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                      />
                    </div>

                    {activeMove.type === 'withdraw' && (
                      <label className="flex items-center gap-2 text-xs text-ink-muted">
                        <input
                          type="checkbox"
                          checked={markReplenish}
                          onChange={(e) => setMarkReplenish(e.target.checked)}
                          className="rounded border-border-strong accent-accent"
                        />
                        Marcar como &quot;pendiente por reponer&quot;
                      </label>
                    )}

                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={submittingMove}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                      >
                        {submittingMove && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {submittingMove
                          ? 'Guardando...'
                          : activeMove.type === 'deposit'
                          ? 'Confirmar aporte'
                          : 'Confirmar retiro'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMove(null)}
                        className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                {isExpanded && (
                  <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                    {movements.length === 0 ? (
                      <p className="text-xs text-ink-subtle">Sin movimientos registrados.</p>
                    ) : (
                      movements.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between rounded-lg bg-surface-subtle/60 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="tabular-nums text-ink">{m.date}</span>
                            {m.note && <span className="ml-2 text-ink-muted">· {m.note}</span>}
                          </div>
                          <span
                            className={`font-semibold tabular-nums ${
                              m.type === 'deposit' ? 'text-positive' : 'text-warning'
                            }`}
                          >
                            {m.type === 'deposit' ? '+' : '-'}
                            {formatCurrency(m.amount, goal.currency)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Modal de creación */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="savings-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-xl">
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
                  onChange={(e) => setName(e.target.value)}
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
                    <option value="USDT">USDT</option>
                    <option value="VES">Bs. (VES)</option>
                  </select>
                </div>
              </div>

              {kind === 'goal' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">
                    Monto objetivo
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="Ej. 300"
                    value={targetAmount}
                    onChange={(e) => setTargetAmount(e.target.value)}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
                  />
                </div>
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
    </div>
  )
}
