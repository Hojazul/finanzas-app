import { useEffect, useState } from 'react'
import {
  Wallet,
  PiggyBank,
  CreditCard,
  Bell,
  Plus,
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
  Link2,
  HandCoins,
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
  onReassignOrphans,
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
  const [orphanTargetId, setOrphanTargetId] = useState('')
  const [reassigning, setReassigning] = useState(false)

  const [period, setPeriod] = useState('month') // 'day' | 'week' | 'month'

  useLockBodyScroll(showManageAccounts)

  useEffect(() => {
    if (data.accounts.length > 0 && !orphanTargetId) {
      const vesAcc = data.accounts.find((a) => a.currency === 'VES') || data.accounts[0]
      setOrphanTargetId(vesAcc.id)
    }
  }, [data.accounts, orphanTargetId])

  useEffect(() => {
    if (!showManageAccounts) return
    const onKey = (e) => {
      if (e.key === 'Escape' && !deletingAccId && !savingAccId && !reassigning) {
        setShowManageAccounts(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showManageAccounts, deletingAccId, savingAccId, reassigning])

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

  // Conteo de movimientos asociados por cuenta y huérfanos
  const getAccountMovementCount = (accId) => {
    const txCount = data.transactions.filter(
      (t) => t.account_id === accId || t.target_account_id === accId
    ).length
    const dpCount = data.debt_payments.filter((p) => p.account_id === accId).length
    return txCount + dpCount
  }

  const orphanCount =
    data.transactions.filter((t) => !t.account_id).length +
    data.debt_payments.filter((p) => !p.account_id).length

  // Estadísticas del período: Gastos por categoría + resumen neto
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

  const expenseTxs = filteredTx.filter((t) => t.type === 'expense')
  const periodExpenseUSDT = expenseTxs.reduce((s, t) => s + Number(t.amount_usdt || 0), 0)
  const periodNetUSDT = periodIncomeUSDT - periodExpenseUSDT

  const categoryTotals = Object.values(
    expenseTxs.reduce((acc, tx) => {
      const cat = data.categories.find((c) => c.id === tx.category_id)
      const key = cat?.id || 'sin-categoria'
      if (!acc[key]) {
        acc[key] = {
          id: key,
          name: cat?.name || 'Sin categoría',
          color: cat?.color || '#667085',
          amountUSDT: 0,
        }
      }
      acc[key].amountUSDT += Number(tx.amount_usdt || 0)
      return acc
    }, {})
  ).sort((a, b) => b.amountUSDT - a.amountUSDT)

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
      {/* Recordatorios sutiles y desplegables en la parte superior */}
      {upcomingDebts.length > 0 && (
        <section className="rounded-xl border border-border bg-surface">
          <button
            type="button"
            onClick={() => setShowReminders((prev) => !prev)}
            aria-expanded={showReminders}
            className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left transition hover:bg-surface-subtle/50"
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

      {/* Bloque superior: Saldo Total + Cuentas y billeteras (izq) | Compromisos (der) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Saldo total y Cuentas unificados */}
        <section className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 sm:p-6 lg:col-span-7">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-muted">Saldo total en cuentas</span>
              <button
                type="button"
                onClick={() => {
                  setEditingAccId(null)
                  setConfirmDeleteAccId(null)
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

            {/* Lista limpia de Cuentas y billeteras */}
            <div className="mt-5 border-t border-border pt-3">
              {data.accounts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border py-5 text-center text-xs text-ink-subtle">
                  Agrega tu primera cuenta desde <strong>Gestionar</strong>.
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {data.accounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-1"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{acc.name}</p>
                        <p className="text-[11px] text-ink-subtle">{acc.currency}</p>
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
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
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

        {/* Compromisos: Ahorros, Deudas por pagar, Por cobrar */}
        <div className="flex flex-col justify-between divide-y divide-border rounded-2xl border border-border bg-surface lg:col-span-5">
          <button
            type="button"
            onClick={() => onNavigate('savings')}
            className="flex w-full items-center justify-between rounded-t-2xl px-5 py-4 text-left transition hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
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
            className="flex w-full items-center justify-between px-5 py-4 text-left transition hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            <div>
              <p className="text-xs font-medium text-ink-muted">Deudas por pagar</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-ink">
                {formatPrimary(totalDebtsUSDT)}
              </p>
              <p className="text-[11px] text-ink-subtle">
                {pendingDebts.length} deuda{pendingDebts.length === 1 ? '' : 's'} pendiente
                {pendingDebts.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-negative-soft text-negative">
              <CreditCard className="h-4 w-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('debts')}
            className="flex w-full items-center justify-between rounded-b-2xl px-5 py-4 text-left transition hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            <div>
              <p className="text-xs font-medium text-ink-muted">Préstamos por cobrar</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-ink">
                {formatPrimary(totalReceivablesUSDT)}
              </p>
              <p className="text-[11px] text-ink-subtle">
                {pendingReceivables.length} cobro{pendingReceivables.length === 1 ? '' : 's'} activo
                {pendingReceivables.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-positive-soft text-positive">
              <HandCoins className="h-4 w-4" />
            </div>
          </button>
        </div>
      </div>

      {/* Gastos por categoría + resumen compacto del período */}
      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">¿En qué estás gastando?</h2>
            <p className="mt-0.5 text-xs tabular-nums text-ink-subtle">
              Ingresos:{' '}
              <span className="font-medium text-positive">{formatPrimary(periodIncomeUSDT)}</span>
              {' · '}
              Gastos:{' '}
              <span className="font-medium text-negative">{formatPrimary(periodExpenseUSDT)}</span>
              {' · '}
              Neto:{' '}
              <span
                className={`font-semibold ${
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

        {categoryTotals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-ink-subtle">
            No hay gastos registrados en este período.
          </div>
        ) : (
          <div className="space-y-3">
            {categoryTotals.slice(0, 6).map((cat) => {
              const pct =
                periodExpenseUSDT > 0 ? Math.round((cat.amountUSDT / periodExpenseUSDT) * 100) : 0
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
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Modal Administrar Cuentas */}
      {showManageAccounts && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-accounts-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingAccId && !savingAccId && !reassigning) {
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
                  disabled={Boolean(deletingAccId || savingAccId || submittingAcc || reassigning)}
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

            {/* Rescate de movimientos sin cuenta */}
            {orphanCount > 0 && data.accounts.length > 0 && (
              <div className="mb-4 space-y-2 rounded-xl border border-warning/40 bg-warning-soft p-3">
                <div className="flex items-start gap-2">
                  <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                  <div>
                    <p className="text-xs font-semibold text-ink">
                      {orphanCount} movimiento{orphanCount === 1 ? '' : 's'} sin cuenta asignada
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      Puedes vincularlos a una de tus billeteras actuales para ordenar tu historial.
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <select
                    value={orphanTargetId}
                    onChange={(e) => setOrphanTargetId(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                  >
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={reassigning || !orphanTargetId}
                    onClick={async () => {
                      setReassigning(true)
                      try {
                        await onReassignOrphans(orphanTargetId)
                      } finally {
                        setReassigning(false)
                      }
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                  >
                    {reassigning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {reassigning ? 'Vinculando...' : 'Vincular'}
                  </button>
                </div>
              </div>
            )}

            {data.accounts.length === 0 ? (
              <p className="py-6 text-center text-xs text-ink-subtle">
                No hay cuentas registradas.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {data.accounts.map((acc) => {
                  const movCount = getAccountMovementCount(acc.id)
                  return (
                    <div key={acc.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-ink">{acc.name}</p>
                          <p className="text-xs tabular-nums text-ink-subtle">
                            {formatCurrency(acc.balance, acc.currency)} · {movCount} mov.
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
                              const patch =
                                movCount === 0
                                  ? {
                                      name: editAccForm.name.trim(),
                                      balance: parseFloat(editAccForm.balance) || 0,
                                    }
                                  : { name: editAccForm.name.trim() }
                              await onUpdateAccount(acc.id, patch)
                              setEditingAccId(null)
                            } finally {
                              setSavingAccId(null)
                            }
                          }}
                          className="mt-3 space-y-2 rounded-xl border border-border bg-surface-subtle/60 p-3"
                        >
                          <div
                            className={`grid grid-cols-1 gap-2 ${
                              movCount === 0 ? 'sm:grid-cols-2' : ''
                            }`}
                          >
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
                            {movCount === 0 && (
                              <input
                                type="number"
                                step="0.01"
                                placeholder="Saldo inicial"
                                value={editAccForm.balance}
                                onChange={(e) =>
                                  setEditAccForm({ ...editAccForm, balance: e.target.value })
                                }
                                className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                              />
                            )}
                          </div>
                          {movCount > 0 && (
                            <p className="text-[11px] text-ink-subtle">
                              Para cambiar el saldo de una cuenta con historial, registra un ajuste en{' '}
                              <strong>Movimientos</strong>.
                            </p>
                          )}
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
                          {movCount > 0 ? (
                            <>
                              <p className="text-xs font-semibold text-negative">
                                No se puede eliminar {acc.name}
                              </p>
                              <p className="mt-0.5 text-[11px] text-ink-muted">
                                Tiene {movCount} movimiento{movCount === 1 ? '' : 's'} asociado
                                {movCount === 1 ? '' : 's'}. Para no desordenar tu historial, edita
                                su nombre o saldo en su lugar.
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
        </div>
      )}
    </div>
  )
}
