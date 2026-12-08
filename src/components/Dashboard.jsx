import { useEffect, useState } from 'react'
import {
  Wallet,
  PiggyBank,
  CreditCard,
  Bell,
  Plus,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  ArrowRight,
  ArrowLeftRight,
  Loader2,
  Pencil,
  Trash2,
  SlidersHorizontal,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import {
  formatUSDT,
  formatVES,
  formatCurrency,
  toUSDT,
  toVES,
  convertCurrency,
  daysUntil,
  todayISO,
} from '../lib/formatters'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'

export default function Dashboard({
  data,
  rate,
  bcvRate,
  displayCurrency = 'USDT',
  loadingData = false,
  onAddAccount,
  onUpdateAccount,
  onDeleteAccount,
  onNavigate,
}) {
  const [showNewAccount, setShowNewAccount] = useState(false)
  const [accName, setAccName] = useState('')
  const [accCurrency, setAccCurrency] = useState('USDT')
  const [accBalance, setAccBalance] = useState('')
  const [submittingAcc, setSubmittingAcc] = useState(false)

  const [showManageAccounts, setShowManageAccounts] = useState(false)
  const [showReminders, setShowReminders] = useState(false)
  const [editingAccId, setEditingAccId] = useState(null)
  const [editAccForm, setEditAccForm] = useState({ name: '', balance: '' })
  const [savingAccId, setSavingAccId] = useState(null)
  const [confirmDeleteAccId, setConfirmDeleteAccId] = useState(null)
  const [deletingAccId, setDeletingAccId] = useState(null)

  const [period, setPeriod] = useState('month') // 'day' | 'week' | 'month'

  useLockBodyScroll(showManageAccounts)

  useEffect(() => {
    if (!showManageAccounts) return
    const onKey = (e) => {
      if (e.key === 'Escape' && !deletingAccId && !savingAccId) {
        setShowManageAccounts(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showManageAccounts, deletingAccId, savingAccId])

  const showSkeleton =
    loadingData &&
    data.accounts.length === 0 &&
    data.transactions.length === 0 &&
    data.debts.length === 0

  const formatPrimary = (usdtVal) => {
    const converted = convertCurrency(usdtVal, 'USDT', displayCurrency, rate, bcvRate)
    return formatCurrency(converted, displayCurrency)
  }

  const formatSecondary = (usdtVal) => {
    const vesStr = formatVES(toVES(usdtVal, 'USDT', rate))
    if (displayCurrency === 'USDT') return `≈ ${vesStr}`
    if (displayCurrency === 'VES') return `≈ ${formatUSDT(usdtVal)}`
    return `≈ ${vesStr} · ${formatUSDT(usdtVal)}`
  }

  const totalAccountsUSDT = data.accounts.reduce(
    (sum, acc) => sum + toUSDT(acc.balance, acc.currency, rate, bcvRate),
    0
  )

  const totalSavingsUSDT = data.savings_goals.reduce(
    (sum, g) => sum + toUSDT(g.current_amount, g.currency, rate, bcvRate),
    0
  )

  const availableFreeUSDT = totalAccountsUSDT - totalSavingsUSDT

  const pendingDebts = data.debts.filter(
    (d) => d.status !== 'paid' && (d.direction || 'payable') === 'payable'
  )
  const totalDebtsUSDT = pendingDebts.reduce((sum, d) => {
    const remaining = Math.max(0, Number(d.total_amount) - Number(d.paid_amount))
    return sum + toUSDT(remaining, d.currency, rate, bcvRate)
  }, 0)

  const pendingReceivables = data.debts.filter(
    (d) => d.status !== 'paid' && d.direction === 'receivable'
  )
  const totalReceivablesUSDT = pendingReceivables.reduce((sum, d) => {
    const remaining = Math.max(0, Number(d.total_amount) - Number(d.paid_amount))
    return sum + toUSDT(remaining, d.currency, rate, bcvRate)
  }, 0)

  const upcomingDebts = data.debts
    .filter((d) => d.status !== 'paid' && d.due_date)
    .map((d) => ({ ...d, daysLeft: daysUntil(d.due_date) }))
    .filter((d) => d.daysLeft !== null && d.daysLeft <= 7)
    .sort((a, b) => a.daysLeft - b.daysLeft)

  const today = todayISO()
  const nowDate = new Date(today + 'T00:00:00')
  const filteredTx = data.transactions.filter((tx) => {
    if (tx.type === 'exchange') return false
    const txDate = new Date(tx.date + 'T00:00:00')
    const diffDays = Math.round((nowDate - txDate) / (1000 * 60 * 60 * 24))
    if (period === 'day') return tx.date === today
    if (period === 'week') return diffDays >= 0 && diffDays < 7
    return tx.date.slice(0, 7) === today.slice(0, 7)
  })

  const periodIncomeUSDT = filteredTx
    .filter((t) => t.type === 'income')
    .reduce((s, t) => s + Number(t.amount_usdt || 0), 0)

  const periodExpenseUSDT = filteredTx
    .filter((t) => t.type === 'expense')
    .reduce((s, t) => s + Number(t.amount_usdt || 0), 0)

  const periodNetUSDT = periodIncomeUSDT - periodExpenseUSDT
  const flowTotal = periodIncomeUSDT + periodExpenseUSDT
  const incomePct = flowTotal > 0 ? (periodIncomeUSDT / flowTotal) * 100 : 50

  const handleCreateAccount = async (e) => {
    e.preventDefault()
    if (!accName.trim() || submittingAcc) return
    setSubmittingAcc(true)
    try {
      await onAddAccount({
        name: accName.trim(),
        currency: accCurrency,
        balance: parseFloat(accBalance) || 0,
      })
      setAccName('')
      setAccBalance('')
      setShowNewAccount(false)
    } finally {
      setSubmittingAcc(false)
    }
  }

  if (showSkeleton) {
    return (
      <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Cargando resumen financiero">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="rounded-2xl border border-border bg-surface p-6 lg:col-span-7">
            <div className="h-4 w-28 rounded bg-surface-subtle" />
            <div className="mt-4 h-10 w-48 rounded-lg bg-surface-subtle" />
            <div className="mt-2 h-4 w-32 rounded bg-surface-subtle" />
            <div className="mt-6 flex gap-2 border-t border-border pt-4">
              <div className="h-8 w-36 rounded-xl bg-surface-subtle" />
              <div className="h-8 w-28 rounded-xl bg-surface-subtle" />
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
      {/* Recordatorios sutiles y desplegables en la parte superior */}
      {upcomingDebts.length > 0 && (
        <section className="rounded-xl border border-border bg-surface">
          <button
            type="button"
            onClick={() => setShowReminders((prev) => !prev)}
            aria-expanded={showReminders}
            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-surface-subtle/50 rounded-xl"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-warning-soft text-warning">
                <Bell className="h-3.5 w-3.5" />
              </span>
              <p className="truncate text-xs font-medium text-ink">
                <span>
                  {upcomingDebts.length}{' '}
                  {upcomingDebts.length === 1 ? 'recordatorio próximo' : 'recordatorios próximos'}
                </span>
                <span className="text-ink-subtle">
                  {' '}
                  · {upcomingDebts[0].creditor} (
                  {upcomingDebts[0].daysLeft < 0
                    ? `venció hace ${Math.abs(upcomingDebts[0].daysLeft)}d`
                    : upcomingDebts[0].daysLeft === 0
                    ? 'hoy'
                    : `en ${upcomingDebts[0].daysLeft}d`}
                  )
                </span>
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted">
              {showReminders ? 'Ocultar' : 'Ver'}
              {showReminders ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </span>
          </button>

          {showReminders && (
            <div className="border-t border-border px-4 py-2">
              <div className="divide-y divide-border">
                {upcomingDebts.map((d) => {
                  const remaining = Math.max(0, Number(d.total_amount) - Number(d.paid_amount))
                  const isOverdue = d.daysLeft < 0
                  const isToday = d.daysLeft === 0
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onNavigate('debts')}
                      className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition hover:opacity-80"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <AlertTriangle
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isOverdue ? 'text-negative' : 'text-warning'
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-ink">
                            {d.direction === 'receivable' && (
                              <span className="mr-1.5 rounded bg-positive-soft px-1.5 py-0.5 text-[10px] font-semibold text-positive">
                                Cobro
                              </span>
                            )}
                            {d.creditor} — {d.description}
                          </p>
                          <p className="text-[11px] text-ink-subtle">
                            {isOverdue
                              ? `Venció hace ${Math.abs(d.daysLeft)} día(s)`
                              : isToday
                              ? 'Vence hoy'
                              : `Vence en ${d.daysLeft} día(s) (${d.due_date})`}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-semibold tabular-nums ${
                          d.direction === 'receivable' ? 'text-positive' : 'text-negative'
                        }`}
                      >
                        {formatCurrency(remaining, d.currency)}
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className="border-t border-border pt-2 pb-1 text-right">
                <button
                  type="button"
                  onClick={() => onNavigate('debts')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  Ir a Deudas
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Bloque superior asimétrico: Disponible Libre + Métricas secundarias */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Balance Protagonista */}
        <section className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-6 lg:col-span-7">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink-muted">Disponible libre</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent">
                <Wallet className="h-3 w-3" />
                Liquidez neta
              </span>
            </div>

            <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums text-ink sm:text-4xl">
              {formatPrimary(availableFreeUSDT)}
            </p>
            <p className="mt-1 font-mono text-sm tabular-nums text-ink-muted">
              {formatSecondary(availableFreeUSDT)}
            </p>
            {availableFreeUSDT < -0.005 && (
              <p className="mt-2 text-xs text-warning">
                Has usado {formatPrimary(Math.abs(availableFreeUSDT))} de tus apartados de ahorro.
              </p>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={() => onNavigate('movements')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Registrar movimiento
            </button>
            <button
              type="button"
              onClick={() => onNavigate('debts')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-subtle px-3.5 py-2 text-xs font-medium text-ink transition hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Revisar deudas
              <ArrowRight className="h-3.5 w-3.5 text-ink-subtle" />
            </button>
          </div>
        </section>

        {/* Métricas secundarias agrupadas */}
        <div className="flex flex-col justify-between divide-y divide-border rounded-2xl border border-border bg-surface lg:col-span-5">
          <div className="flex items-center justify-between px-5 py-4">
            <div>
              <p className="text-xs font-medium text-ink-muted">Saldo total en cuentas</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-ink">
                {formatPrimary(totalAccountsUSDT)}
              </p>
              <p className="font-mono text-[11px] tabular-nums text-ink-subtle">
                {formatSecondary(totalAccountsUSDT)}
              </p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-subtle text-ink-muted">
              <Wallet className="h-4 w-4" />
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('savings')}
            className="flex w-full items-center justify-between px-5 py-4 text-left transition hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            <div>
              <p className="text-xs font-medium text-ink-muted">En ahorros y metas</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-ink">
                {formatPrimary(totalSavingsUSDT)}
              </p>
              <p className="text-[11px] text-ink-subtle">
                {data.savings_goals.length} apartados activos
              </p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-warning-soft text-warning">
              <PiggyBank className="h-4 w-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('debts')}
            className="flex w-full items-center justify-between rounded-b-2xl px-5 py-4 text-left transition hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            <div>
              <p className="text-xs font-medium text-ink-muted">Deudas pendientes</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-ink">
                {formatPrimary(totalDebtsUSDT)}
              </p>
              <p className="text-[11px] text-ink-subtle">
                {pendingDebts.length} por pagar
                {pendingReceivables.length > 0 && (
                  <span className="font-medium text-positive">
                    {' '}· Por cobrar: {formatPrimary(totalReceivablesUSDT)}
                  </span>
                )}
              </p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-negative-soft text-negative">
              <CreditCard className="h-4 w-4" />
            </div>
          </button>
        </div>
      </div>

      {/* Mis Cuentas / Billeteras (arriba, lista limpia sin botones de borrado) */}
      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">Cuentas y billeteras</h2>
          <button
            type="button"
            onClick={() => {
              setEditingAccId(null)
              setConfirmDeleteAccId(null)
              setShowNewAccount(false)
              setShowManageAccounts(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-subtle px-3 py-1.5 text-xs font-medium text-ink transition hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Gestionar
          </button>
        </div>

        {data.accounts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-ink-subtle">
            Agrega tu primera cuenta o billetera para comenzar.
          </div>
        ) : (
          <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:gap-x-6 sm:divide-y-0">
            {data.accounts.map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between gap-2 py-3 sm:border-b sm:border-border"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{acc.name}</p>
                  <p className="text-xs text-ink-subtle">{acc.currency}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold tabular-nums text-ink">
                    {formatCurrency(acc.balance, acc.currency)}
                  </p>
                  {acc.currency === 'VES' && (
                    <p className="font-mono text-[11px] tabular-nums text-ink-subtle">
                      ≈ {formatUSDT(toUSDT(acc.balance, 'VES', rate))}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Flujo del período */}
      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Flujo del período</h2>
            <p className="text-xs text-ink-subtle">
              Balance neto:{' '}
              <span
                className={`font-semibold tabular-nums ${
                  periodNetUSDT >= 0 ? 'text-positive' : 'text-negative'
                }`}
              >
                {periodNetUSDT >= 0 ? '+' : ''}
                {formatPrimary(periodNetUSDT)}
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

        <div className="grid grid-cols-2 gap-4">
          <div className="rounded-xl bg-surface-subtle/70 p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-positive">
              <TrendingUp className="h-3.5 w-3.5" />
              <span>Ingresos</span>
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums text-ink">
              {formatPrimary(periodIncomeUSDT)}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-ink-subtle">
              {formatSecondary(periodIncomeUSDT)}
            </p>
          </div>

          <div className="rounded-xl bg-surface-subtle/70 p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-negative">
              <TrendingDown className="h-3.5 w-3.5" />
              <span>Gastos</span>
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums text-ink">
              {formatPrimary(periodExpenseUSDT)}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-ink-subtle">
              {formatSecondary(periodExpenseUSDT)}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
            {flowTotal > 0 ? (
              <>
                <div
                  className="h-full bg-positive transition-all"
                  style={{ width: `${incomePct}%` }}
                />
                <div
                  className="h-full bg-negative transition-all"
                  style={{ width: `${100 - incomePct}%` }}
                />
              </>
            ) : (
              <div className="h-full w-full bg-border" />
            )}
          </div>
        </div>
      </section>

      {/* Modal Administrar Cuentas (Editar / Eliminar con confirmación) */}
      {showManageAccounts && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-accounts-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingAccId && !savingAccId) {
              setShowManageAccounts(false)
            }
          }}
        >
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl">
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
                    setShowNewAccount(!showNewAccount)
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nueva cuenta
                </button>
                <button
                  type="button"
                  disabled={Boolean(deletingAccId || savingAccId || submittingAcc)}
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
                <input
                  type="text"
                  required
                  placeholder="Ej. Banco de Venezuela, Mercantil"
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={accCurrency}
                    onChange={(e) => setAccCurrency(e.target.value)}
                    className="rounded-lg border border-border-strong bg-surface px-2 py-1.5 text-xs text-ink outline-none focus:border-accent"
                  >
                    <option value="USDT">USDT</option>
                    <option value="VES">Bs. (VES)</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Saldo inicial"
                    value={accBalance}
                    onChange={(e) => setAccBalance(e.target.value)}
                    className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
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

            {data.accounts.length === 0 ? (
              <p className="py-6 text-center text-xs text-ink-subtle">
                No hay cuentas registradas.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {data.accounts.map((acc) => (
                  <div key={acc.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{acc.name}</p>
                        <p className="text-xs tabular-nums text-ink-subtle">
                          {formatCurrency(acc.balance, acc.currency)} · {acc.currency}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={Boolean(deletingAccId)}
                          onClick={() => {
                            setConfirmDeleteAccId(null)
                            if (editingAccId === acc.id) {
                              setEditingAccId(null)
                            } else {
                              setEditingAccId(acc.id)
                              setEditAccForm({
                                name: acc.name || '',
                                balance: String(acc.balance ?? 0),
                              })
                            }
                          }}
                          aria-label={`Editar ${acc.name}`}
                          className="rounded-lg border border-border bg-surface-subtle p-1.5 text-ink-muted transition hover:text-ink disabled:opacity-40"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(deletingAccId)}
                          onClick={() => {
                            setEditingAccId(null)
                            setConfirmDeleteAccId(
                              confirmDeleteAccId === acc.id ? null : acc.id
                            )
                          }}
                          aria-label={`Eliminar ${acc.name}`}
                          className="rounded-lg border border-border bg-surface-subtle p-1.5 text-ink-muted transition hover:border-negative/40 hover:bg-negative-soft hover:text-negative disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {editingAccId === acc.id && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()
                          if (!editAccForm.name.trim() || savingAccId) return
                          setSavingAccId(acc.id)
                          try {
                            await onUpdateAccount(acc.id, {
                              name: editAccForm.name.trim(),
                              balance: parseFloat(editAccForm.balance) || 0,
                            })
                            setEditingAccId(null)
                          } finally {
                            setSavingAccId(null)
                          }
                        }}
                        className="mt-3 space-y-2 rounded-xl border border-border bg-surface-subtle/60 p-3"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            required
                            placeholder="Nombre de la cuenta"
                            value={editAccForm.name}
                            onChange={(e) =>
                              setEditAccForm({ ...editAccForm, name: e.target.value })
                            }
                            className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Saldo actual"
                            value={editAccForm.balance}
                            onChange={(e) =>
                              setEditAccForm({ ...editAccForm, balance: e.target.value })
                            }
                            className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            disabled={savingAccId === acc.id}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                          >
                            {savingAccId === acc.id && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            )}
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

                    {confirmDeleteAccId === acc.id && (
                      <div className="mt-3 rounded-xl border border-negative/30 bg-negative-soft p-3">
                        <p className="text-xs font-medium text-ink">
                          ¿Seguro que deseas eliminar <strong>{acc.name}</strong>?
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">
                          Tus movimientos pasados se conservarán, pero quedarán sin cuenta asignada.
                        </p>
                        <div className="mt-2.5 flex gap-2">
                          <button
                            type="button"
                            disabled={deletingAccId === acc.id}
                            onClick={async () => {
                              setDeletingAccId(acc.id)
                              try {
                                await onDeleteAccount(acc.id)
                                setConfirmDeleteAccId(null)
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
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
