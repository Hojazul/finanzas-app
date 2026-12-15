import { useMemo, useState } from 'react'
import {
  Plus,
  Minus,
  ArrowLeftRight,
  Download,
  Trash2,
  X,
  Loader2,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Mic,
  Pencil,
} from 'lucide-react'
import MovementForm from './MovementForm'
import VoiceMovementPanel from './VoiceMovementPanel'
import {
  formatCurrency,
  formatUSDT,
  formatNumber,
  todayISO,
  exportToCSV,
} from '../lib/formatters'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'
import {
  MOVEMENT_TYPE_LABELS,
  movementSign,
} from '../lib/ledger/constants'
import {
  buildLegsByMovement,
  getVisibleMovements,
} from '../lib/ledger/selectors'

const TYPE_GROUPS = [
  { id: 'income', label: 'Ingreso', icon: Plus },
  { id: 'expense', label: 'Gasto', icon: Minus },
  { id: 'transfer', label: 'Transferencia', icon: ArrowLeftRight },
  { id: 'exchange', label: 'Cambio', icon: ArrowLeftRight },
]

export default function Movements({
  data,
  rate,
  bcvRate,
  loadingData = false,
  actions,
}) {
  const [showForm, setShowForm] = useState(false)
  const [mode, setMode] = useState('expense')
  const [inputMode, setInputMode] = useState('manual')
  const [showFilters, setShowFilters] = useState(false)
  const [filterPeriod, setFilterPeriod] = useState('month')
  const [filterType, setFilterType] = useState('all')
  const [includeVoided, setIncludeVoided] = useState(false)
  const [expandedId, setExpandedId] = useState(null)
  const [voidTarget, setVoidTarget] = useState(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidBusy, setVoidBusy] = useState(false)

  useLockBodyScroll(showForm || Boolean(voidTarget))

  const legsByMovement = useMemo(
    () => buildLegsByMovement(data.movement_legs || []),
    [data.movement_legs]
  )
  const visibleTx = useMemo(
    () =>
      getVisibleMovements(
        data.movements || [],
        { period: filterPeriod, type: filterType, includeVoided },
        todayISO()
      ),
    [data.movements, filterPeriod, filterType, includeVoided]
  )

  const accountById = useMemo(
    () => new Map((data.accounts || []).map((a) => [a.id, a])),
    [data.accounts]
  )
  const categoryById = useMemo(
    () => new Map((data.categories || []).map((c) => [c.id, c])),
    [data.categories]
  )
  const methodById = useMemo(
    () => new Map((data.payment_methods || []).map((m) => [m.id, m])),
    [data.payment_methods]
  )
  const debtById = useMemo(
    () => new Map((data.debts || []).map((d) => [d.id, d])),
    [data.debts]
  )
  const goalById = useMemo(
    () => new Map((data.savings_goals || []).map((g) => [g.id, g])),
    [data.savings_goals]
  )

  const openMovementModal = (initialMode = 'expense') => {
    setMode(initialMode)
    setInputMode('manual')
    setShowForm(true)
  }

  const handleSubmit = async (payload) => {
    const res = await actions.addMovement(payload)
    if (res.ok) setShowForm(false)
    return res
  }

  const handleVoid = async () => {
    if (!voidTarget || voidBusy) return
    setVoidBusy(true)
    try {
      const res = await actions.voidMovement(voidTarget.id, voidReason)
      if (res.ok) {
        setVoidTarget(null)
        setVoidReason('')
      }
    } finally {
      setVoidBusy(false)
    }
  }

  const handleExport = () => {
    const rows = visibleTx.map((m) => {
      const legs = legsByMovement.get(m.id) || []
      const accounts = legs
        .filter((l) => l.account_id)
        .map((l) => accountById.get(l.account_id)?.name || 'Cuenta')
      const goals = legs
        .filter((l) => l.savings_goal_id)
        .map((l) => goalById.get(l.savings_goal_id)?.name || 'Apartado')
      const cat = categoryById.get(m.category_id)
      const debt = debtById.get(m.debt_id)
      return {
        Fecha: m.date,
        Tipo: MOVEMENT_TYPE_LABELS[m.type] || m.type,
        Estado: m.status === 'voided' ? 'Anulado' : 'Publicado',
        Monto: m.amount,
        Moneda: m.currency,
        Comision: m.fee_amount || 0,
        Moneda_Comision: m.fee_currency || '',
        Metodo: methodById.get(m.method_id)?.name || m.method_name || '',
        Cuentas: accounts.join(' / '),
        Apartados: goals.join(' / '),
        Categoria: cat?.name || '',
        Deuda: debt ? `${debt.creditor} - ${debt.description}` : '',
        Tasa: m.rate_used,
        Equivalente_USDT: Number(m.amount_usdt || 0).toFixed(2),
        Comision_USDT: Number(m.fee_usdt || 0).toFixed(2),
        Nota: m.note || '',
      }
    })
    exportToCSV(`movimientos-${todayISO()}.csv`, rows)
  }

  const filtersActive = filterPeriod !== 'month' || filterType !== 'all' || includeVoided

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Movimientos</h2>
          <p className="text-xs text-ink-subtle">
            {visibleTx.length} registro{visibleTx.length === 1 ? '' : 's'}
            {filtersActive ? ' · filtros activos' : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
              showFilters || filtersActive
                ? 'border-accent/40 bg-accent-soft text-ink'
                : 'border-border bg-surface text-ink-muted hover:border-border-strong hover:text-ink'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filtros
            {filtersActive && (
              <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => openMovementModal('expense')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            Registrar movimiento
          </button>
        </div>
      </div>

      {showFilters && (
        <div className="rounded-xl border border-border bg-surface p-3 sm:p-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                Período
              </label>
              <select
                aria-label="Filtrar por período"
                value={filterPeriod}
                onChange={(e) => setFilterPeriod(e.target.value)}
                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink outline-none focus:border-accent"
              >
                <option value="day">Hoy</option>
                <option value="week">Últimos 7 días</option>
                <option value="month">Este mes</option>
                <option value="all">Todos</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                Tipo
              </label>
              <select
                aria-label="Filtrar por tipo"
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink outline-none focus:border-accent"
              >
                <option value="all">Todos los tipos</option>
                <option value="income">Ingresos</option>
                <option value="expense">Gastos</option>
                <option value="transfer">Transferencias</option>
                <option value="exchange">Cambios</option>
                <option value="debt">Deudas</option>
                <option value="savings">Ahorros</option>
                <option value="adjustment">Ajustes</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                <input
                  type="checkbox"
                  checked={includeVoided}
                  onChange={(e) => setIncludeVoided(e.target.checked)}
                  className="rounded border-border-strong accent-accent"
                />
                Anulados
              </label>
              {filtersActive && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterPeriod('month')
                    setFilterType('all')
                    setIncludeVoided(false)
                  }}
                  className="px-1 py-1.5 text-xs font-medium text-accent hover:underline"
                >
                  Limpiar
                </button>
              )}
              <button
                type="button"
                onClick={handleExport}
                disabled={visibleTx.length === 0}
                title="Exportar movimientos visibles a CSV"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted transition hover:border-border-strong hover:text-ink disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-surface">
        {loadingData && (data.movements || []).length === 0 ? (
          <div className="divide-y divide-border animate-pulse" aria-busy="true">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center justify-between px-5 py-4">
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-xl bg-surface-subtle" />
                  <div className="space-y-2">
                    <div className="h-3.5 w-36 rounded bg-surface-subtle" />
                    <div className="h-3 w-24 rounded bg-surface-subtle" />
                  </div>
                </div>
                <div className="h-4 w-20 rounded bg-surface-subtle" />
              </div>
            ))}
          </div>
        ) : visibleTx.length === 0 ? (
          <div className="py-14 text-center">
            <p className="text-sm font-medium text-ink-muted">No hay movimientos en este período</p>
            <p className="mt-1 text-xs text-ink-subtle">
              Registra un ingreso, gasto, transferencia o cambio para verlo aquí.
            </p>
            <button
              type="button"
              onClick={() => openMovementModal('expense')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Registrar movimiento
            </button>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {visibleTx.map((m) => {
              const legs = legsByMovement.get(m.id) || []
              const accLegs = legs.filter((l) => l.account_id)
              const goalLegs = legs.filter((l) => l.savings_goal_id)
              const cat = categoryById.get(m.category_id)
              const debt = debtById.get(m.debt_id)
              const goal = goalById.get(m.savings_goal_id)
              const methodLabel = methodById.get(m.method_id)?.name || m.method_name
              const sign = movementSign(m.type)
              const voided = m.status === 'voided'
              const isExpanded = expandedId === m.id

              const signedAmountClass =
                sign > 0 ? 'text-positive' : sign < 0 ? 'text-negative' : 'text-ink'

              return (
                <div
                  key={m.id}
                  className={`px-4 py-3.5 transition hover:bg-surface-subtle/40 sm:px-5 ${
                    voided ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex items-start gap-3 sm:items-center">
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:mt-0 sm:h-9 sm:w-9 ${
                        m.type === 'income' || m.type === 'debt_collection' || m.type === 'savings_withdrawal'
                          ? 'bg-positive-soft text-positive'
                          : m.type === 'transfer' || m.type === 'exchange' || m.type === 'adjustment_in' || m.type === 'adjustment_out'
                          ? 'bg-accent-soft text-accent'
                          : 'bg-negative-soft text-negative'
                      }`}
                    >
                      {m.type === 'exchange' || m.type === 'transfer' ? (
                        <ArrowLeftRight className="h-4 w-4" />
                      ) : sign > 0 ? (
                        <Plus className="h-4 w-4" />
                      ) : (
                        <Minus className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                          <p
                            className={`min-w-0 break-words text-sm font-semibold leading-snug text-ink ${
                              voided ? 'line-through' : ''
                            }`}
                          >
                            {MOVEMENT_TYPE_LABELS[m.type] || m.type}
                            {m.note ? ` · ${m.note}` : ''}
                          </p>
                          {voided && (
                            <span className="shrink-0 rounded-md bg-negative-soft px-1.5 py-0.5 text-[10px] font-semibold text-negative">
                              Anulado
                            </span>
                          )}
                          {m.frequency && m.frequency !== 'once' && (
                            <span className="shrink-0 rounded-md bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                              {m.frequency}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                          <div className="text-right">
                            <p
                              className={`whitespace-nowrap text-sm font-semibold tabular-nums ${signedAmountClass}`}
                            >
                              {sign > 0 ? '+' : sign < 0 ? '-' : ''}
                              {formatCurrency(m.amount, m.currency)}
                            </p>
                            {Number(m.fee_amount) > 0 && (
                              <p className="whitespace-nowrap text-[11px] tabular-nums text-warning">
                                comisión {formatCurrency(m.fee_amount, m.fee_currency || m.currency)}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : m.id)}
                            aria-label="Ver detalle"
                            className="rounded-lg p-1 text-ink-subtle transition hover:bg-surface-subtle hover:text-ink"
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-4 w-4" />
                            ) : (
                              <ChevronDown className="h-4 w-4" />
                            )}
                          </button>
                          {!voided && (
                            <button
                              type="button"
                              onClick={() => {
                                setVoidTarget(m)
                                setVoidReason('')
                              }}
                              aria-label="Anular movimiento"
                              title="Anular movimiento"
                              className="rounded-lg p-1 text-ink-subtle transition hover:bg-negative-soft hover:text-negative"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="flex flex-wrap gap-x-1.5 gap-y-0.5 break-words text-xs text-ink-subtle">
                        <span className="whitespace-nowrap tabular-nums">{m.date}</span>
                        {accLegs.length > 0 && (
                          <span>
                            ·{' '}
                            {accLegs
                              .map((l) => accountById.get(l.account_id)?.name || 'Cuenta')
                              .join(' → ')}
                          </span>
                        )}
                        {goalLegs.length > 0 && (
                          <span>· {goal?.name || 'Apartado'}</span>
                        )}
                        {cat && <span>· {cat.name}</span>}
                        {debt && (
                          <span>
                            · {debt.creditor} ({debt.direction === 'receivable' ? 'por cobrar' : 'por pagar'})
                          </span>
                        )}
                        {methodLabel && <span>· {methodLabel}</span>}
                      </p>

                      {(m.currency === 'VES' || m.currency === 'USD_BCV') && (
                        <p className="font-mono text-[11px] tabular-nums text-ink-subtle">
                          ≈ {formatUSDT(m.amount_usdt)}
                          {Number(m.rate_used) > 1 ? ` · tasa ${formatNumber(m.rate_used)}` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-3 grid gap-1.5 rounded-xl bg-surface-subtle/60 p-3 text-[11px] text-ink-muted sm:grid-cols-2">
                      <p>
                        Tipo: <strong className="text-ink">{MOVEMENT_TYPE_LABELS[m.type] || m.type}</strong>
                      </p>
                      <p>
                        Creado: <span className="tabular-nums">{String(m.created_at || '').slice(0, 16).replace('T', ' ')}</span>
                      </p>
                      <p>
                        Tasa usada: <span className="tabular-nums">{formatNumber(m.rate_used)}</span>
                      </p>
                      <p>
                        Tasa BCV: <span className="tabular-nums">{formatNumber(m.bcv_rate_used)}</span>
                      </p>
                      {legs.map((l) => (
                        <p key={l.id} className="sm:col-span-2">
                          Pata:{' '}
                          {l.account_id
                            ? accountById.get(l.account_id)?.name || 'Cuenta'
                            : goalById.get(l.savings_goal_id)?.name || 'Apartado'}{' '}
                          ·{' '}
                          <span className={`font-semibold tabular-nums ${Number(l.delta) >= 0 ? 'text-positive' : 'text-negative'}`}>
                            {Number(l.delta) >= 0 ? '+' : ''}
                            {formatCurrency(l.delta, l.currency)}
                          </span>
                        </p>
                      ))}
                      {m.debt_amount != null && (
                        <p>
                          Aplicado a deuda:{' '}
                          <span className="tabular-nums">
                            {formatCurrency(m.debt_amount, debt?.currency || m.currency)}
                          </span>
                        </p>
                      )}
                      {Number(m.replenish_delta) !== 0 && (
                        <p>
                          Reposición:{' '}
                          <span className="tabular-nums">
                            {m.replenish_delta > 0 ? '+' : ''}
                            {formatCurrency(m.replenish_delta, goal?.currency || m.currency)}
                          </span>
                        </p>
                      )}
                      {voided && m.voided_at && (
                        <p className="sm:col-span-2">
                          Anulado: <span className="tabular-nums">{String(m.voided_at).slice(0, 16).replace('T', ' ')}</span>
                          {m.void_reason ? ` · ${m.void_reason}` : ''}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Modal registrar movimiento */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="movement-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 id="movement-modal-title" className="text-base font-bold text-ink">
                Registrar movimiento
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

            <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-surface-subtle p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setInputMode('manual')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                  inputMode === 'manual'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
                Manual
              </button>
              <button
                type="button"
                onClick={() => setInputMode('voice')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                  inputMode === 'voice'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
                Por voz
              </button>
            </div>

            {inputMode === 'manual' ? (
              <>
                <div className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-surface-subtle p-1 text-[11px] font-medium">
                  {TYPE_GROUPS.map((g) => {
                    const Icon = g.icon
                    const active = mode === g.id
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setMode(g.id)}
                        className={`flex items-center justify-center gap-1 rounded-lg py-2 transition ${
                          active
                            ? 'bg-surface text-ink shadow-xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {g.label}
                      </button>
                    )
                  })}
                </div>

                <MovementForm
                  key={mode}
                  mode={mode}
                  data={data}
                  rate={rate}
                  bcvRate={bcvRate}
                  onCancel={() => setShowForm(false)}
                  onSubmit={handleSubmit}
                  onAddCategory={actions.addCategory}
                />
              </>
            ) : (
              <VoiceMovementPanel
                data={data}
                rate={rate}
                bcvRate={bcvRate}
                actions={actions}
                onCompleted={() => setShowForm(false)}
              />
            )}
          </div>
        </div>
      )}

      {/* Modal anular movimiento */}
      {voidTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="void-modal-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-xl">
            <h3 id="void-modal-title" className="text-base font-bold text-ink">
              Anular movimiento
            </h3>
            <p className="mt-2 text-xs text-ink-muted">
              Se conservará en el historial marcado como anulado y dejará de afectar saldos y reportes.
            </p>
            <div className="mt-3 rounded-xl bg-surface-subtle/60 px-3 py-2 text-xs text-ink">
              <strong>{MOVEMENT_TYPE_LABELS[voidTarget.type] || voidTarget.type}</strong> ·{' '}
              {formatCurrency(voidTarget.amount, voidTarget.currency)}
              {voidTarget.note ? ` · ${voidTarget.note}` : ''}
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
                disabled={voidBusy}
                onClick={() => setVoidTarget(null)}
                className="w-1/2 rounded-xl border border-border bg-surface-subtle py-2.5 text-sm font-medium text-ink disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={voidBusy}
                onClick={handleVoid}
                className="inline-flex w-1/2 items-center justify-center gap-2 rounded-xl bg-negative py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {voidBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                {voidBusy ? 'Anulando...' : 'Anular'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
