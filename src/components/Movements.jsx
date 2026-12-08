import { useEffect, useState } from 'react'
import {
  Plus,
  Minus,
  ArrowLeftRight,
  Download,
  Trash2,
  Tag,
  X,
  Loader2,
} from 'lucide-react'
import {
  formatCurrency,
  formatUSDT,
  formatVES,
  toUSDT,
  toVES,
  convertCurrency,
  todayISO,
  exportToCSV,
} from '../lib/formatters'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'

const FREQ_LABELS = {
  once: 'Único',
  daily: 'Diario',
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
}

function formatRate2(val) {
  const n = Number(val)
  return Number.isFinite(n) && n > 0 ? n.toFixed(2) : '50.00'
}

function formatAccountOption(acc) {
  const upperName = acc.name.toUpperCase()
  if (
    upperName.includes(`(${acc.currency})`) ||
    (acc.currency === 'VES' && upperName.includes('(BS.)'))
  ) {
    return acc.name
  }
  return `${acc.name} (${acc.currency})`
}

export default function Movements({
  data,
  rate,
  bcvRate,
  loadingData = false,
  onAddTransaction,
  onDeleteTransaction,
  onAddCategory,
}) {
  const [showForm, setShowForm] = useState(false)
  useLockBodyScroll(showForm)
  const [submitting, setSubmitting] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [creatingCat, setCreatingCat] = useState(false)
  const [mode, setMode] = useState('expense') // 'income' | 'expense' | 'exchange'
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('VES')
  const [accountId, setAccountId] = useState(data.accounts[0]?.id || '')
  const [targetAccountId, setTargetAccountId] = useState(data.accounts[1]?.id || '')
  const [exchangeRate, setExchangeRate] = useState(() => formatRate2(rate))
  const [exchangeFee, setExchangeFee] = useState('0.06')
  const [expenseFee, setExpenseFee] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [frequency, setFrequency] = useState('once')
  const [date, setDate] = useState(todayISO())
  const [note, setNote] = useState('')

  const [filterPeriod, setFilterPeriod] = useState('month')
  const [filterType, setFilterType] = useState('all')

  const [showNewCat, setShowNewCat] = useState(false)
  const [newCatName, setNewCatName] = useState('')

  const findUsdtAcc = (accounts) =>
    accounts.find((a) => a.currency === 'USDT' && a.name.toLowerCase().includes('binance')) ||
    accounts.find((a) => a.currency === 'USDT') ||
    accounts[0]

  const findVesAcc = (accounts, excludeId) =>
    accounts.find((a) => a.id !== excludeId && a.currency === 'VES') ||
    accounts.find((a) => a.id !== excludeId)

  const getDefaultFee = (originAcc, destAcc) => {
    if (!originAcc || !destAcc) return '0.06'
    if (originAcc.currency === 'USDT' && destAcc.currency === 'VES') return '0.06'
    if (originAcc.currency === 'VES' && destAcc.currency === 'VES') return '14'
    return '0'
  }

  const availableAccounts =
    mode === 'exchange'
      ? data.accounts
      : data.accounts.filter((a) => {
          if (currency === 'USDT') return a.currency === 'USDT'
          if (currency === 'VES') return a.currency === 'VES'
          return a.currency === 'VES' || a.currency === 'USD_BCV'
        })

  const accountsForSelect = availableAccounts.length > 0 ? availableAccounts : data.accounts

  useEffect(() => {
    if (data.accounts.length === 0) return
    if (mode !== 'exchange') {
      if (!accountsForSelect.some((a) => a.id === accountId)) {
        setAccountId(accountsForSelect[0].id)
      }
    } else {
      if (!accountId || !data.accounts.some((a) => a.id === accountId)) {
        const defOrigin = findUsdtAcc(data.accounts)
        if (defOrigin) setAccountId(defOrigin.id)
      }
      if (!targetAccountId || !data.accounts.some((a) => a.id === targetAccountId)) {
        const defOrigin = findUsdtAcc(data.accounts)
        const defDest = findVesAcc(data.accounts, defOrigin?.id)
        if (defDest) setTargetAccountId(defDest.id)
      }
    }
  }, [data.accounts, accountId, targetAccountId, mode, currency])

  useEffect(() => {
    if (!showForm) return
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) setShowForm(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showForm, submitting])

  const filteredCategories = data.categories.filter((c) => c.type === mode)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (submitting) return
    const numAmount = parseFloat(amount)
    if (!numAmount || numAmount <= 0) return

    setSubmitting(true)
    try {
      const usedRate = mode === 'exchange' ? parseFloat(exchangeRate) || rate : rate

      if (mode === 'exchange') {
        const originAcc = data.accounts.find((a) => a.id === accountId)
        const destAcc = data.accounts.find((a) => a.id === targetAccountId)
        if (!originAcc || !destAcc || originAcc.id === destAcc.id) return

        const fee = Math.max(0, parseFloat(exchangeFee) || 0)
        const netOriginAmount = Math.max(0, numAmount - fee)
        let targetAmount = netOriginAmount
        if (originAcc.currency === 'USDT' && destAcc.currency === 'VES') {
          targetAmount = netOriginAmount * usedRate
        } else if (originAcc.currency === 'VES' && destAcc.currency === 'USDT') {
          targetAmount = netOriginAmount / usedRate
        }

        const defaultNote =
          fee > 0
            ? `Cambio ${originAcc.name} → ${destAcc.name} (comisión ${fee})`
            : `Cambio ${originAcc.name} → ${destAcc.name}`

        await onAddTransaction({
          type: 'exchange',
          amount: numAmount,
          currency: originAcc.currency,
          rate_used: usedRate,
          amount_usdt: toUSDT(numAmount, originAcc.currency, usedRate),
          account_id: originAcc.id,
          target_account_id: destAcc.id,
          target_amount: targetAmount,
          category_id: null,
          frequency: 'once',
          date,
          note: note.trim() || defaultNote,
        })
      } else {
        const selectedAcc = data.accounts.find((a) => a.id === accountId) || data.accounts[0]
        const txCurrency = currency
        const feeVES = mode === 'expense' ? Math.max(0, parseFloat(expenseFee) || 0) : 0
        const feeInTx =
          feeVES > 0 ? convertCurrency(feeVES, 'VES', txCurrency, rate, bcvRate) : 0
        const totalAmount = numAmount + feeInTx
        const baseNote = note.trim()
        const finalNote =
          feeVES > 0
            ? baseNote
              ? `${baseNote} (comisión Bs. ${feeVES.toFixed(2)})`
              : `Comisión Pago Móvil Bs. ${feeVES.toFixed(2)}`
            : baseNote

        await onAddTransaction({
          type: mode,
          amount: totalAmount,
          currency: txCurrency,
          rate_used: txCurrency === 'USD_BCV' ? bcvRate : usedRate,
          amount_usdt: toUSDT(totalAmount, txCurrency, rate, bcvRate),
          account_id: selectedAcc?.id || null,
          target_account_id: null,
          target_amount: null,
          category_id: categoryId || filteredCategories[0]?.id || null,
          frequency,
          date,
          note: finalNote,
        })
      }

      setAmount('')
      setNote('')
      setExpenseFee('')
      setShowForm(false)
    } finally {
      setSubmitting(false)
    }
  }

  const handleCreateCategory = async (e) => {
    e.preventDefault()
    if (!newCatName.trim() || mode === 'exchange' || creatingCat) return
    setCreatingCat(true)
    try {
      const created = await onAddCategory({
        name: newCatName.trim(),
        type: mode,
        color: mode === 'income' ? '#067647' : '#B54708',
      })
      if (created?.id) setCategoryId(created.id)
      setNewCatName('')
      setShowNewCat(false)
    } finally {
      setCreatingCat(false)
    }
  }

  const today = todayISO()
  const nowDate = new Date(today + 'T00:00:00')
  const visibleTx = data.transactions.filter((tx) => {
    if (filterType !== 'all' && tx.type !== filterType) return false
    if (filterPeriod === 'all') return true
    const txDate = new Date(tx.date + 'T00:00:00')
    const diffDays = Math.round((nowDate - txDate) / (1000 * 60 * 60 * 24))
    if (filterPeriod === 'day') return tx.date === today
    if (filterPeriod === 'week') return diffDays >= 0 && diffDays < 7
    return tx.date.slice(0, 7) === today.slice(0, 7)
  })

  const handleExport = () => {
    const rows = visibleTx.map((tx) => {
      const cat = data.categories.find((c) => c.id === tx.category_id)?.name || '-'
      const acc = data.accounts.find((a) => a.id === tx.account_id)?.name || '-'
      return {
        Fecha: tx.date,
        Tipo: tx.type === 'income' ? 'Ingreso' : tx.type === 'expense' ? 'Gasto' : 'Cambio',
        Monto: tx.amount,
        Moneda: tx.currency,
        Tasa: tx.rate_used,
        Equivalente_USDT: Number(tx.amount_usdt).toFixed(2),
        Cuenta: acc,
        Categoria: cat,
        Frecuencia: FREQ_LABELS[tx.frequency] || 'Único',
        Nota: tx.note || '',
      }
    })
    exportToCSV(`movimientos-${today}.csv`, rows)
  }

  return (
    <div className="space-y-4">
      {/* Cabecera de acción y filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Movimientos</h2>
          <p className="text-xs text-ink-subtle">
            {visibleTx.length} registro{visibleTx.length === 1 ? '' : 's'} en el período
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar por período"
            value={filterPeriod}
            onChange={(e) => setFilterPeriod(e.target.value)}
            className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink outline-none focus:border-accent"
          >
            <option value="day">Hoy</option>
            <option value="week">Últimos 7 días</option>
            <option value="month">Este mes</option>
            <option value="all">Todos</option>
          </select>

          <select
            aria-label="Filtrar por tipo"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink outline-none focus:border-accent"
          >
            <option value="all">Todos los tipos</option>
            <option value="income">Ingresos</option>
            <option value="expense">Gastos</option>
            <option value="exchange">Cambios</option>
          </select>

          <button
            type="button"
            onClick={handleExport}
            disabled={visibleTx.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-ink transition hover:bg-surface-subtle disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>

          <button
            type="button"
            onClick={() => {
              setExchangeRate(formatRate2(rate))
              setExpenseFee('')
              setShowForm(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Plus className="h-3.5 w-3.5" />
            Registrar movimiento
          </button>
        </div>
      </div>

      {/* Historial de Movimientos */}
      <div className="rounded-2xl border border-border bg-surface">
        {loadingData && data.transactions.length === 0 ? (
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
              Registra un ingreso, gasto o cambio para verlo reflejado aquí.
            </p>
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Registrar movimiento
            </button>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {visibleTx.map((tx) => {
              const cat = data.categories.find((c) => c.id === tx.category_id)
              const acc = data.accounts.find((a) => a.id === tx.account_id)
              const isIncome = tx.type === 'income'
              const isExchange = tx.type === 'exchange'

              return (
                <div
                  key={tx.id}
                  className="flex items-start gap-3 px-4 py-3.5 transition hover:bg-surface-subtle/50 sm:items-center sm:px-5"
                >
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:mt-0 sm:h-9 sm:w-9 ${
                      isIncome
                        ? 'bg-positive-soft text-positive'
                        : isExchange
                        ? 'bg-accent-soft text-accent'
                        : 'bg-negative-soft text-negative'
                    }`}
                  >
                    {isIncome ? (
                      <Plus className="h-4 w-4" />
                    ) : isExchange ? (
                      <ArrowLeftRight className="h-4 w-4" />
                    ) : (
                      <Minus className="h-4 w-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    {/* Fila superior: Título + Monto principal + Eliminar */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-ink">
                          {tx.note || cat?.name || (isExchange ? 'Cambio de moneda' : 'Movimiento')}
                        </p>
                        {tx.frequency !== 'once' && (
                          <span className="shrink-0 rounded-md bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                            {FREQ_LABELS[tx.frequency]}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
                        <p
                          className={`text-sm font-semibold tabular-nums ${
                            isIncome ? 'text-positive' : isExchange ? 'text-ink' : 'text-negative'
                          }`}
                        >
                          {isIncome ? '+' : isExchange ? '' : '-'}
                          {formatCurrency(tx.amount, tx.currency)}
                        </p>

                        <button
                          type="button"
                          disabled={deletingId === tx.id}
                          onClick={async () => {
                            setDeletingId(tx.id)
                            try {
                              await onDeleteTransaction(tx)
                            } finally {
                              setDeletingId(null)
                            }
                          }}
                          aria-label="Eliminar movimiento"
                          title="Eliminar movimiento"
                          className="rounded-lg p-1 text-ink-subtle transition hover:bg-negative-soft hover:text-negative disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {deletingId === tx.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Fila inferior: Fecha/Cuenta/Categoría + Conversión secundaria */}
                    <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-ink-subtle">
                      <p className="tabular-nums">
                        <span className="whitespace-nowrap">{tx.date}</span>
                        {' · '}
                        {acc?.name || 'Cuenta'}
                        {cat ? ` · ${cat.name}` : ''}
                      </p>

                      {tx.currency === 'VES' && (
                        <p className="font-mono text-[11px] tabular-nums">
                          ≈ {formatUSDT(tx.amount_usdt)}
                        </p>
                      )}
                      {tx.currency === 'USD_BCV' && (
                        <p className="font-mono text-[11px] tabular-nums">
                          ≈ {formatVES(toVES(tx.amount, 'USD_BCV', rate, bcvRate))} ·{' '}
                          {formatUSDT(tx.amount_usdt)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Modal de registro */}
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

            <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-surface-subtle p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode('income')
                  setCurrency('USDT')
                  const uAcc = findUsdtAcc(data.accounts)
                  if (uAcc) setAccountId(uAcc.id)
                }}
                className={`flex items-center justify-center gap-1 rounded-lg py-2 transition ${
                  mode === 'income' ? 'bg-surface text-positive shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Plus className="h-3.5 w-3.5" /> Ingreso
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('expense')
                  setCurrency('VES')
                  const vAcc = findVesAcc(data.accounts, null)
                  if (vAcc) setAccountId(vAcc.id)
                }}
                className={`flex items-center justify-center gap-1 rounded-lg py-2 transition ${
                  mode === 'expense' ? 'bg-surface text-negative shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Minus className="h-3.5 w-3.5" /> Gasto
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('exchange')
                  setExchangeRate(formatRate2(rate))
                  const origin = findUsdtAcc(data.accounts)
                  const dest = findVesAcc(data.accounts, origin?.id)
                  if (origin) setAccountId(origin.id)
                  if (dest) setTargetAccountId(dest.id)
                  setExchangeFee(getDefaultFee(origin, dest))
                }}
                className={`flex items-center justify-center gap-1 rounded-lg py-2 transition ${
                  mode === 'exchange' ? 'bg-surface text-accent shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" /> Cambio
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">Monto</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
                    autoFocus
                  />
                </div>

                {mode !== 'exchange' ? (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-muted">Moneda</label>
                    <select
                      value={currency}
                      onChange={(e) => {
                        const nextCur = e.target.value
                        setCurrency(nextCur)
                        const matching = data.accounts.filter((a) =>
                          nextCur === 'USDT'
                            ? a.currency === 'USDT'
                            : nextCur === 'VES'
                            ? a.currency === 'VES'
                            : a.currency === 'VES' || a.currency === 'USD_BCV'
                        )
                        if (matching.length > 0) {
                          setAccountId(matching[0].id)
                        }
                      }}
                      className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                    >
                      <option value="USDT">USDT</option>
                      <option value="USD_BCV">$ BCV</option>
                      <option value="VES">Bs. (VES)</option>
                    </select>
                  </div>
                ) : (() => {
                  const originAcc = data.accounts.find((a) => a.id === accountId)
                  const destAcc = data.accounts.find((a) => a.id === targetAccountId)
                  const sameCurrency = originAcc && destAcc && originAcc.currency === destAcc.currency
                  return sameCurrency ? (
                    <div className="flex items-end pb-2">
                      <span className="text-xs text-ink-subtle">
                        Transferencia directa ({originAcc.currency})
                      </span>
                    </div>
                  ) : (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-muted">
                        Tasa del cambio
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={exchangeRate}
                        onChange={(e) => setExchangeRate(e.target.value)}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
                      />
                    </div>
                  )
                })()}
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-ink-muted">
                    {mode === 'exchange' ? 'Cuenta origen' : 'Cuenta / Billetera'}
                  </label>
                  {(() => {
                    const selAcc = data.accounts.find((a) => a.id === accountId)
                    if (!selAcc) return null
                    return (
                      <span className="text-[11px] font-medium tabular-nums text-ink-subtle">
                        Saldo:{' '}
                        <span className="text-ink">
                          {formatCurrency(selAcc.balance, selAcc.currency)}
                        </span>
                      </span>
                    )
                  })()}
                </div>
                <select
                  value={accountId}
                  onChange={(e) => {
                    const nextId = e.target.value
                    setAccountId(nextId)
                    if (mode === 'exchange') {
                      const nextOrigin = data.accounts.find((a) => a.id === nextId)
                      const currDest = data.accounts.find((a) => a.id === targetAccountId)
                      setExchangeFee(getDefaultFee(nextOrigin, currDest))
                    }
                  }}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                >
                  {accountsForSelect.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {formatAccountOption(acc)}
                    </option>
                  ))}
                </select>
              </div>

              {mode === 'exchange' && (
                <>
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="text-xs font-medium text-ink-muted">
                        Cuenta destino
                      </label>
                      {(() => {
                        const destAcc = data.accounts.find((a) => a.id === targetAccountId)
                        if (!destAcc) return null
                        return (
                          <span className="text-[11px] font-medium tabular-nums text-ink-subtle">
                            Saldo:{' '}
                            <span className="text-ink">
                              {formatCurrency(destAcc.balance, destAcc.currency)}
                            </span>
                          </span>
                        )
                      })()}
                    </div>
                    <select
                      value={targetAccountId}
                      onChange={(e) => {
                        const nextId = e.target.value
                        setTargetAccountId(nextId)
                        const currOrigin = data.accounts.find((a) => a.id === accountId)
                        const nextDest = data.accounts.find((a) => a.id === nextId)
                        setExchangeFee(getDefaultFee(currOrigin, nextDest))
                      }}
                      className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                    >
                      {data.accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {formatAccountOption(acc)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-muted">
                      {(() => {
                        const o = data.accounts.find((a) => a.id === accountId)
                        const d = data.accounts.find((a) => a.id === targetAccountId)
                        if (o?.currency === 'VES' && d?.currency === 'VES') {
                          return 'Comisión Pago Móvil / banco (Bs., mín. 14)'
                        }
                        if (o?.currency === 'USDT') {
                          return 'Comisión origen (USDT, por defecto 0.06)'
                        }
                        return `Comisión origen (${o?.currency || ''})`
                      })()}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={exchangeFee}
                      onChange={(e) => setExchangeFee(e.target.value)}
                      className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
                    />
                  </div>
                </>
              )}

              {mode !== 'exchange' && (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-ink-muted">Categoría</label>
                    <button
                      type="button"
                      onClick={() => setShowNewCat(!showNewCat)}
                      className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                    >
                      <Tag className="h-3 w-3" /> Nueva categoría
                    </button>
                  </div>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                  >
                    {filteredCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {showNewCat && mode !== 'exchange' && (
                <div className="flex gap-1.5 rounded-xl border border-border bg-surface-subtle p-2">
                  <input
                    type="text"
                    placeholder="Nombre de categoría"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none"
                  />
                  <button
                    type="button"
                    disabled={creatingCat}
                    onClick={handleCreateCategory}
                    className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                  >
                    {creatingCat ? '...' : 'Crear'}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">Fecha</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
                  />
                </div>

                {mode !== 'exchange' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-muted">Frecuencia</label>
                    <select
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value)}
                      className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                    >
                      <option value="once">Único</option>
                      <option value="daily">Diario</option>
                      <option value="weekly">Semanal</option>
                      <option value="biweekly">Quincenal</option>
                      <option value="monthly">Mensual</option>
                    </select>
                  </div>
                )}
              </div>

              {mode === 'expense' &&
                (() => {
                  const selAcc = data.accounts.find((a) => a.id === accountId)
                  if (selAcc?.currency !== 'VES' && currency !== 'VES') return null
                  return (
                    <div>
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
                        <label className="text-xs font-medium text-ink-muted">
                          Comisión Pago Móvil (Bs., opcional)
                        </label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setExpenseFee('14')}
                            className="rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted hover:text-ink"
                          >
                            14 Bs.
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const vesBase = toVES(parseFloat(amount) || 0, currency, rate, bcvRate)
                              const fee = Math.max(14, vesBase * 0.003)
                              setExpenseFee(fee.toFixed(2))
                            }}
                            className="rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted hover:text-ink"
                          >
                            0.30%
                          </button>
                          {expenseFee && (
                            <button
                              type="button"
                              onClick={() => setExpenseFee('')}
                              className="rounded-md px-1.5 py-0.5 text-[11px] text-ink-subtle hover:text-ink"
                            >
                              0
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00 (transferencia sin comisión)"
                        value={expenseFee}
                        onChange={(e) => setExpenseFee(e.target.value)}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                      />
                    </div>
                  )
                })()}

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">Nota (opcional)</label>
                <input
                  type="text"
                  placeholder="Ej. Mercado, pasaje, pago cliente..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowForm(false)}
                  className="w-1/3 rounded-xl border border-border bg-surface-subtle py-2.5 text-sm font-medium text-ink hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  aria-busy={submitting}
                  className="inline-flex w-2/3 items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitting
                    ? 'Guardando...'
                    : mode === 'income'
                    ? 'Guardar ingreso'
                    : mode === 'expense'
                    ? 'Guardar gasto'
                    : 'Registrar cambio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
