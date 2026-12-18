import { useMemo, useRef, useState } from 'react'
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
import ModalShell from './ModalShell'
import VoiceMovementPanel from './VoiceMovementPanel'
import Money from './Money'
import { usePreferences } from '../context/PreferencesContext'
import {
  formatNumber,
  formatShortDate,
  todayISO,
  exportToCSV,
} from '../lib/formatters'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'
import {
  MOVEMENT_TYPE_LABELS,
  CURRENCY_LABELS,
  movementSign,
} from '../lib/ledger/constants'
import {
  buildLegsByMovement,
  getVisibleMovements,
} from '../lib/ledger/selectors'

const TYPE_GROUPS = [
  { id: 'income', label: 'Ingreso', icon: Plus },
  { id: 'expense', label: 'Gasto', icon: Minus },
  { id: 'exchange', label: 'Cambio', icon: ArrowLeftRight },
]

const SWIPE_ACTION_WIDTH = 76

export default function Movements({
  data,
  rate,
  bcvRate,
  loadingData = false,
  actions,
}) {
  const { showMethodTag, showCategoryTag } = usePreferences()
  const [showForm, setShowForm] = useState(false)
  const [mode, setMode] = useState('expense')
  const [showMoreTypes, setShowMoreTypes] = useState(false)
  const [inputMode, setInputMode] = useState('manual')
  const [showFilters, setShowFilters] = useState(false)
  const [filterPeriod, setFilterPeriod] = useState('month')
  const [filterType, setFilterType] = useState('all')
  const [filterCategory, setFilterCategory] = useState('all')
  const [includeVoided, setIncludeVoided] = useState(false)
  const [expandedId, setExpandedId] = useState(null)
  const [voidTarget, setVoidTarget] = useState(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidBusy, setVoidBusy] = useState(false)
  const [swipeOpenId, setSwipeOpenId] = useState(null)
  const [swipeDrag, setSwipeDrag] = useState(null)
  const swipeStartRef = useRef({
    id: null,
    x: 0,
    y: 0,
    base: 0,
    offset: 0,
    horizontal: false,
    moved: false,
    lastX: 0,
    lastT: 0,
    velocity: 0,
  })
  const suppressClickRef = useRef(false)

  useLockBodyScroll(showForm || Boolean(voidTarget))

  const legsByMovement = useMemo(
    () => buildLegsByMovement(data.movement_legs || []),
    [data.movement_legs]
  )
  const today = todayISO()
  const visibleTx = useMemo(
    () =>
      getVisibleMovements(
        data.movements || [],
        {
          period: filterPeriod,
          type: filterType,
          category: filterCategory,
          includeVoided,
        },
        today
      ),
    [data.movements, filterPeriod, filterType, filterCategory, includeVoided, today]
  )

  const groupedTx = useMemo(() => {
    const groups = []
    for (const movement of visibleTx) {
      const last = groups[groups.length - 1]
      if (last && last.date === movement.date) {
        last.items.push(movement)
      } else {
        groups.push({ date: movement.date, items: [movement] })
      }
    }
    return groups
  }, [visibleTx])

  const accountById = useMemo(
    () => new Map((data.accounts || []).map((a) => [a.id, a])),
    [data.accounts]
  )
  const categoryById = useMemo(
    () => new Map((data.categories || []).map((c) => [c.id, c])),
    [data.categories]
  )
  const sortedCategories = useMemo(
    () =>
      [...(data.categories || [])].sort((a, b) =>
        String(a.name || '').localeCompare(String(b.name || ''), 'es')
      ),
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
    setShowMoreTypes(false)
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

  const handleRowTouchStart = (e, id) => {
    const touch = e.touches?.[0]
    if (!touch) return
    const base = swipeOpenId === id ? SWIPE_ACTION_WIDTH : 0
    swipeStartRef.current = {
      id,
      x: touch.clientX,
      y: touch.clientY,
      base,
      offset: base,
      horizontal: false,
      moved: false,
      lastX: touch.clientX,
      lastT: e.timeStamp || Date.now(),
      velocity: 0,
    }
    suppressClickRef.current = false
    if (swipeOpenId && swipeOpenId !== id) setSwipeOpenId(null)
  }

  const handleRowTouchMove = (e, id) => {
    const start = swipeStartRef.current
    if (start.id !== id) return
    // Multi-touch: se ignora cualquier dedo extra una vez iniciado el gesto.
    if (e.touches && e.touches.length > 1) return
    const touch = e.touches?.[0]
    if (!touch) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (!start.horizontal) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      if (Math.abs(dx) > Math.abs(dy)) {
        start.horizontal = true
      } else {
        start.id = null
        return
      }
    }
    start.moved = true

    const now = e.timeStamp || Date.now()
    const dt = Math.max(1, now - (start.lastT || now))
    if (now !== start.lastT) {
      start.velocity = (touch.clientX - (start.lastX ?? touch.clientX)) / dt
      start.lastX = touch.clientX
      start.lastT = now
    }

    const raw = start.base + dx
    let nextOffset
    if (raw > SWIPE_ACTION_WIDTH) {
      nextOffset = SWIPE_ACTION_WIDTH + (raw - SWIPE_ACTION_WIDTH) * 0.2
    } else if (raw < 0) {
      nextOffset = raw * 0.2
    } else {
      nextOffset = raw
    }
    start.offset = nextOffset
    setSwipeDrag({ id, offset: nextOffset })
  }

  const handleRowTouchEnd = (e, id) => {
    const start = swipeStartRef.current
    if (start.id !== id) return
    if (start.moved) {
      // Flick (velocidad > 0.11 px/ms) o pasar de la mitad abre la tarjeta.
      const flick = (start.velocity || 0) > 0.11
      const passedHalf = start.offset > SWIPE_ACTION_WIDTH / 2
      setSwipeOpenId(flick || passedHalf ? id : null)
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 350)
    }
    setSwipeDrag(null)
    start.id = null
    start.velocity = 0
  }

  const handleRowClick = (e, id) => {
    if (suppressClickRef.current) return
    if (e.target.closest('button')) return
    if (swipeOpenId === id) {
      setSwipeOpenId(null)
      return
    }
    setExpandedId((prev) => (prev === id ? null : id))
  }

  const filtersActive =
    filterPeriod !== 'month' ||
    filterType !== 'all' ||
    filterCategory !== 'all' ||
    includeVoided

  const activeCategoryLabel =
    filterCategory === 'none'
      ? 'Sin categoría'
      : categoryById.get(filterCategory)?.name || 'Categoría'

  const formatAccountLabel = (account) => {
    if (!account) return 'Cuenta'
    const name = account.name || 'Cuenta'
    const currencyLabel = CURRENCY_LABELS[account.currency] || account.currency
    if (!currencyLabel) return name
    if (name.includes(currencyLabel) || name.includes(`(${account.currency})`)) {
      return name
    }
    return `${name} (${currencyLabel})`
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Movimientos</h2>
          <p className="text-xs text-ink-subtle">
            {visibleTx.length} registro{visibleTx.length === 1 ? '' : 's'}
            {filtersActive ? ' · filtros activos' : ''}
          </p>
          {filterCategory !== 'all' && (
            <button
              type="button"
              onClick={() => setFilterCategory('all')}
              title="Quitar filtro de categoría"
              className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-ink transition hover:border-accent/60"
            >
              Categoría: {activeCategoryLabel}
              <X className="h-3 w-3 text-ink-muted" aria-hidden="true" />
            </button>
          )}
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
            aria-label="Registrar movimiento"
            title="Registrar movimiento"
            className="press inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-accent-ink shadow-xs transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Registrar
          </button>
        </div>
      </div>

      {showFilters && (
        <div className="rounded-xl border border-border bg-surface p-3 sm:p-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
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
                <option value="transfer">Entre cuentas</option>
                <option value="exchange">Cambios</option>
                <option value="debt">Deudas</option>
                <option value="savings">Ahorros</option>
                <option value="adjustment">Ajustes</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                Categoría
              </label>
              <select
                aria-label="Filtrar por categoría"
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink outline-none focus:border-accent"
              >
                <option value="all">Todas las categorías</option>
                {sortedCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
                <option value="none">Sin categoría</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-1 lg:justify-end">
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
                    setFilterCategory('all')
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
            <p className="text-sm font-medium text-ink-muted">Todavía no hay movimientos en este período</p>
            <p className="mt-1 text-xs text-ink-subtle">
              Anota tu primer ingreso o gasto y aparecerá aquí.
            </p>
            <button
              type="button"
              onClick={() => openMovementModal('expense')}
              className="press mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Registrar movimiento
            </button>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {groupedTx.map((group) => (
              <section key={group.date} aria-label={formatShortDate(group.date, today)}>
                <div className="flex items-center justify-between border-b border-border bg-surface-subtle/60 px-4 py-1.5 sm:px-5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    {formatShortDate(group.date, today)}
                  </h3>
                  <span className="text-[10px] tabular-nums text-ink-subtle">
                    {group.items.length} mov.
                  </span>
                </div>
                <div className="divide-y divide-border">
                  {group.items.map((m) => {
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
                    const typeLabel = MOVEMENT_TYPE_LABELS[m.type] || m.type
                    const note = String(m.note || '').trim()
                    const title = note || debt?.creditor || goal?.name || cat?.name || typeLabel
                    const showTypeInMeta = title !== typeLabel
                    const accountRoute = accLegs
                      .map((l) => formatAccountLabel(accountById.get(l.account_id)))
                      .join(' → ')
                    const isRoute = m.type === 'transfer' || m.type === 'exchange'
                    const hasMeta =
                      showTypeInMeta ||
                      Boolean(accountRoute) ||
                      Boolean(goalLegs.length) ||
                      Boolean(debt)
                    const visibleMethod = showMethodTag ? methodLabel : ''
                    const visibleCategory = showCategoryTag ? cat : null
                    const hasChips = Boolean(visibleMethod || visibleCategory)

                    const signedAmountClass =
                      sign > 0 ? 'text-positive' : sign < 0 ? 'text-negative' : 'text-ink'
                    const dragOffset = swipeDrag?.id === m.id ? swipeDrag.offset : null
                    const swipeOffset =
                      dragOffset ?? (swipeOpenId === m.id ? SWIPE_ACTION_WIDTH : 0)
                    const isDragging = dragOffset !== null

                    return (
                <div key={m.id} className={voided ? 'opacity-60' : ''}>
                  <div className="relative overflow-hidden sm:overflow-visible">
                    {!voided && (
                      <button
                        type="button"
                        onClick={() => {
        setSwipeOpenId(null)
        setVoidTarget(m)
        if (!voidTarget || voidTarget.id !== m.id) setVoidReason('')
                        }}
                        tabIndex={swipeOpenId === m.id ? 0 : -1}
                        aria-hidden={swipeOpenId !== m.id}
                        aria-label="Anular movimiento"
                        className="absolute inset-y-0 left-0 flex w-[76px] items-center justify-center gap-1.5 bg-negative text-[11px] font-semibold text-white sm:hidden"
                      >
                        <Trash2 className="h-4 w-4" />
                        Anular
                      </button>
                    )}
                    <div
                      onClick={(e) => handleRowClick(e, m.id)}
                      onTouchStart={(e) => handleRowTouchStart(e, m.id)}
                      onTouchMove={(e) => handleRowTouchMove(e, m.id)}
                      onTouchEnd={(e) => handleRowTouchEnd(e, m.id)}
                      onTouchCancel={(e) => handleRowTouchEnd(e, m.id)}
                      style={{ transform: `translateX(${swipeOffset}px)` }}
                      className={`relative touch-pan-y bg-surface px-4 py-3.5 sm:px-5 sm:hover:bg-surface-subtle/40 ${
                        isDragging ? '' : 'transition-transform duration-[250ms] ease-[var(--motion-ease-drawer)]'
                      }`}
                    >
                  <div className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:h-9 sm:w-9 ${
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
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                          <p
                            className={`min-w-0 break-words text-sm font-semibold leading-snug text-ink ${
                              voided ? 'line-through' : ''
                            }`}
                          >
                            {title}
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

                        <div className="flex shrink-0 items-start gap-1 sm:gap-2">
                          <div className="text-right">
                            <p
                              className={`whitespace-nowrap text-sm font-semibold tabular-nums ${signedAmountClass}`}
                            >
                              <Money
                                amount={sign < 0 ? -Math.abs(Number(m.amount) || 0) : Math.abs(Number(m.amount) || 0)}
                                currency={m.currency}
                                signed={sign !== 0}
                              />
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : m.id)}
                            aria-label="Ver detalle"
                            title={isExpanded ? 'Ocultar detalle' : 'Ver detalle'}
                            className="hidden rounded-lg p-1 text-ink-subtle transition hover:bg-surface-subtle hover:text-ink sm:inline-flex"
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
                              className="hidden rounded-lg p-1 text-ink-subtle transition hover:bg-negative-soft hover:text-negative sm:inline-flex"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {hasMeta && (
                        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 break-words text-xs text-ink-subtle">
                          {showTypeInMeta && <span>{typeLabel}</span>}
                          {showTypeInMeta && (accountRoute || goalLegs.length > 0 || debt) && (
                            <span aria-hidden="true">·</span>
                          )}
                          {accountRoute && (
                            <span className={isRoute ? 'font-medium text-ink-muted' : ''}>
                              {accountRoute}
                            </span>
                          )}
                          {goalLegs.length > 0 && goal && (
                            <>
                              {accountRoute && <span aria-hidden="true">·</span>}
                              <span>{goal.name}</span>
                            </>
                          )}
                          {goalLegs.length > 0 && !goal && (
                            <>
                              {accountRoute && <span aria-hidden="true">·</span>}
                              <span>Apartado</span>
                            </>
                          )}
                          {debt && (
                            <>
                              {(accountRoute || goalLegs.length > 0) && (
                                <span aria-hidden="true">·</span>
                              )}
                              <span>
                                {debt.creditor} ({debt.direction === 'receivable' ? 'por cobrar' : 'por pagar'})
                              </span>
                            </>
                          )}
                        </p>
                      )}

                      {hasChips && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {visibleMethod && (
                            <span className="rounded-md bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                              {visibleMethod}
                            </span>
                          )}
                          {visibleCategory && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: visibleCategory.color || '#667085' }}
                              />
                              {visibleCategory.name}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="bg-surface px-4 pb-3.5 sm:px-5">
                    <div className="grid gap-1.5 rounded-xl bg-surface-subtle/60 p-3 text-[11px] text-ink-muted sm:grid-cols-2">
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
                      {Number(m.fee_amount) > 0 && (
                        <p>
                          Comisión:{' '}
                          <Money
                            amount={m.fee_amount}
                            currency={m.fee_currency || m.currency}
                            className="font-medium tabular-nums text-warning"
                          />
                        </p>
                      )}
                      {(m.currency === 'VES' || m.currency === 'USD_BCV') && (
                        <p>
                          Equivalente:{' '}
                          <Money
                            amount={m.amount_usdt}
                            currency="USDT"
                            className="tabular-nums"
                          />
                        </p>
                      )}
                      {legs.map((l) => (
                        <p key={l.id} className="sm:col-span-2">
                          Pata:{' '}
                          {l.account_id
                            ? accountById.get(l.account_id)?.name || 'Cuenta'
                            : goalById.get(l.savings_goal_id)?.name || 'Apartado'}{' '}
                          ·{' '}
                          <Money
                            amount={l.delta}
                            currency={l.currency}
                            signed
                            className={`font-semibold tabular-nums ${Number(l.delta) >= 0 ? 'text-positive' : 'text-negative'}`}
                          />
                        </p>
                      ))}
                      {m.debt_amount != null && (
                        <p>
                          Aplicado a deuda:{' '}
                          <Money
                            amount={m.debt_amount}
                            currency={debt?.currency || m.currency}
                            className="tabular-nums"
                          />
                        </p>
                      )}
                      {Number(m.replenish_delta) !== 0 && (
                        <p>
                          Reposición:{' '}
                          <Money
                            amount={m.replenish_delta}
                            currency={goal?.currency || m.currency}
                            signed
                            className="tabular-nums"
                          />
                        </p>
                      )}
                      {voided && m.voided_at && (
                        <p className="sm:col-span-2">
                          Anulado: <span className="tabular-nums">{String(m.voided_at).slice(0, 16).replace('T', ' ')}</span>
                          {m.void_reason ? ` · ${m.void_reason}` : ''}
                        </p>
                      )}
                    </div>
                    </div>
                  )}
                </div>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Modal registrar movimiento */}
      {showForm && (
        <ModalShell
          open={showForm}
          onClose={() => setShowForm(false)}
          labelledBy="movement-modal-title"
          className="max-h-[92dvh] overflow-hidden sm:max-h-[90vh]"
        >
          <div className="hide-scrollbar min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1 sm:p-6">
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
                className={`press flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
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
                className={`press flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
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
                <div className="mb-4 space-y-1.5">
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-subtle p-1 text-[11px] font-medium">
                    {TYPE_GROUPS.map((g) => {
                      const Icon = g.icon
                      const active = mode === g.id
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => {
                            setMode(g.id)
                            setShowMoreTypes(false)
                          }}
                          className={`flex items-center justify-center gap-1 rounded-lg py-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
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

                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      {mode === 'transfer' && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-ink">
                          <ArrowLeftRight className="h-3 w-3" />
                          Entre cuentas
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowMoreTypes((prev) => !prev)}
                      aria-expanded={showMoreTypes}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-muted transition hover:border-border-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      Más
                      <ChevronDown
                        className={`h-3 w-3 transition-transform ${
                          showMoreTypes ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {showMoreTypes && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('transfer')
                          setShowMoreTypes(false)
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                          mode === 'transfer'
                            ? 'border-accent/40 bg-accent-soft text-ink'
                            : 'border-border bg-surface text-ink-muted hover:border-border-strong hover:text-ink'
                        }`}
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                        Entre cuentas
                      </button>
                    </div>
                  )}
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
        </ModalShell>
      )}

      {/* Modal anular movimiento */}
      {voidTarget && (
        <ModalShell
          open={Boolean(voidTarget)}
          onClose={() => setVoidTarget(null)}
          labelledBy="void-modal-title"
          className="sm:max-w-sm"
        >
          <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1 sm:p-6">
            <h3 id="void-modal-title" className="text-base font-bold text-ink">
              Anular movimiento
            </h3>
            <p className="mt-2 text-xs text-ink-muted">
              Se conservará en el historial marcado como anulado y dejará de afectar saldos y reportes.
            </p>
            <div className="mt-3 rounded-xl bg-surface-subtle/60 px-3 py-2 text-xs text-ink">
              <strong>{MOVEMENT_TYPE_LABELS[voidTarget.type] || voidTarget.type}</strong> ·{' '}
              <Money amount={voidTarget.amount} currency={voidTarget.currency} />
              {voidTarget.note ? ` · ${voidTarget.note}` : ''}
            </div>
            <div className="mt-3">
              <label
                htmlFor="movement-void-reason"
                className="mb-1 block text-[11px] font-medium text-ink-muted"
              >
                Motivo (opcional)
              </label>
              <input
                id="movement-void-reason"
                type="text"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </div>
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
                className="press inline-flex w-1/2 items-center justify-center gap-2 rounded-xl bg-negative py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {voidBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                {voidBusy ? 'Anulando...' : 'Anular'}
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  )
}
