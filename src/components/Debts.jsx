import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronRight,
  Trash2,
  DollarSign,
  Pencil,
  X,
  Loader2,
  Archive,
  RotateCcw,
  MoreVertical,
} from 'lucide-react'
import MovementForm from './MovementForm'
import ModalShell from './ModalShell'
import AmountInput from './AmountInput'
import Money from './Money'
import {
  formatCurrency,
  toUSDT,
  toVES,
  convertCurrency,
  parseAmount,
  formatInputNumber,
  todayISO,
  daysUntil,
} from '../lib/formatters'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'
import { useSwipeActions } from '../hooks/useSwipeActions'
import {
  CURRENCY_OPTIONS,
  MOVEMENT_TYPE_LABELS,
  sortAccountsForDisplay,
} from '../lib/ledger/constants'
import {
  getDebtStatesMap,
  getAccountBalanceMap,
  buildLegsByMovement,
} from '../lib/ledger/selectors'
import {
  calcFee,
  compatibleMethods,
  getDefaultMethod,
  round4,
} from '../lib/fees'

const isDebtSettled = (state) => (state?.remaining || 0) <= 0.005

export default function Debts({
  data,
  rate,
  bcvRate,
  loadingData = false,
  actions,
}) {
  const [direction, setDirection] = useState('payable')
  const [showArchived, setShowArchived] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [historyOpenId, setHistoryOpenId] = useState(null)
  const [payDebtId, setPayDebtId] = useState(null)
  const [editingDebtId, setEditingDebtId] = useState(null)
  const [editForm, setEditForm] = useState({
    creditor: '',
    description: '',
    total_amount: '',
    currency: 'USDT',
    due_date: '',
  })
  const [submittingEdit, setSubmittingEdit] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const [menuOpenId, setMenuOpenId] = useState(null)
  const menuRef = useRef(null)
  const swipe = useSwipeActions(192)

  // Formulario de creación
  const [creditor, setCreditor] = useState('')
  const [description, setDescription] = useState('')
  const [totalAmount, setTotalAmount] = useState('')
  const [currency, setCurrency] = useState('USDT')
  const [dueDate, setDueDate] = useState('')
  const [sourceAccountId, setSourceAccountId] = useState('')
  const [formMethodId, setFormMethodId] = useState('')
  const [formFee, setFormFee] = useState('0')
  const [formFeeTouched, setFormFeeTouched] = useState(false)
  const [formRateInput, setFormRateInput] = useState(formatInputNumber(Number(Number(rate || 1).toFixed(4))))
  const [formBcvInput, setFormBcvInput] = useState(formatInputNumber(Number(Number(bcvRate || rate || 1).toFixed(4))))
  const [formNote, setFormNote] = useState('')
  const [formError, setFormError] = useState('')

  useLockBodyScroll(showForm || Boolean(payDebtId))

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

  const debts = data.debts || []
  const movements = data.movements || []
  const accounts = data.accounts || []
  const paymentMethods = data.payment_methods || []

  const debtStates = useMemo(() => getDebtStatesMap(debts, movements), [debts, movements])
  const accountBalances = useMemo(
    () => getAccountBalanceMap(accounts, movements, data.movement_legs || []),
    [accounts, movements, data.movement_legs]
  )
  const legsByMovement = useMemo(
    () => buildLegsByMovement(data.movement_legs || []),
    [data.movement_legs]
  )
  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  )
  const methodById = useMemo(
    () => new Map(paymentMethods.map((m) => [m.id, m])),
    [paymentMethods]
  )

  const activeAccounts = useMemo(
    () => sortAccountsForDisplay(accounts.filter((a) => !a.archived_at)),
    [accounts]
  )

  const visibleDebts = debts
    .filter((d) => (d.direction || 'payable') === direction)
    .filter((d) => showArchived || !d.archived_at)

  const selectedFormAccount = activeAccounts.find((a) => a.id === sourceAccountId) || null
  const formAccountCurrency = selectedFormAccount?.currency || null
  const formMethods = useMemo(
    () => (formAccountCurrency ? compatibleMethods(paymentMethods, formAccountCurrency) : []),
    [paymentMethods, formAccountCurrency]
  )

  useEffect(() => {
    if (!showForm) return
    if (!selectedFormAccount) {
      setFormMethodId('')
      return
    }
    const list = compatibleMethods(paymentMethods, selectedFormAccount.currency)
    if (!list.some((m) => m.id === formMethodId)) {
      setFormMethodId(
        getDefaultMethod(paymentMethods, selectedFormAccount.currency)?.id || ''
      )
      setFormFeeTouched(false)
    }
  }, [showForm, selectedFormAccount, paymentMethods, formMethodId])

  const formTotalNum = parseAmount(totalAmount)
  const formRateRaw = parseAmount(formRateInput)
  const formBcvRaw = parseAmount(formBcvInput)
  const formRateVal =
    Number.isFinite(formRateRaw) && formRateRaw > 0 ? formRateRaw : Number(rate) || 1
  const formBcvVal =
    Number.isFinite(formBcvRaw) && formBcvRaw > 0
      ? formBcvRaw
      : Number(bcvRate) > 0
      ? Number(bcvRate)
      : formRateVal
  const formPair = (() => {
    if (!selectedFormAccount || currency === selectedFormAccount.currency) {
      return { needsParallel: false, needsBcv: false }
    }
    const curs = new Set([currency, selectedFormAccount.currency])
    return {
      needsParallel: curs.has('USDT'),
      needsBcv:
        curs.has('USD_BCV') && (curs.has('VES') || curs.has('USDT')),
    }
  })()
  const formEffectiveRate = formPair.needsParallel
    ? formRateVal
    : Number(rate) || 1
  const formEffectiveBcv = formPair.needsBcv
    ? formBcvVal
    : Number(bcvRate) > 0
    ? Number(bcvRate)
    : formEffectiveRate
  const formAccountAmount = useMemo(() => {
    if (
      !selectedFormAccount ||
      !Number.isFinite(formTotalNum) ||
      formTotalNum <= 0
    ) {
      return 0
    }
    return round4(
      convertCurrency(
        formTotalNum,
        currency,
        selectedFormAccount.currency,
        formEffectiveRate,
        formEffectiveBcv
      )
    )
  }, [selectedFormAccount, formTotalNum, currency, formEffectiveRate, formEffectiveBcv])

  useEffect(() => {
    if (!showForm || formFeeTouched || !selectedFormAccount) return
    const method = paymentMethods.find((m) => m.id === formMethodId)
    const fee = calcFee(method, formAccountAmount, selectedFormAccount.currency)
    setFormFee(Number.isFinite(fee) ? formatInputNumber(round4(fee)) : '0')
  }, [
    showForm,
    formFeeTouched,
    formMethodId,
    formAccountAmount,
    selectedFormAccount,
    paymentMethods,
  ])

  const openCreateForm = () => {
    setCreditor('')
    setDescription('')
    setTotalAmount('')
    setCurrency('USDT')
    setDueDate('')
    setSourceAccountId('')
    setFormMethodId('')
    setFormFee('0')
    setFormFeeTouched(false)
    setFormRateInput(formatInputNumber(Number(Number(rate || 1).toFixed(4))))
    setFormBcvInput(formatInputNumber(Number(Number(bcvRate || rate || 1).toFixed(4))))
    setFormNote('')
    setFormError('')
    setShowForm(true)
  }

  const openPay = (debt) => {
    setMenuOpenId(null)
    setEditingDebtId(null)
    setPayDebtId(debt.id)
  }

  const startEditDebt = (debt) => {
    setMenuOpenId(null)
    setPayDebtId(null)
    setConfirmDeleteId(null)
    setEditingDebtId(editingDebtId === debt.id ? null : debt.id)
    setEditForm({
      creditor: debt.creditor || '',
      description: debt.description || '',
      total_amount: formatInputNumber(debt.total_amount),
      currency: debt.currency || 'USDT',
      due_date: debt.due_date || '',
    })
  }

  const handleCreateDebt = async (e) => {
    e.preventDefault()
    if (submitting) return
    const num = parseAmount(totalAmount)
    if (!creditor.trim()) {
      setFormError('Indica el acreedor o deudor')
      return
    }
    if (!Number.isFinite(num) || num <= 0) {
      setFormError('Ingresa un monto total válido')
      return
    }
    let feeVal = 0
    if (selectedFormAccount && String(formFee).trim() !== '') {
      const parsedFee = parseAmount(formFee)
      if (!Number.isFinite(parsedFee) || parsedFee < 0) {
        setFormError('Comisión inválida')
        return
      }
      feeVal = parsedFee
    }
    if (formPair.needsParallel && (!Number.isFinite(formRateRaw) || formRateRaw <= 0)) {
      setFormError('Ingresa una tasa válida (Bs./USDT)')
      return
    }
    if (formPair.needsBcv && (!Number.isFinite(formBcvRaw) || formBcvRaw <= 0)) {
      setFormError('Ingresa una tasa BCV válida (Bs./$ BCV)')
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      const res = await actions.addDebt({
        direction,
        creditor: creditor.trim(),
        description: description.trim(),
        total_amount: num,
        currency,
        due_date: dueDate || null,
        account_id: sourceAccountId || null,
        date: todayISO(),
        rate_used: formEffectiveRate,
        bcv_rate_used: formEffectiveBcv,
        method_id: selectedFormAccount ? formMethodId || null : null,
        fee_amount: selectedFormAccount ? round4(feeVal) : 0,
        note: formNote.trim(),
      })
      if (res.ok) setShowForm(false)
    } finally {
      setSubmitting(false)
    }
  }

  const isReceivable = direction === 'receivable'
  const payDebt = payDebtId ? debts.find((d) => d.id === payDebtId) : null

  const debtSummary = useMemo(() => {
    let count = 0
    let totalUSDT = 0
    for (const d of debts) {
      if ((d.direction || 'payable') !== direction) continue
      if (d.archived_at) continue
      const state = debtStates.get(d.id)
      const remaining = state ? state.remaining : Number(d.total_amount) || 0
      if (remaining <= 0.005) continue
      count += 1
      totalUSDT += toUSDT(remaining, d.currency, rate, bcvRate)
    }
    return { count, totalUSDT }
  }, [debts, direction, debtStates, rate, bcvRate])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-ink">Deudas</h2>
          <p className="text-xs text-ink-subtle">
            {debtSummary.count} deuda{debtSummary.count === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowArchived((prev) => !prev)}
            aria-pressed={showArchived}
            aria-label={showArchived ? 'Ocultar archivados' : 'Mostrar archivados'}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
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
            onClick={openCreateForm}
            className="press inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-accent-ink shadow-xs transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Registrar
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-surface">
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
          <div className="inline-flex rounded-xl bg-surface-subtle p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setDirection('payable')
                setEditingDebtId(null)
                setPayDebtId(null)
              }}
              className={`rounded-lg px-4 py-1.5 transition ${
                direction === 'payable'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Por pagar
            </button>
            <button
              type="button"
              onClick={() => {
                setDirection('receivable')
                setEditingDebtId(null)
                setPayDebtId(null)
              }}
              className={`rounded-lg px-4 py-1.5 transition ${
                direction === 'receivable'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Por cobrar
            </button>
          </div>
          <p className="pr-1 text-xs text-ink-subtle">
            {debtSummary.count > 0 ? (
              <Money
                amount={debtSummary.totalUSDT}
                currency="USDT"
                className="font-semibold text-ink"
              />
            ) : (
              'Sin registros'
            )}
          </p>
        </div>

        {loadingData && debts.length === 0 ? (
          <div className="divide-y divide-border animate-pulse" aria-busy="true">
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
          <div className="py-14 text-center">
            <p className="text-sm font-medium text-ink-muted">
              {isReceivable
                ? 'Todavía no tienes préstamos por cobrar'
                : 'Todavía no tienes deudas registradas'}
            </p>
            <p className="mt-1 text-xs text-ink-subtle">
              {isReceivable
                ? 'Anota lo que te deben y ve registrando los abonos a medida que te paguen.'
                : 'Agrega la primera para saber cuánto debes y cuándo vence.'}
            </p>
            <button
              type="button"
              onClick={openCreateForm}
              className="press mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              {isReceivable ? 'Registrar préstamo' : 'Registrar deuda'}
            </button>
          </div>
        ) : (
        <div className="divide-y divide-border">
          {visibleDebts.map((debt) => {
            const total = Number(debt.total_amount) || 0
            const state = debtStates.get(debt.id) || { paid: 0, remaining: total, history: [], progress: 0 }
            const remaining = state.remaining
            const isSettled = isDebtSettled(state)
            const pct = state.progress || 0
            const isHistoryOpen = historyOpenId === debt.id
            const dLeft = daysUntil(debt.due_date)
            const isArchived = Boolean(debt.archived_at)
            const debtIsReceivable = debt.direction === 'receivable'

            return (
              <div
                key={debt.id}
                className={`relative min-w-0 ${
                  isArchived ? 'opacity-70' : ''
                } ${menuOpenId === debt.id ? 'z-20' : ''}`}
              >
                <div className="relative overflow-hidden sm:overflow-visible">
                  <div
                    className="absolute inset-y-0 left-0 flex w-[192px] sm:hidden"
                    aria-hidden={!swipe.isOpen(debt.id) && !swipe.isDragging(debt.id)}
                  >
                    {!isArchived && (
                      <button
                        type="button"
                        tabIndex={swipe.isOpen(debt.id) ? 0 : -1}
                        onClick={() => {
                          swipe.close()
                          startEditDebt(debt)
                        }}
                        className="flex flex-1 flex-col items-center justify-center gap-1 border-r border-border bg-surface-subtle px-1 text-[10px] font-semibold text-ink active:bg-surface"
                      >
                        <Pencil className="h-4 w-4 text-ink-subtle" />
                        Editar
                      </button>
                    )}
                    <button
                      type="button"
                      tabIndex={swipe.isOpen(debt.id) ? 0 : -1}
                      onClick={() => {
                        swipe.close()
                        setMenuOpenId(null)
                        actions.updateDebt({
                          debt_id: debt.id,
                          archived: !isArchived,
                        })
                      }}
                      className="flex flex-1 flex-col items-center justify-center gap-1 border-r border-border bg-surface-subtle px-1 text-[10px] font-semibold text-ink active:bg-surface"
                    >
                      {isArchived ? (
                        <RotateCcw className="h-4 w-4 text-ink-subtle" />
                      ) : (
                        <Archive className="h-4 w-4 text-ink-subtle" />
                      )}
                      {isArchived ? 'Restaurar' : 'Archivar'}
                    </button>
                    <button
                      type="button"
                      tabIndex={swipe.isOpen(debt.id) ? 0 : -1}
                      disabled={deletingId === debt.id}
                      onClick={() => {
                        swipe.close()
                        setMenuOpenId(null)
                        setEditingDebtId(null)
                        setConfirmDeleteId(
                          confirmDeleteId === debt.id ? null : debt.id
                        )
                      }}
                      className="flex flex-1 flex-col items-center justify-center gap-1 bg-negative-soft px-1 text-[10px] font-semibold text-negative active:bg-negative/15 disabled:opacity-50"
                    >
                      {deletingId === debt.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                      Eliminar
                    </button>
                  </div>

                  <div
                    {...swipe.getCardHandlers(debt.id)}
                    onClick={(e) =>
                      swipe.handleCardClick(e, debt.id, () => {
                        if (!isSettled && !isArchived) openPay(debt)
                      })
                    }
                    style={{ transform: `translateX(${swipe.getOffset(debt.id)}px)` }}
                    className={`touch-pan-y bg-surface p-4 sm:p-5 ${
                      !isSettled && !isArchived && !swipe.isOpen(debt.id)
                        ? 'cursor-pointer active:bg-surface-subtle/70 sm:cursor-default sm:active:bg-surface'
                        : ''
                    } ${
                      swipe.isDragging(debt.id) ? '' : 'transition-transform duration-[250ms] ease-[var(--motion-ease-drawer)]'
                    }`}
                  >
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:h-9 sm:w-9 ${
                      isSettled
                        ? 'bg-positive-soft text-positive'
                        : 'bg-warning-soft text-warning'
                    }`}
                  >
                    {isSettled ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <Clock className="h-4 w-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-ink sm:text-base">
                            {debt.creditor}
                          </h3>
                          {isArchived && (
                            <span className="shrink-0 rounded-md bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                              Archivada
                            </span>
                          )}
                        </div>
                        {(debt.description ||
                          (debt.due_date && !isSettled && !isArchived)) && (
                          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 break-words text-xs text-ink-subtle">
                            {debt.description && (
                              <span>{debt.description}</span>
                            )}
                            {debt.description && debt.due_date && !isSettled && !isArchived && (
                              <span aria-hidden="true">·</span>
                            )}
                            {debt.due_date && !isSettled && !isArchived && (
                              <span
                                className={`font-medium tabular-nums ${
                                  dLeft < 0
                                    ? 'text-negative'
                                    : dLeft <= 3
                                    ? 'text-warning'
                                    : ''
                                }`}
                              >
                                Próximo pago: {debt.due_date}{' '}
                                {dLeft < 0
                                  ? `(Vencida hace ${Math.abs(dLeft)} ${Math.abs(dLeft) === 1 ? 'día' : 'días'})`
                                  : dLeft === 0
                                  ? '(Hoy)'
                                  : `(en ${dLeft} ${dLeft === 1 ? 'día' : 'días'})`}
                              </span>
                            )}
                          </p>
                        )}
                      </div>

                      {isSettled ? (
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="inline-flex items-center gap-1 rounded-full bg-positive-soft px-2.5 py-1 text-[11px] font-semibold text-positive">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {debtIsReceivable ? 'Cobrada' : 'Saldada'}
                          </span>
                          <Money
                            amount={total}
                            currency={debt.currency}
                            className="whitespace-nowrap text-[11px] tabular-nums text-ink-subtle"
                          />
                        </div>
                      ) : (
                        <div className="flex max-w-[50%] shrink-0 items-center gap-1 text-right">
                          <p className="min-w-0 break-words text-sm font-bold tabular-nums text-ink sm:text-base">
                            <Money amount={remaining} currency={debt.currency} />
                          </p>
                          {!isArchived && (
                            <ChevronRight
                              className="h-3.5 w-3.5 shrink-0 text-ink-subtle sm:hidden"
                              aria-hidden="true"
                            />
                          )}                        </div>
                      )}
                    </div>

                    <div className="pt-2">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div
                          className={`progress-fill h-full rounded-full ${
                            isSettled ? 'bg-positive' : 'bg-accent'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      {(debt.currency === 'VES' || debt.currency === 'USD_BCV') &&
                        remaining > 0 && (
                        <p className="mt-1 text-[11px] tabular-nums text-ink-subtle">
                          Equivale a{' '}
                          {debt.currency === 'VES' && (
                            <Money
                              amount={toUSDT(remaining, 'VES', rate, bcvRate)}
                              currency="USDT"
                            />
                          )}
                          {debt.currency === 'USD_BCV' && (
                            <>
                              <Money
                                amount={toVES(remaining, 'USD_BCV', rate, bcvRate)}
                                currency="VES"
                              />
                              {' · '}
                              <Money
                                amount={toUSDT(remaining, 'USD_BCV', rate, bcvRate)}
                                currency="USDT"
                              />
                            </>
                          )}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isSettled && !isArchived && (
                      <button
                        type="button"
                        onClick={() => openPay(debt)}
                        className="hidden items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-hover sm:inline-flex"
                      >
                        <DollarSign className="h-3.5 w-3.5" />
                        {debtIsReceivable ? 'Registrar cobro' : 'Registrar abono'}
                      </button>
                    )}

                    {state.history.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setHistoryOpenId(isHistoryOpen ? null : debt.id)}
                        aria-expanded={isHistoryOpen}
                        aria-controls={`historial-${debt.id}`}
                        className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-medium text-ink-subtle transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:ml-0"
                      >
                        Historial
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${
                            isHistoryOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    )}
                  </div>

                  <div
                    ref={menuOpenId === debt.id ? menuRef : null}
                    className="relative hidden sm:block"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setMenuOpenId(menuOpenId === debt.id ? null : debt.id)
                      }
                      aria-haspopup="menu"
                      aria-expanded={menuOpenId === debt.id}
                      aria-label={`Más opciones de ${debt.creditor}`}
                      title="Más opciones"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-ink-muted transition hover:border-border-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>

                    {menuOpenId === debt.id && (
                      <div
                        role="menu"
                        aria-label={`Acciones de ${debt.creditor}`}
                        className="absolute right-0 top-full z-30 mt-1.5 w-48 overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-xl"
                      >
                        {!isArchived && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => startEditDebt(debt)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            <Pencil className="h-3.5 w-3.5 text-ink-subtle" />
                            Editar
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpenId(null)
                            actions.updateDebt({
                              debt_id: debt.id,
                              archived: !isArchived,
                            })
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {isArchived ? (
                            <RotateCcw className="h-3.5 w-3.5 text-ink-subtle" />
                          ) : (
                            <Archive className="h-3.5 w-3.5 text-ink-subtle" />
                          )}
                          {isArchived ? 'Restaurar' : 'Archivar'}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={deletingId === debt.id}
                          onClick={() => {
                            setMenuOpenId(null)
                            setConfirmDeleteId(
                              confirmDeleteId === debt.id ? null : debt.id
                            )
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-negative transition hover:bg-negative-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                        >
                          {deletingId === debt.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          Eliminar
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {confirmDeleteId === debt.id && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-3 rounded-xl border border-negative/30 bg-negative-soft p-3 text-xs"
                  >
                    {state.history.length > 0 ? (
                      <>
                        <p className="font-semibold text-negative">
                          No se puede eliminar: tiene movimientos vinculados.
                        </p>
                        <p className="mt-1 text-ink-muted">
                          Archívala para ocultarla sin perder el historial.
                        </p>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="mt-2 rounded-lg border border-border bg-surface px-3 py-1 text-xs font-medium text-ink-muted hover:text-ink"
                        >
                          Entendido
                        </button>
                      </>
                    ) : (
                      <>
                        <p className="font-semibold text-negative">
                          ¿Eliminar {debt.creditor}?
                        </p>
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            disabled={deletingId === debt.id}
                            onClick={async () => {
                              setDeletingId(debt.id)
                              try {
                                const res = await actions.deleteDebt(debt.id)
                                if (res.ok) setConfirmDeleteId(null)
                              } finally {
                                setDeletingId(null)
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-negative px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                          >
                            {deletingId === debt.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            {deletingId === debt.id ? 'Eliminando...' : 'Sí, eliminar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                          >
                            Cancelar
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {editingDebtId === debt.id && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      if (submittingEdit) return
                      const nextTotal = parseAmount(editForm.total_amount)
                      if (!editForm.creditor.trim() || !Number.isFinite(nextTotal) || nextTotal <= 0) return
                      setSubmittingEdit(true)
                      try {
                        const res = await actions.updateDebt({
                          debt_id: debt.id,
                          creditor: editForm.creditor.trim(),
                          description: editForm.description.trim(),
                          total_amount: nextTotal,
                          currency: editForm.currency,
                          due_date: editForm.due_date || null,
                          clear_due: !editForm.due_date && Boolean(debt.due_date),
                        })
                        if (res.ok) setEditingDebtId(null)
                      } finally {
                        setSubmittingEdit(false)
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-subtle/60 p-3 sm:grid-cols-2"
                  >
                    <div>
                      <label
                        htmlFor={`edit-debt-creditor-${debt.id}`}
                        className="mb-1 block text-[11px] font-medium text-ink-muted"
                      >
                        Acreedor o deudor
                      </label>
                      <input
                        id={`edit-debt-creditor-${debt.id}`}
                        type="text"
                        required
                        value={editForm.creditor}
                        onChange={(e) => setEditForm({ ...editForm, creditor: e.target.value })}
                        className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`edit-debt-description-${debt.id}`}
                        className="mb-1 block text-[11px] font-medium text-ink-muted"
                      >
                        Concepto
                      </label>
                      <input
                        id={`edit-debt-description-${debt.id}`}
                        type="text"
                        value={editForm.description}
                        onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                        className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`edit-debt-total-${debt.id}`}
                        className="mb-1 block text-[11px] font-medium text-ink-muted"
                      >
                        Monto total
                      </label>
                      <AmountInput
                        id={`edit-debt-total-${debt.id}`}
                        required
                        value={editForm.total_amount}
                        onChange={(e) => setEditForm({ ...editForm, total_amount: e.target.value })}
                        className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`edit-debt-currency-${debt.id}`}
                        className="mb-1 block text-[11px] font-medium text-ink-muted"
                      >
                        Moneda
                      </label>
                      <select
                        id={`edit-debt-currency-${debt.id}`}
                        value={editForm.currency}
                        disabled={state.history.length > 0}
                        onChange={(e) => setEditForm({ ...editForm, currency: e.target.value })}
                        className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent disabled:opacity-60"
                      >
                        {CURRENCY_OPTIONS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`edit-debt-date-${debt.id}`}
                        className="mb-1 block text-[11px] font-medium text-ink-muted"
                      >
                        Fecha límite
                      </label>
                      <input
                        id={`edit-debt-date-${debt.id}`}
                        type="date"
                        value={editForm.due_date}
                        onChange={(e) => setEditForm({ ...editForm, due_date: e.target.value })}
                        className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
                      />
                    </div>
                    <p className="text-[11px] text-ink-subtle sm:col-span-2">
                      {state.history.length > 0
                        ? 'La moneda no se puede cambiar porque la deuda ya tiene movimientos. El total no puede ser menor a lo pagado.'
                        : 'Esta deuda aún no tiene movimientos.'}
                    </p>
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

                {isHistoryOpen && (
                  <div
                    id={`historial-${debt.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="mt-3 border-t border-border pt-3"
                  >
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                      Movimientos
                    </p>
                    <div className="hide-scrollbar max-h-64 space-y-1.5 overflow-y-auto pr-1 sm:max-h-none">
                    {state.history.length === 0 ? (
                      <p className="text-xs text-ink-subtle">
                        Aún no hay movimientos vinculados a esta deuda.
                      </p>
                    ) : (
                      state.history.map((m) => {
                        const voided = m.status === 'voided'
                        const legs = legsByMovement.get(m.id) || []
                        const accNames = legs
                          .filter((l) => l.account_id)
                          .map((l) => accountById.get(l.account_id)?.name || 'Cuenta')
                          .join(', ')
                        const methodLabel =
                          methodById.get(m.method_id)?.name || m.method_name
                        return (
                          <div
                            key={m.id}
                            className={`flex items-start justify-between gap-2 rounded-lg bg-surface-subtle/60 px-3 py-2 text-xs ${
                              voided ? 'opacity-60' : ''
                            }`}
                          >
                            <div className="min-w-0">
                              <span className={`font-medium text-ink ${voided ? 'line-through' : ''}`}>
                                {MOVEMENT_TYPE_LABELS[m.type] || m.type}
                              </span>
                              <span className="ml-2 tabular-nums text-ink-muted">{m.date}</span>
                              {voided && (
                                <span className="ml-1.5 rounded bg-negative-soft px-1.5 py-0.5 text-[10px] font-semibold text-negative">
                                  Anulado
                                </span>
                              )}
                              {accNames && (
                                <p className="mt-0.5 text-[11px] text-ink-subtle">{accNames}</p>
                              )}
                              {m.note && (
                                <p className="mt-0.5 break-words text-[11px] text-ink-muted">
                                  {m.note}
                                </p>
                              )}
                              {m.currency !== debt.currency && m.debt_amount != null && (
                                <p className="mt-0.5 text-[11px] text-ink-subtle">
                                  Aplicado:{' '}
                                  <Money amount={m.debt_amount} currency={debt.currency} />
                                </p>
                              )}
                              {methodLabel && (
                                <p className="mt-0.5 text-[11px] text-ink-subtle">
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
                            </div>
                            <Money
                              amount={m.amount}
                              currency={m.currency}
                              className={`shrink-0 whitespace-nowrap font-semibold tabular-nums ${
                                m.type === 'debt_collection' || m.type === 'debt_borrow'
                                  ? 'text-positive'
                                  : 'text-negative'
                              }`}
                            />
                          </div>
                        )
                      })
                    )}
                    </div>
                  </div>
                )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        )}
      </div>

      {/* Modal crear deuda */}
      {showForm && (
        <ModalShell
          open={showForm}
          onClose={() => setShowForm(false)}
          labelledBy="debt-modal-title"
          className="max-h-[92dvh] overflow-hidden sm:max-h-[90vh]"
        >
          <div className="hide-scrollbar min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1 sm:p-6">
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
                  value={creditor}
                  onChange={(e) => {
                    setCreditor(e.target.value)
                    setFormError('')
                  }}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">
                  Concepto
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-medium text-ink-muted">Monto total</label>
                  <AmountInput
                    required
                    value={totalAmount}
                    onChange={(e) => {
                      setTotalAmount(e.target.value)
                      setFormError('')
                    }}
                    className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                  />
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

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">
                  {isReceivable ? '¿De qué cuenta salió el dinero?' : '¿De qué cuenta entró el dinero?'}
                </label>
                <select
                  value={sourceAccountId}
                  onChange={(e) => {
                    setSourceAccountId(e.target.value)
                    setFormFeeTouched(false)
                  }}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                >
                  <option value="">Solo registro (no mover cuentas)</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {formatCurrency(accountBalances.get(a.id) || 0, a.currency)}
                    </option>
                  ))}
                </select>
              </div>

              {selectedFormAccount && (
                <>
                  {formPair.needsParallel && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-muted">
                        Tasa aplicada (Bs./USDT)
                      </label>
                      <AmountInput
                        value={formRateInput}
                        onChange={(e) => setFormRateInput(e.target.value)}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm font-mono tabular-nums text-ink outline-none focus:border-accent"
                      />
                    </div>
                  )}
                  {formPair.needsBcv && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-ink-muted">
                        Tasa BCV (Bs./$ BCV)
                      </label>
                      <AmountInput
                        value={formBcvInput}
                        onChange={(e) => setFormBcvInput(e.target.value)}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm font-mono tabular-nums text-ink outline-none focus:border-accent"
                      />
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <label className="mb-1 block text-xs font-medium text-ink-muted">
                        Método de pago
                      </label>
                      <select
                        value={formMethodId}
                        onChange={(e) => {
                          setFormMethodId(e.target.value)
                          setFormFeeTouched(false)
                        }}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                      >
                        {formMethods.length === 0 && <option value="">Sin métodos</option>}
                        {formMethods.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-xs font-medium text-ink-muted">
                        Comisión ({selectedFormAccount.currency})
                      </label>
                      <AmountInput
                        value={formFee}
                        onChange={(e) => {
                          setFormFee(e.target.value)
                          setFormFeeTouched(true)
                        }}
                        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                      />
                    </div>
                  </div>
                  {formAccountAmount > 0 && (
                    <p className="rounded-xl bg-accent-soft px-3 py-2 text-xs text-ink">
                      {isReceivable
                        ? `Sale de ${selectedFormAccount.name}: ${formatCurrency(
                            formAccountAmount + (parseAmount(formFee) || 0),
                            selectedFormAccount.currency
                          )}`
                        : `Entra a ${selectedFormAccount.name}: ${formatCurrency(
                            formAccountAmount - (parseAmount(formFee) || 0),
                            selectedFormAccount.currency
                          )}`}
                    </p>
                  )}
                </>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">Nota (opcional)</label>
                <input
                  type="text"
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                />
              </div>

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
                  {submitting ? 'Guardando...' : isReceivable ? 'Guardar préstamo' : 'Guardar deuda'}
                </button>
              </div>
            </form>
          </div>
        </ModalShell>
      )}

      {/* Modal abonar / cobrar deuda */}
      {payDebt && (
        <ModalShell
          open={Boolean(payDebt)}
          onClose={() => setPayDebtId(null)}
          labelledBy="pay-debt-title"
          className="max-h-[92dvh] overflow-hidden sm:max-h-[90vh]"
        >
          <div className="hide-scrollbar min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 id="pay-debt-title" className="text-base font-bold text-ink">
                  {payDebt.direction === 'receivable' ? 'Registrar cobro' : 'Registrar abono'}
                </h3>
                <p className="mt-0.5 text-xs text-ink-subtle">
                  {payDebt.creditor} · restante{' '}
                  <Money
                    amount={debtStates.get(payDebt.id)?.remaining || 0}
                    currency={payDebt.currency}
                  />
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayDebtId(null)}
                aria-label="Cerrar"
                className="rounded-lg p-1.5 text-ink-subtle hover:bg-surface-subtle hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <MovementForm
              key={payDebt.id}
              mode={payDebt.direction === 'receivable' ? 'debt_collection' : 'debt_payment'}
              data={data}
              rate={rate}
              bcvRate={bcvRate}
              debt={payDebt}
              onCancel={() => setPayDebtId(null)}
              onSubmit={async (payload) => {
                const res = await actions.addMovement(payload)
                if (res.ok) setPayDebtId(null)
                return res
              }}
            />
          </div>
        </ModalShell>
      )}
    </div>
  )
}
