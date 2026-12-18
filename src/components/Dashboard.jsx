import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Wallet,
  PiggyBank,
  CreditCard,
  Plus,
  ArrowRight,
  ArrowLeftRight,
  Loader2,
  Pencil,
  Trash2,
  SlidersHorizontal,
  X,
  Link2,
  HandCoins,
  RotateCcw,
  MoreVertical,
} from 'lucide-react'
import {
  formatUSDT,
  formatVES,
  formatInputNumber,
  parseAmount,
  toUSDT,
  toVES,
  convertCurrency,
  todayISO,
} from '../lib/formatters'
import { formatMoney, maskCurrency } from '../lib/privacy'
import { usePrivacy } from '../context/PrivacyContext'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'
import ModalShell from './ModalShell'
import AmountInput from './AmountInput'
import Money from './Money'
import {
  CURRENCY_OPTIONS,
  CURRENCY_LABELS,
  sortAccountsForDisplay,
} from '../lib/ledger/constants'
import {
  getAccountBalanceMap,
  getAccountMovementCountMap,
  getGoalStatesMap,
  getDebtStatesMap,
  getPeriodSummary,
  getLiquidityUSDT,
  getSavingsUSDT,
  getDebtsSummary,
} from '../lib/ledger/selectors'

export default function Dashboard({
  data,
  rate,
  bcvRate,
  displayCurrency = 'USDT',
  loadingData = false,
  dataReady = true,
  actions,
  onNavigate,
}) {
  const [showManageAccounts, setShowManageAccounts] = useState(false)
  const [showNewAccount, setShowNewAccount] = useState(false)
  const [accName, setAccName] = useState('')
  const [accCurrency, setAccCurrency] = useState('USDT')
  const [accBalance, setAccBalance] = useState('')
  const [accOpeningDate, setAccOpeningDate] = useState(todayISO())
  const [submittingAcc, setSubmittingAcc] = useState(false)

  const [editingAccId, setEditingAccId] = useState(null)
  const [editAccForm, setEditAccForm] = useState({ name: '', balance: '', openingDate: '' })
  const [savingAccId, setSavingAccId] = useState(null)
  const [confirmDeleteAccId, setConfirmDeleteAccId] = useState(null)
  const [deletingAccId, setDeletingAccId] = useState(null)
  const [accountMenuId, setAccountMenuId] = useState(null)
  const accountMenuRef = useRef(null)
  // Los estados vacíos se animan solo la primera vez en la sesión.
  const emptyIntroRef = useRef(false)
  const emptyIntro = !emptyIntroRef.current

  const [adjustAccId, setAdjustAccId] = useState(null)
  const [adjustForm, setAdjustForm] = useState({
    type: 'adjustment_in',
    amount: '',
    note: '',
  })
  const [adjustBusy, setAdjustBusy] = useState(false)
  const [adjustError, setAdjustError] = useState('')

  const [period, setPeriod] = useState('month')

  const { hideAmounts } = usePrivacy()

  useLockBodyScroll(showManageAccounts)

  const accounts = data.accounts || []
  const movements = data.movements || []
  const legs = data.movement_legs || []

  const balances = useMemo(
    () => getAccountBalanceMap(accounts, movements, legs),
    [accounts, movements, legs]
  )
  const movementCounts = useMemo(() => getAccountMovementCountMap(legs), [legs])
  const goalStates = useMemo(
    () => getGoalStatesMap(data.savings_goals || [], movements, legs),
    [data.savings_goals, movements, legs]
  )
  const debtStates = useMemo(
    () => getDebtStatesMap(data.debts || [], movements),
    [data.debts, movements]
  )
  const periodSummary = useMemo(
    () => getPeriodSummary(movements, data.categories || [], period, todayISO()),
    [movements, data.categories, period]
  )

  const totalAccountsUSDT = useMemo(
    () => getLiquidityUSDT(accounts, balances, rate, bcvRate),
    [accounts, balances, rate, bcvRate]
  )
  const totalSavingsUSDT = useMemo(
    () => getSavingsUSDT(data.savings_goals || [], goalStates, rate, bcvRate),
    [data.savings_goals, goalStates, rate, bcvRate]
  )
  const debtsSummary = useMemo(
    () => getDebtsSummary(data.debts || [], debtStates, rate, bcvRate),
    [data.debts, debtStates, rate, bcvRate]
  )

  const hasEmptyState =
    periodSummary.categoryTotals.length === 0 || accounts.length === 0

  // Tras la primera entrada, los estados vacíos dejan de animarse.
  useEffect(() => {
    if (!hasEmptyState || emptyIntroRef.current) return undefined
    const id = window.setTimeout(() => {
      emptyIntroRef.current = true
    }, 700)
    return () => window.clearTimeout(id)
  }, [hasEmptyState])

  const sortedAccounts = sortAccountsForDisplay(accounts)
  const activeAccounts = sortedAccounts.filter((a) => !a.archived_at)

  useEffect(() => {
    if (!showManageAccounts) return
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (accountMenuId) {
        setAccountMenuId(null)
        return
      }
      if (!deletingAccId && !savingAccId && !adjustAccId) {
        setShowManageAccounts(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showManageAccounts, accountMenuId, deletingAccId, savingAccId, adjustAccId])

  useEffect(() => {
    if (!accountMenuId) return
    const onMouseDown = (e) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target)) {
        setAccountMenuId(null)
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [accountMenuId])

  const formatPrimary = (usdtVal) => {
    const converted = convertCurrency(usdtVal, 'USDT', displayCurrency, rate, bcvRate)
    return formatMoney(converted, displayCurrency, { hidden: hideAmounts })
  }

  const formatSecondary = (usdtVal) => {
    if (hideAmounts) {
      if (displayCurrency === 'USDT') return `≈ ${maskCurrency('VES')}`
      if (displayCurrency === 'VES') return `≈ ${maskCurrency('USDT')}`
      return `≈ ${maskCurrency('VES')} · ${maskCurrency('USDT')}`
    }
    const vesStr = formatVES(toVES(usdtVal, 'USDT', rate))
    if (displayCurrency === 'USDT') return `≈ ${vesStr}`
    if (displayCurrency === 'VES') return `≈ ${formatUSDT(usdtVal)}`
    return `≈ ${vesStr} · ${formatUSDT(usdtVal)}`
  }

  const hasPendingBalance = (d, state) => (state?.remaining || 0) > 0.005
  const pendingDebtsList = (data.debts || []).filter(
    (d) =>
      !d.archived_at &&
      hasPendingBalance(d, debtStates.get(d.id)) &&
      (d.direction || 'payable') === 'payable'
  )
  const pendingReceivablesList = (data.debts || []).filter(
    (d) =>
      !d.archived_at &&
      hasPendingBalance(d, debtStates.get(d.id)) &&
      d.direction === 'receivable'
  )

  const showSkeleton = loadingData && !dataReady

  const handleCreateAccount = async (e) => {
    e.preventDefault()
    if (!accName.trim() || submittingAcc) return
    const parsedBalance = accBalance.trim() === '' ? 0 : parseAmount(accBalance)
    if (!Number.isFinite(parsedBalance)) return
    setSubmittingAcc(true)
    try {
      const res = await actions.addAccount({
        name: accName.trim(),
        currency: accCurrency,
        opening_balance: parsedBalance,
        opening_date: accOpeningDate || todayISO(),
      })
      if (res.ok) {
        setAccName('')
        setAccBalance('')
        setAccOpeningDate(todayISO())
        setAccCurrency('USDT')
        setShowNewAccount(false)
      }
    } finally {
      setSubmittingAcc(false)
    }
  }

  const startAdjust = (acc) => {
    setEditingAccId(null)
    setConfirmDeleteAccId(null)
    setAdjustAccId(adjustAccId === acc.id ? null : acc.id)
    setAdjustForm({ type: 'adjustment_in', amount: '', note: '' })
    setAdjustError('')
  }

  const submitAdjust = async (e, acc) => {
    e.preventDefault()
    if (adjustBusy) return
    const parsed = parseAmount(adjustForm.amount)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setAdjustError('Ingresa un monto válido')
      return
    }
    if (!adjustForm.note.trim()) {
      setAdjustError('Escribe una nota que explique el ajuste')
      return
    }
    setAdjustBusy(true)
    try {
      const res = await actions.addMovement({
        type: adjustForm.type,
        date: todayISO(),
        amount: parsed,
        currency: acc.currency,
        account_id: acc.id,
        note: adjustForm.note.trim(),
        fee_amount: 0,
        rate_used: rate || 1,
        bcv_rate_used: bcvRate || rate || 1,
      })
      if (res.ok) {
        setAdjustAccId(null)
        setAdjustForm({ type: 'adjustment_in', amount: '', note: '' })
        setAdjustError('')
      }
    } finally {
      setAdjustBusy(false)
    }
  }

  if (showSkeleton) {
    return (
      <div className="space-y-5 animate-pulse" aria-busy="true" aria-label="Cargando resumen financiero">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="rounded-2xl border border-border bg-surface p-6 lg:col-span-7">
            <div className="h-4 w-28 rounded bg-surface-subtle" />
            <div className="mt-4 h-10 w-48 rounded-lg bg-surface-subtle" />
            <div className="mt-2 h-4 w-32 rounded bg-surface-subtle" />
            <div className="mt-6 space-y-3 border-t border-border pt-4">
              <div className="h-10 rounded-lg bg-surface-subtle" />
              <div className="h-10 rounded-lg bg-surface-subtle" />
            </div>
          </div>
          <div className="divide-y divide-border rounded-2xl border border-border bg-surface lg:col-span-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between px-5 py-4">
                <div className="space-y-2">
                  <div className="h-3.5 w-28 rounded bg-surface-subtle" />
                  <div className="h-5 w-24 rounded bg-surface-subtle" />
                </div>
                <div className="h-9 w-9 rounded-xl bg-surface-subtle" />
              </div>
            ))}
          </div>
        </div>
        <div className="h-48 rounded-2xl border border-border bg-surface p-6" />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Saldo total + cuentas | compromisos */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 sm:p-6 lg:col-span-7">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-muted">
                Liquidez disponible en cuentas
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditingAccId(null)
                  setConfirmDeleteAccId(null)
                  setAdjustAccId(null)
                  setAccountMenuId(null)
                  setShowNewAccount(false)
                  setShowManageAccounts(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-subtle px-2.5 py-1 text-xs font-medium text-ink transition hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <SlidersHorizontal className="h-3 w-3" />
                Gestionar
              </button>
            </div>

            <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums text-ink sm:text-4xl">
              {formatPrimary(totalAccountsUSDT)}
            </p>
            <p className="mt-1 font-mono text-sm tabular-nums text-ink-muted">
              {formatSecondary(totalAccountsUSDT)}
            </p>

            <div className="mt-5 border-t border-border pt-3">
              {activeAccounts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border py-5 text-center text-xs text-ink-subtle">
                  Agrega tu primera cuenta desde <strong>Gestionar</strong>.
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {activeAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-1"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{acc.name}</p>
                        <p className="text-[11px] text-ink-subtle">
                          {CURRENCY_LABELS[acc.currency] || acc.currency} ·{' '}
                          {movementCounts.get(acc.id) || 0} mov.
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums text-ink">
                          <Money amount={balances.get(acc.id) || 0} currency={acc.currency} />
                        </p>
                        {acc.currency !== 'USDT' && (
                          <p className="font-mono text-[11px] tabular-nums text-ink-subtle">
                            ≈{' '}
                            <Money
                              amount={toUSDT(balances.get(acc.id) || 0, acc.currency, rate, bcvRate)}
                              currency="USDT"
                            />
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={() => onNavigate('movements')}
              className="press inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Registrar movimiento
            </button>
            <button
              type="button"
              onClick={() => onNavigate('debts')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-subtle px-3.5 py-2 text-xs font-medium text-ink transition hover:border-border-strong"
            >
              Revisar deudas
              <ArrowRight className="h-3.5 w-3.5 text-ink-subtle" />
            </button>
          </div>
        </section>

        <div className="flex flex-col divide-y divide-border self-start rounded-2xl border border-border bg-surface lg:col-span-5">
          <button
            type="button"
            onClick={() => onNavigate('savings')}
            className="flex w-full items-center justify-between gap-3 rounded-t-2xl px-4 py-2.5 text-left transition hover:bg-surface-subtle/60"
          >
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-ink-muted">
                En ahorros y metas
                <span className="font-normal text-ink-subtle">
                  {' '}
                  · {(data.savings_goals || []).filter((g) => !g.archived_at).length}{' '}
                  {((data.savings_goals || []).filter((g) => !g.archived_at).length === 1) ? 'apartado activo' : 'apartados activos'}
                </span>
              </p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-ink">
                {formatPrimary(totalSavingsUSDT)}
              </p>
            </div>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warning-soft text-warning">
              <PiggyBank className="h-3.5 w-3.5" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('debts')}
            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-surface-subtle/60"
          >
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-ink-muted">
                Deudas por pagar
                <span className="font-normal text-ink-subtle">
                  {' '}
                  · {debtsSummary.payableCount} {debtsSummary.payableCount === 1 ? 'pendiente' : 'pendientes'}
                </span>
              </p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-ink">
                {formatPrimary(debtsSummary.payableUSDT)}
              </p>
            </div>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-negative-soft text-negative">
              <CreditCard className="h-3.5 w-3.5" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('debts')}
            className="flex w-full items-center justify-between gap-3 rounded-b-2xl px-4 py-2.5 text-left transition hover:bg-surface-subtle/60"
          >
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-ink-muted">
                Préstamos por cobrar
                <span className="font-normal text-ink-subtle">
                  {' '}
                  · {debtsSummary.receivableCount} {debtsSummary.receivableCount === 1 ? 'activo' : 'activos'}
                </span>
              </p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-ink">
                {formatPrimary(debtsSummary.receivableUSDT)}
              </p>
            </div>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-positive-soft text-positive">
              <HandCoins className="h-3.5 w-3.5" />
            </div>
          </button>
        </div>
      </div>

      {/* Gastos por categoría + período */}
      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">¿En qué estás gastando?</h2>
            <p className="mt-0.5 text-xs tabular-nums text-ink-subtle">
              Ingresos:{' '}
              <span className="font-medium text-positive">{formatPrimary(periodSummary.incomeUSDT)}</span>
              {' · '}
              Gastos:{' '}
              <span className="font-medium text-negative">{formatPrimary(periodSummary.totalExpenseUSDT)}</span>
              {periodSummary.feesUSDT > 0.005 && (
                <span className="text-ink-subtle">
                  {' '}
                  (incluye comisiones {formatPrimary(periodSummary.feesUSDT)})
                </span>
              )}
              {' · '}
              Neto:{' '}
              <span
                className={`font-semibold ${
                  periodSummary.netUSDT >= 0 ? 'text-positive' : 'text-negative'
                }`}
              >
                {periodSummary.netUSDT >= 0 ? '+' : ''}
                {formatPrimary(periodSummary.netUSDT)}
              </span>
            </p>
          </div>

          <div className="flex rounded-lg bg-surface-subtle p-0.5 text-xs">
            {[
              { id: 'day', label: 'Hoy' },
              { id: 'week', label: '7 días' },
              { id: 'month', label: 'Mes' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  period === p.id
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {loadingData && !dataReady ? (
          <div className="space-y-3 animate-pulse" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div key={i} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-3 w-24 rounded bg-surface-subtle" />
                  <div className="h-3 w-16 rounded bg-surface-subtle" />
                </div>
                <div className="h-1.5 w-full rounded-full bg-surface-subtle" />
              </div>
            ))}
          </div>
        ) : periodSummary.categoryTotals.length === 0 ? (
          <div
            className={`rounded-xl border border-dashed border-border py-8 text-center text-xs text-ink-subtle ${
              emptyIntro ? 'motion-fade-up' : ''
            }`}
          >
            Todavía no hay gastos en este período.
          </div>
        ) : (
          <div className="space-y-3">
            {periodSummary.categoryTotals.slice(0, 6).map((cat) => {
              const pct =
                periodSummary.totalExpenseUSDT > 0
                  ? Math.round((cat.amountUSDT / periodSummary.totalExpenseUSDT) * 100)
                  : 0
              return (
                <div key={cat.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-ink">{cat.name}</span>
                    <span className="shrink-0 tabular-nums text-ink-muted">
                      <strong className="font-semibold text-ink">
                        {formatPrimary(cat.amountUSDT)}
                      </strong>{' '}
                      <span className="text-[11px] text-ink-subtle">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className="progress-fill h-full rounded-full bg-accent"
                      style={{
                        width: `${Math.max(4, pct)}%`,
                        backgroundColor: cat.id === 'fees' ? undefined : cat.color,
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Modal administrar cuentas */}
      {showManageAccounts && (
        <ModalShell
          open={showManageAccounts}
          onClose={() => {
            if (!deletingAccId && !savingAccId && !adjustAccId) {
              setShowManageAccounts(false)
            }
          }}
          labelledBy="manage-accounts-title"
          className="max-h-[92dvh] overflow-hidden sm:max-h-[85vh]"
        >
          <div className="hide-scrollbar min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h3 id="manage-accounts-title" className="text-base font-bold text-ink">
                Administrar cuentas
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingAccId(null)
                    setConfirmDeleteAccId(null)
                    setAdjustAccId(null)
                    setShowNewAccount(!showNewAccount)
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nueva cuenta
                </button>
                <button
                  type="button"
                  disabled={Boolean(deletingAccId || savingAccId || submittingAcc || adjustBusy)}
                  onClick={() => setShowManageAccounts(false)}
                  aria-label="Cerrar"
                  className="rounded-lg p-1.5 text-ink-subtle hover:bg-surface-subtle hover:text-ink disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {showNewAccount && (
              <form
                onSubmit={handleCreateAccount}
                className="mb-4 space-y-2.5 rounded-xl border border-border bg-surface-subtle/60 p-3"
              >
                <p className="text-xs font-semibold text-ink">Agregar nueva cuenta</p>
                <div>
                  <label
                    htmlFor="new-account-name"
                    className="mb-1 block text-[11px] font-medium text-ink-muted"
                  >
                    Nombre de la cuenta
                  </label>
                  <input
                    id="new-account-name"
                    type="text"
                    required
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="new-account-currency"
                      className="mb-1 block text-[11px] font-medium text-ink-muted"
                    >
                      Moneda
                    </label>
                    <select
                      id="new-account-currency"
                      value={accCurrency}
                      onChange={(e) => setAccCurrency(e.target.value)}
                      className="w-full rounded-lg border border-border-strong bg-surface px-2 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    >
                      {CURRENCY_OPTIONS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="new-account-balance"
                      className="mb-1 block text-[11px] font-medium text-ink-muted"
                    >
                      Saldo inicial
                    </label>
                    <AmountInput
                      id="new-account-balance"
                      value={accBalance}
                      onChange={(e) => setAccBalance(e.target.value)}
                      className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="new-account-opening-date"
                    className="mb-1 block text-[11px] font-medium text-ink-muted"
                  >
                    Fecha del saldo inicial
                  </label>
                  <input
                    id="new-account-opening-date"
                    type="date"
                    value={accOpeningDate}
                    onChange={(e) => setAccOpeningDate(e.target.value)}
                    className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={submittingAcc}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                  >
                    {submittingAcc && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {submittingAcc ? 'Creando...' : 'Crear cuenta'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewAccount(false)}
                    className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            {accounts.length === 0 ? (
              <p
                className={`py-6 text-center text-xs text-ink-subtle ${
                  emptyIntro ? 'motion-fade-up' : ''
                }`}
              >
                Todavía no tienes cuentas. Agrega una para empezar.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {sortedAccounts.map((acc) => {
                  const balance = balances.get(acc.id) || 0
                  const movCount = movementCounts.get(acc.id) || 0
                  const canEditOpening = movCount === 0
                  const archived = Boolean(acc.archived_at)
                  return (
                    <div
                      key={acc.id}
                      className={`relative py-3 first:pt-0 last:pb-0 ${
                        accountMenuId === acc.id ? 'z-20' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-1.5 truncate text-sm font-medium text-ink">
                            {acc.name}
                            {archived && (
                              <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                                Archivada
                              </span>
                            )}
                          </p>
                          <p className="text-xs tabular-nums text-ink-subtle">
                            <Money amount={balance} currency={acc.currency} /> · {movCount} mov.
                          </p>
                        </div>

                        <div
                          ref={accountMenuId === acc.id ? accountMenuRef : null}
                          className="relative shrink-0"
                        >
                          <button
                            type="button"
                            disabled={Boolean(deletingAccId)}
                            onClick={() =>
                              setAccountMenuId(
                                accountMenuId === acc.id ? null : acc.id
                              )
                            }
                            aria-haspopup="menu"
                            aria-expanded={accountMenuId === acc.id}
                            aria-label={`Más opciones de ${acc.name}`}
                            title="Más opciones"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-ink-muted transition hover:border-border-strong hover:text-ink disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>

                          {accountMenuId === acc.id && (
                            <div
                              role="menu"
                              aria-label={`Acciones de ${acc.name}`}
                              className="absolute right-0 top-full z-30 mt-1.5 w-48 rounded-xl border border-border bg-surface p-1 shadow-xl"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                disabled={Boolean(deletingAccId)}
                                onClick={() => {
                                  setAccountMenuId(null)
                                  setConfirmDeleteAccId(null)
                                  setAdjustAccId(null)
                                  if (editingAccId === acc.id) {
                                    setEditingAccId(null)
                                  } else {
                                    setEditingAccId(acc.id)
                                    setEditAccForm({
                                      name: acc.name || '',
                                      balance: formatInputNumber(balance),
                                      openingDate: acc.opening_date || todayISO(),
                                    })
                                  }
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
                              >
                                <Pencil className="h-3.5 w-3.5 text-ink-subtle" />
                                Editar
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={Boolean(deletingAccId)}
                                onClick={() => {
                                  setAccountMenuId(null)
                                  startAdjust(acc)
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
                              >
                                <Link2 className="h-3.5 w-3.5 text-ink-subtle" />
                                Ajustar saldo
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={Boolean(deletingAccId)}
                                onClick={() => {
                                  setAccountMenuId(null)
                                  actions.updateAccount({
                                    account_id: acc.id,
                                    archived: !archived,
                                  })
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
                              >
                                {archived ? (
                                  <RotateCcw className="h-3.5 w-3.5 text-ink-subtle" />
                                ) : (
                                  <Wallet className="h-3.5 w-3.5 text-ink-subtle" />
                                )}
                                {archived ? 'Restaurar' : 'Archivar'}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={Boolean(deletingAccId)}
                                onClick={() => {
                                  setAccountMenuId(null)
                                  setEditingAccId(null)
                                  setAdjustAccId(null)
                                  setConfirmDeleteAccId(
                                    confirmDeleteAccId === acc.id ? null : acc.id
                                  )
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-negative transition hover:bg-negative-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Eliminar
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {editingAccId === acc.id && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault()
                            if (!editAccForm.name.trim() || savingAccId) return
                            const payload = {
                              account_id: acc.id,
                              name: editAccForm.name.trim(),
                            }
                            if (canEditOpening) {
                              const parsedBalance = parseAmount(editAccForm.balance)
                              if (!Number.isFinite(parsedBalance)) return
                              payload.opening_balance = parsedBalance
                              payload.opening_date = editAccForm.openingDate || todayISO()
                            }
                            setSavingAccId(acc.id)
                            try {
                              const res = await actions.updateAccount(payload)
                              if (res.ok) setEditingAccId(null)
                            } finally {
                              setSavingAccId(null)
                            }
                          }}
                          className="mt-3 space-y-2 rounded-xl border border-border bg-surface-subtle/60 p-3"
                        >
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor={`edit-account-name-${acc.id}`}
                                className="mb-1 block text-[11px] font-medium text-ink-muted"
                              >
                                Nombre
                              </label>
                              <input
                                id={`edit-account-name-${acc.id}`}
                                type="text"
                                required
                                value={editAccForm.name}
                                onChange={(e) => setEditAccForm({ ...editAccForm, name: e.target.value })}
                                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`edit-account-balance-${acc.id}`}
                                className="mb-1 block text-[11px] font-medium text-ink-muted"
                              >
                                Saldo inicial
                              </label>
                              <AmountInput
                                id={`edit-account-balance-${acc.id}`}
                                disabled={!canEditOpening}
                                value={editAccForm.balance}
                                onChange={(e) => setEditAccForm({ ...editAccForm, balance: e.target.value })}
                                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent disabled:opacity-50"
                              />
                            </div>
                            {canEditOpening && (
                              <div className="sm:col-span-2">
                                <label
                                  htmlFor={`edit-account-date-${acc.id}`}
                                  className="mb-1 block text-[11px] font-medium text-ink-muted"
                                >
                                  Fecha del saldo inicial
                                </label>
                                <input
                                  id={`edit-account-date-${acc.id}`}
                                  type="date"
                                  value={editAccForm.openingDate}
                                  onChange={(e) =>
                                    setEditAccForm({ ...editAccForm, openingDate: e.target.value })
                                  }
                                  className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                                />
                              </div>
                            )}
                          </div>
                          <p className="text-[11px] text-ink-subtle">
                            {canEditOpening
                              ? 'La cuenta aún no tiene movimientos: puedes corregir su saldo inicial.'
                              : 'El saldo se calcula con sus movimientos. Para corregir descuadres usa Ajustar saldo (crea un movimiento con nota).'}
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              disabled={savingAccId === acc.id}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                            >
                              {savingAccId === acc.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              {savingAccId === acc.id ? 'Guardando...' : 'Guardar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingAccId(null)}
                              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
                            >
                              Cancelar
                            </button>
                          </div>
                        </form>
                      )}

                      {adjustAccId === acc.id && (
                        <form
                          onSubmit={(e) => submitAdjust(e, acc)}
                          className="mt-3 space-y-2 rounded-xl border border-border bg-surface-subtle/60 p-3"
                        >
                          <p className="text-xs font-semibold text-ink">
                            Ajustar saldo de {acc.name}
                          </p>
                          <p className="text-[11px] text-ink-subtle">
                            Saldo actual derivado: <Money amount={balance} currency={acc.currency} />.
                            Se creará un movimiento de ajuste visible en el historial.
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label
                                htmlFor={`adjust-type-${acc.id}`}
                                className="mb-1 block text-[11px] font-medium text-ink-muted"
                              >
                                Tipo de ajuste
                              </label>
                              <select
                                id={`adjust-type-${acc.id}`}
                                value={adjustForm.type}
                                onChange={(e) =>
                                  setAdjustForm({ ...adjustForm, type: e.target.value })
                                }
                                className="w-full rounded-lg border border-border-strong bg-surface px-2 py-1.5 text-xs text-ink outline-none focus:border-accent"
                              >
                                <option value="adjustment_in">Aumentar saldo</option>
                                <option value="adjustment_out">Disminuir saldo</option>
                              </select>
                            </div>
                            <div>
                              <label
                                htmlFor={`adjust-amount-${acc.id}`}
                                className="mb-1 block text-[11px] font-medium text-ink-muted"
                              >
                                Monto
                              </label>
                              <AmountInput
                                id={`adjust-amount-${acc.id}`}
                                required
                                value={adjustForm.amount}
                                onChange={(e) =>
                                  setAdjustForm({ ...adjustForm, amount: e.target.value })
                                }
                                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                              />
                            </div>
                          </div>
                          <div>
                            <label
                              htmlFor={`adjust-note-${acc.id}`}
                              className="mb-1 block text-[11px] font-medium text-ink-muted"
                            >
                              Nota (obligatoria)
                            </label>
                            <input
                              id={`adjust-note-${acc.id}`}
                              type="text"
                              required
                              value={adjustForm.note}
                              onChange={(e) =>
                                setAdjustForm({ ...adjustForm, note: e.target.value })
                              }
                              className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                            />
                          </div>
                          {adjustError && (
                            <p className="rounded-lg bg-negative-soft px-2.5 py-1.5 text-[11px] font-medium text-negative">
                              {adjustError}
                            </p>
                          )}
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              disabled={adjustBusy}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                            >
                              {adjustBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              {adjustBusy ? 'Guardando...' : 'Registrar ajuste'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setAdjustAccId(null)}
                              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
                            >
                              Cancelar
                            </button>
                          </div>
                        </form>
                      )}

                      {confirmDeleteAccId === acc.id && (
                        <div className="mt-3 rounded-xl border border-negative/30 bg-negative-soft p-3">
                          {movCount > 0 ? (
                            <>
                              <p className="text-xs font-semibold text-negative">
                                No se puede eliminar {acc.name}
                              </p>
                              <p className="mt-0.5 text-[11px] text-ink-muted">
                                Tiene {movCount} movimiento{movCount === 1 ? '' : 's'} asociado
                                {movCount === 1 ? '' : 's'}. Puedes archivarla si su saldo es cero.
                              </p>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAccId(null)}
                                className="mt-2 rounded-lg border border-border bg-surface px-3 py-1 text-xs font-medium text-ink-muted hover:text-ink"
                              >
                                Entendido
                              </button>
                            </>
                          ) : (
                            <>
                              <p className="text-xs font-medium text-ink">
                                ¿Seguro que deseas eliminar <strong>{acc.name}</strong>?
                              </p>
                              <div className="mt-2.5 flex gap-2">
                                <button
                                  type="button"
                                  disabled={deletingAccId === acc.id}
                                  onClick={async () => {
                                    setDeletingAccId(acc.id)
                                    try {
                                      const res = await actions.deleteAccount(acc.id)
                                      if (res.ok) setConfirmDeleteAccId(null)
                                    } finally {
                                      setDeletingAccId(null)
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-negative px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                                >
                                  {deletingAccId === acc.id && (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  )}
                                  {deletingAccId === acc.id ? 'Eliminando...' : 'Sí, eliminar'}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingAccId === acc.id}
                                  onClick={() => setConfirmDeleteAccId(null)}
                                  className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </ModalShell>
      )}
    </div>
  )
}
