import { useEffect, useState } from 'react'
import {
  Plus,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronUp,
  Trash2,
  DollarSign,
  Pencil,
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
  daysUntil,
} from '../lib/formatters'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'

export default function Debts({
  data,
  rate,
  bcvRate,
  loadingData = false,
  onAddDebt,
  onUpdateDebt,
  onPayDebt,
  onDeleteDebt,
}) {
  const [direction, setDirection] = useState('payable') // 'payable' | 'receivable'
  const [showForm, setShowForm] = useState(false)
  useLockBodyScroll(showForm)
  const [submitting, setSubmitting] = useState(false)
  const [submittingPay, setSubmittingPay] = useState(false)
  const [submittingEdit, setSubmittingEdit] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [creditor, setCreditor] = useState('')
  const [description, setDescription] = useState('')
  const [totalAmount, setTotalAmount] = useState('')
  const [currency, setCurrency] = useState('USDT')
  const [dueDate, setDueDate] = useState('')
  const [sourceAccountId, setSourceAccountId] = useState('')

  const [editingDebtId, setEditingDebtId] = useState(null)
  const [editForm, setEditForm] = useState({
    creditor: '',
    description: '',
    total_amount: '',
    currency: 'USDT',
    due_date: '',
  })

  const [payingDebtId, setPayingDebtId] = useState(null)
  const [payAmount, setPayAmount] = useState('')
  const [payCurrency, setPayCurrency] = useState('USDT')
  const [payAccountId, setPayAccountId] = useState(data.accounts[0]?.id || '')
  const [payDate, setPayDate] = useState(todayISO())
  const [payNote, setPayNote] = useState('')

  const [expandedId, setExpandedId] = useState(null)

  useEffect(() => {
    if (!showForm) return
    const onKey = (e) => {
      if (e.key === 'Escape') setShowForm(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showForm])

  const handleCreateDebt = async (e) => {
    e.preventDefault()
    if (submitting) return
    const num = parseFloat(totalAmount)
    if (!creditor.trim() || !num || num <= 0) return

    setSubmitting(true)
    try {
      await onAddDebt(
        {
          direction,
          creditor: creditor.trim(),
          description:
            description.trim() || (direction === 'receivable' ? 'Préstamo otorgado' : 'Deuda personal'),
          total_amount: num,
          paid_amount: 0,
          currency,
          due_date: dueDate || null,
          status: 'pending',
        },
        direction === 'receivable' ? sourceAccountId || null : null
      )

      setCreditor('')
      setDescription('')
      setTotalAmount('')
      setDueDate('')
      setSourceAccountId('')
      setShowForm(false)
    } finally {
      setSubmitting(false)
    }
  }

  const openPayModal = (debt) => {
    setEditingDebtId(null)
    setPayingDebtId(debt.id)
    setPayCurrency(debt.currency)
    setPayAmount('')
    setPayDate(todayISO())
    setPayNote('')
  }

  const handlePaySubmit = async (e, debt) => {
    e.preventDefault()
    if (submittingPay) return
    const num = parseFloat(payAmount)
    if (!num || num <= 0) return

    setSubmittingPay(true)
    try {
      const amountInDebtCurrency = convertCurrency(num, payCurrency, debt.currency, rate, bcvRate)

      await onPayDebt(debt, {
        amount: num,
        currency: payCurrency,
        rate_used: payCurrency === 'USD_BCV' ? bcvRate : rate,
        amount_in_debt_currency: amountInDebtCurrency,
        account_id: payAccountId || null,
        paid_at: payDate,
        note: payNote.trim(),
      })

      setPayingDebtId(null)
    } finally {
      setSubmittingPay(false)
    }
  }

  const isReceivable = direction === 'receivable'
  const payableCount = data.debts.filter(
    (d) => d.status !== 'paid' && (d.direction || 'payable') === 'payable'
  ).length
  const receivableCount = data.debts.filter(
    (d) => d.status !== 'paid' && d.direction === 'receivable'
  ).length
  const visibleDebts = data.debts.filter((d) => (d.direction || 'payable') === direction)

  return (
    <div className="space-y-4">
      {/* Cabecera: Selector Lo que debo / Me deben + Botón Registrar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-surface-subtle p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setDirection('payable')
              setEditingDebtId(null)
              setPayingDebtId(null)
            }}
            className={`rounded-lg px-4 py-2 transition ${
              direction === 'payable'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Lo que debo ({payableCount})
          </button>
          <button
            type="button"
            onClick={() => {
              setDirection('receivable')
              setEditingDebtId(null)
              setPayingDebtId(null)
            }}
            className={`rounded-lg px-4 py-2 transition ${
              direction === 'receivable'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Me deben ({receivableCount})
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Plus className="h-3.5 w-3.5" />
          {isReceivable ? 'Registrar préstamo' : 'Registrar deuda'}
        </button>
      </div>

      {/* Lista de Deudas / Préstamos */}
      {loadingData && data.debts.length === 0 ? (
        <div className="divide-y divide-border rounded-2xl border border-border bg-surface animate-pulse" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="space-y-3 p-5">
              <div className="flex justify-between">
                <div className="h-4 w-36 rounded bg-surface-subtle" />
                <div className="h-5 w-24 rounded bg-surface-subtle" />
              </div>
              <div className="h-1.5 w-full rounded-full bg-surface-subtle" />
            </div>
          ))}
        </div>
      ) : visibleDebts.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface py-14 text-center">
          <p className="text-sm font-medium text-ink-muted">
            {isReceivable
              ? 'No tienes préstamos por cobrar registrados'
              : 'No tienes deudas registradas'}
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            {isReceivable
              ? 'Registra un préstamo otorgado para llevar el control de abonos.'
              : 'Cuando tengas una deuda pendiente, regístrala aquí para recordar la fecha de pago.'}
          </p>
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            {isReceivable ? 'Registrar préstamo' : 'Registrar deuda'}
          </button>
        </div>
      ) : (
        <div className="divide-y divide-border rounded-2xl border border-border bg-surface">
          {visibleDebts.map((debt) => {
            const total = Number(debt.total_amount)
            const paid = Number(debt.paid_amount)
            const remaining = Math.max(0, total - paid)
            const pct = total > 0 ? Math.min(100, (paid / total) * 100) : 0
            const payments = data.debt_payments.filter((p) => p.debt_id === debt.id)
            const isExpanded = expandedId === debt.id
            const dLeft = daysUntil(debt.due_date)

            return (
              <div
                key={debt.id}
                className={`p-4 sm:p-5 transition ${
                  debt.status === 'paid' ? 'opacity-70' : ''
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      {debt.status === 'paid' ? (
                        <CheckCircle2 className="h-4 w-4 text-positive" />
                      ) : (
                        <Clock className="h-4 w-4 text-warning" />
                      )}
                      <h3 className="text-base font-semibold text-ink">{debt.creditor}</h3>
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                        {debt.currency === 'USD_BCV' ? '$ BCV' : debt.currency}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-muted">{debt.description}</p>
                    {debt.due_date && debt.status !== 'paid' && (
                      <p
                        className={`mt-1 text-xs font-medium tabular-nums ${
                          dLeft < 0
                            ? 'text-negative'
                            : dLeft <= 3
                            ? 'text-warning'
                            : 'text-ink-subtle'
                        }`}
                      >
                        Próximo pago: {debt.due_date}{' '}
                        {dLeft < 0
                          ? `(Vencida hace ${Math.abs(dLeft)} días)`
                          : dLeft === 0
                          ? '(Hoy)'
                          : `(en ${dLeft} días)`}
                      </p>
                    )}
                  </div>

                  <div className="text-right">
                    <p className="text-xs text-ink-subtle">Restante</p>
                    <p className="text-lg font-bold tabular-nums text-ink">
                      {formatCurrency(remaining, debt.currency)}
                    </p>
                    {debt.currency === 'VES' && remaining > 0 && (
                      <p className="font-mono text-[11px] tabular-nums text-ink-subtle">
                        ≈ {formatUSDT(toUSDT(remaining, 'VES', rate, bcvRate))}
                      </p>
                    )}
                    {debt.currency === 'USD_BCV' && remaining > 0 && (
                      <p className="font-mono text-[11px] tabular-nums text-ink-subtle">
                        ≈ {formatVES(toVES(remaining, 'USD_BCV', rate, bcvRate))} ·{' '}
                        {formatUSDT(toUSDT(remaining, 'USD_BCV', rate, bcvRate))}
                      </p>
                    )}
                  </div>
                </div>

                {/* Barra de progreso */}
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-xs tabular-nums text-ink-subtle">
                    <span>Pagado: {formatCurrency(paid, debt.currency)}</span>
                    <span>
                      Total: {formatCurrency(total, debt.currency)} ({pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className={`h-full rounded-full transition-all ${
                        debt.status === 'paid' ? 'bg-positive' : 'bg-accent'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Acciones */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {debt.status !== 'paid' && (
                      <button
                        type="button"
                        onClick={() => openPayModal(debt)}
                        className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover"
                      >
                        <DollarSign className="h-3.5 w-3.5" />
                        {isReceivable ? 'Registrar cobro' : 'Registrar abono'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : debt.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle px-2.5 py-1.5 text-xs font-medium text-ink-muted transition hover:text-ink"
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      Pagos ({payments.length})
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setPayingDebtId(null)
                        setEditingDebtId(editingDebtId === debt.id ? null : debt.id)
                        setEditForm({
                          creditor: debt.creditor || '',
                          description: debt.description || '',
                          total_amount: String(debt.total_amount ?? ''),
                          currency: debt.currency || 'USDT',
                          due_date: debt.due_date || '',
                        })
                      }}
                      className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-surface-subtle hover:text-ink"
                      aria-label="Editar deuda"
                      title="Editar deuda"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === debt.id}
                      onClick={async () => {
                        setDeletingId(debt.id)
                        try {
                          await onDeleteDebt(debt.id)
                        } finally {
                          setDeletingId(null)
                        }
                      }}
                      className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-negative-soft hover:text-negative disabled:opacity-50"
                      aria-label="Eliminar deuda"
                      title="Eliminar deuda"
                    >
                      {deletingId === debt.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Formulario inline de edición */}
                {editingDebtId === debt.id && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      if (submittingEdit) return
                      const nextTotal = parseFloat(editForm.total_amount)
                      if (!editForm.creditor.trim() || !nextTotal || nextTotal <= 0) return
                      setSubmittingEdit(true)
                      try {
                        const paidAmt = Number(debt.paid_amount || 0)
                        const nextStatus =
                          paidAmt >= nextTotal - 0.005 ? 'paid' : paidAmt > 0 ? 'partial' : 'pending'
                        await onUpdateDebt(debt.id, {
                          creditor: editForm.creditor.trim(),
                          description: editForm.description.trim() || 'Deuda personal',
                          total_amount: nextTotal,
                          currency: editForm.currency,
                          due_date: editForm.due_date || null,
                          status: nextStatus,
                        })
                        setEditingDebtId(null)
                      } finally {
                        setSubmittingEdit(false)
                      }
                    }}
                    className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-subtle/60 p-3 sm:grid-cols-2"
                  >
                    <input
                      type="text"
                      required
                      placeholder="¿A quién le debes?"
                      value={editForm.creditor}
                      onChange={(e) => setEditForm({ ...editForm, creditor: e.target.value })}
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    />
                    <input
                      type="text"
                      placeholder="Concepto"
                      value={editForm.description}
                      onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    />
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder="Monto total"
                      value={editForm.total_amount}
                      onChange={(e) => setEditForm({ ...editForm, total_amount: e.target.value })}
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                    />
                    <select
                      value={editForm.currency}
                      onChange={(e) => setEditForm({ ...editForm, currency: e.target.value })}
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    >
                      <option value="USDT">USDT</option>
                      <option value="USD_BCV">$ BCV</option>
                      <option value="VES">Bs. (VES)</option>
                    </select>
                    <input
                      type="date"
                      value={editForm.due_date}
                      onChange={(e) => setEditForm({ ...editForm, due_date: e.target.value })}
                      className="sm:col-span-2 rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                    />
                    <div className="flex gap-2 sm:col-span-2">
                      <button
                        type="submit"
                        disabled={submittingEdit}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                      >
                        {submittingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {submittingEdit ? 'Guardando...' : 'Guardar cambios'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingDebtId(null)}
                        className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                {/* Formulario inline de abono */}
                {payingDebtId === debt.id && (
                  <form
                    onSubmit={(e) => handlePaySubmit(e, debt)}
                    className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-subtle/60 p-3 sm:grid-cols-2"
                  >
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder={`Monto (máx ${remaining.toFixed(2)})`}
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                      autoFocus
                    />
                    <select
                      value={payCurrency}
                      onChange={(e) => setPayCurrency(e.target.value)}
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    >
                      <option value="USDT">Pagar en USDT</option>
                      <option value="USD_BCV">Pagar en $ BCV</option>
                      <option value="VES">Pagar en Bs.</option>
                    </select>
                    <select
                      value={payAccountId}
                      onChange={(e) => setPayAccountId(e.target.value)}
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    >
                      {data.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {isReceivable ? 'Recibir en:' : 'Desde:'} {a.name} ({formatCurrency(a.balance, a.currency)})
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                    />
                    <input
                      type="text"
                      placeholder="Nota del pago (opcional)"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      className="sm:col-span-2 rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    />
                    <div className="flex gap-2 sm:col-span-2">
                      <button
                        type="submit"
                        disabled={submittingPay}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                      >
                        {submittingPay && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {submittingPay ? 'Guardando...' : 'Confirmar pago'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayingDebtId(null)}
                        className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                {/* Historial de pagos */}
                {isExpanded && (
                  <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                    {payments.length === 0 ? (
                      <p className="text-xs text-ink-subtle">
                        Aún no has registrado abonos a esta deuda.
                      </p>
                    ) : (
                      payments.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-lg bg-surface-subtle/60 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-medium tabular-nums text-ink">{p.paid_at}</span>
                            {p.note && <span className="ml-2 text-ink-muted">· {p.note}</span>}
                          </div>
                          <span className="font-semibold tabular-nums text-positive">
                            {formatCurrency(p.amount, p.currency)}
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
          aria-labelledby="debt-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 id="debt-modal-title" className="text-base font-bold text-ink">
                {isReceivable ? 'Registrar préstamo otorgado' : 'Registrar nueva deuda'}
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

            <form onSubmit={handleCreateDebt} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">
                  {isReceivable ? '¿A quién le prestaste?' : '¿A quién le debes?'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={isReceivable ? 'Ej. Carlos, María...' : 'Ej. Juan, Banco, Internet...'}
                  value={creditor}
                  onChange={(e) => setCreditor(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                  autoFocus
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">
                  {isReceivable ? 'Motivo / Concepto' : 'Concepto'}
                </label>
                <input
                  type="text"
                  placeholder="Ej. Préstamo, compra, cuota..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">Monto total</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">Moneda</label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                  >
                    <option value="USDT">USDT</option>
                    <option value="USD_BCV">$ BCV</option>
                    <option value="VES">Bs. (VES)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">
                  {isReceivable ? 'Fecha estimada de cobro' : 'Fecha límite de pago'}
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
                />
              </div>

              {isReceivable && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-muted">
                    ¿De qué cuenta salió el dinero?
                  </label>
                  <select
                    value={sourceAccountId}
                    onChange={(e) => setSourceAccountId(e.target.value)}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                  >
                    <option value="">No descontar de cuenta (préstamo anterior)</option>
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatCurrency(a.balance, a.currency)})
                      </option>
                    ))}
                  </select>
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
                  {submitting
                    ? 'Guardando...'
                    : isReceivable
                    ? 'Guardar préstamo'
                    : 'Guardar deuda'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
