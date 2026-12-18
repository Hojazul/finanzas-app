import { useEffect, useMemo, useRef, useState } from 'react'
import { Calculator, Loader2, Tag, X } from 'lucide-react'
import AmountInput from './AmountInput'
import {
  formatCurrency,
  parseAmount,
  convertCurrency,
  formatInputNumber,
  todayISO,
} from '../lib/formatters'
import {
  calcFee,
  compatibleMethods,
  isMethodCompatible,
  round4,
  getDefaultExchangeMethod,
  getExchangeDefaultAccounts,
  getExchangeDefaultFee,
} from '../lib/fees'
import {
  CURRENCY_LABELS,
  CURRENCY_OPTIONS,
  MOVEMENT_TYPE_LABELS,
  sortAccountsForDisplay,
  uid,
} from '../lib/ledger/constants'
import {
  getAccountBalanceMap,
  getGoalStatesMap,
  getDebtStatesMap,
} from '../lib/ledger/selectors'

const SUBMIT_LABELS = {
  income: 'Guardar ingreso',
  expense: 'Guardar gasto',
  transfer: 'Registrar entre cuentas',
  exchange: 'Registrar cambio',
  debt_payment: 'Confirmar abono',
  debt_collection: 'Confirmar cobro',
  savings_deposit: 'Confirmar aporte',
  savings_withdrawal: 'Confirmar retiro',
}

const ACCOUNT_LABELS = {
  income: 'Cuenta donde entra',
  expense: 'Cuenta desde donde sale',
  transfer: 'Cuenta origen',
  exchange: 'Cuenta origen',
  debt_payment: 'Cuenta desde donde pagas',
  debt_collection: 'Cuenta donde recibes',
  savings_deposit: 'Sale de la cuenta',
  savings_withdrawal: 'Entra a la cuenta',
}

function amountToInput(value) {
  if (value === undefined || value === null || value === '') return ''
  const n = Number(value)
  if (!Number.isFinite(n)) return ''
  return formatInputNumber(round4(n))
}

function formatRateInput(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return ''
  return formatInputNumber(Number(n.toFixed(4)))
}

/**
 * Método por defecto según el tipo de movimiento.
 * En cambios con origen USDT se prefiere Billetera Binance (su comisión es la
 * que se descuenta del monto antes de convertir).
 */
function pickDefaultMethodId(methods, mode) {
  if (mode === 'exchange') {
    const wallet = methods.find((m) => m.kind === 'binance_wallet')
    if (wallet) return wallet.id
    // En el resto de cambios se prefiere un método sin comisión.
    const free = methods.find(
      (m) => m.fee_type === 'none' && (m.kind === 'bank_transfer' || m.kind === 'cash')
    )
    if (free) return free.id
  }
  return (methods.find((m) => m.kind === 'binance_pay') || methods[0])?.id || ''
}

export default function MovementForm({
  mode,
  data,
  rate,
  bcvRate,
  debt = null,
  goal = null,
  initial = {},
  onCancel,
  onSubmit,
  onAddCategory,
  submitLabel,
  allowInsufficientBalance = false,
}) {
  const activeAccounts = useMemo(
    () => sortAccountsForDisplay((data.accounts || []).filter((a) => !a.archived_at)),
    [data.accounts]
  )
  const paymentMethods = data.payment_methods || []
  const isSavingsMode =
    mode === 'savings_deposit' || mode === 'savings_withdrawal'

  // En aportes/retiros de ahorro la cuenta debe compartir la moneda del
  // apartado; de lo contrario el saldo se convierte y se distorsiona.
  const accountOptions = useMemo(() => {
    if (!isSavingsMode || !goal?.currency) return activeAccounts
    const same = activeAccounts.filter((a) => a.currency === goal.currency)
    return same.length > 0 ? same : activeAccounts
  }, [activeAccounts, isSavingsMode, goal?.currency])

  const resolveDefaultAccount = () => {
    if (initial.account_id && accountOptions.some((a) => a.id === initial.account_id)) {
      return initial.account_id
    }
    // Moneda dicha al dictar: se usa como pista para elegir la cuenta.
    // "$ BCV" es una tasa, así que se cobra/paga desde bolívares.
    const hinted = initial.amount_currency || initial.currency || null
    if (hinted) {
      const hintedCurrency = hinted === 'USD_BCV' ? 'VES' : hinted
      const same = accountOptions.filter((a) => a.currency === hintedCurrency)
      if (same.length === 1) return same[0].id
    }
    if (mode === 'income') {
      return (
        accountOptions.find((a) => a.currency === 'USDT')?.id ||
        accountOptions[0]?.id ||
        ''
      )
    }
    if (mode === 'expense') {
      return (
        accountOptions.find((a) => a.currency === 'VES')?.id ||
        accountOptions[0]?.id ||
        ''
      )
    }
    if (mode === 'exchange') {
      const defaults = getExchangeDefaultAccounts(accountOptions, 'USDT_VES')
      if (defaults.originId) return defaults.originId
      return accountOptions[0]?.id || ''
    }
    return accountOptions[0]?.id || ''
  }

  const [accountId, setAccountId] = useState(resolveDefaultAccount)
  const [targetAccountId, setTargetAccountId] = useState(() => {
    const originId =
      initial.account_id && accountOptions.some((a) => a.id === initial.account_id)
        ? initial.account_id
        : resolveDefaultAccount()
    const origin = accountOptions.find((a) => a.id === originId)
    if (initial.target_account_id && accountOptions.some((a) => a.id === initial.target_account_id)) {
      return initial.target_account_id
    }
    if (mode === 'exchange') {
      const direction = origin?.currency === 'USDT' ? 'USDT_VES' : 'VES_USDT'
      const defaults = getExchangeDefaultAccounts(accountOptions, direction)
      if (defaults.targetId && defaults.targetId !== originId) return defaults.targetId
      return (
        accountOptions.find(
          (a) => a.id !== originId && a.currency !== origin?.currency
        )?.id || ''
      )
    }
    if (mode === 'transfer' && origin) {
      return (
        accountOptions.find((a) => a.id !== originId && a.currency === origin.currency)?.id || ''
      )
    }
    return ''
  })
  const [amount, setAmount] = useState(() => {
    // Si el dictado trae una moneda distinta a la del campo de monto (por
    // ejemplo "30 dólares BCV" pagados desde bolívares), se convierte para
    // no guardar un número con la moneda equivocada.
    const saidCurrency = initial.amount_currency || initial.currency || null
    const rawAmount = Number(initial.amount)
    if (saidCurrency && Number.isFinite(rawAmount) && rawAmount > 0) {
      const accId =
        initial.account_id && accountOptions.some((a) => a.id === initial.account_id)
          ? initial.account_id
          : null
      const acc = accId ? accountOptions.find((a) => a.id === accId) : null
      const isSavings =
        mode === 'savings_deposit' || mode === 'savings_withdrawal'
      const fieldCurrency = isSavings ? goal?.currency : acc?.currency
      if (fieldCurrency && saidCurrency !== fieldCurrency) {
        const converted = convertCurrency(
          rawAmount,
          saidCurrency,
          fieldCurrency,
          Number(rate) > 0 ? Number(rate) : 1,
          Number(bcvRate) > 0 ? Number(bcvRate) : Number(rate) || 1
        )
        if (Number.isFinite(converted) && converted > 0) {
          return amountToInput(round4(converted))
        }
      }
    }
    return amountToInput(initial.amount)
  })
  const [categoryId, setCategoryId] = useState(initial.category_id || '')
  const [date, setDate] = useState(initial.date || todayISO())
  const [note, setNote] = useState(initial.note || '')
  const [replenish, setReplenish] = useState(
    initial.replenish ?? (mode === 'savings_withdrawal')
  )
  const [rateInput, setRateInput] = useState(() =>
    formatRateInput(initial.rate_used || rate || 1)
  )
  const [bcvInput, setBcvInput] = useState(() =>
    formatRateInput(initial.bcv_rate_used || bcvRate || rate || 1)
  )

  const account = accountOptions.find((a) => a.id === accountId) || null
  const target = accountOptions.find((a) => a.id === targetAccountId) || null
  const accountCurrency = account?.currency || 'USDT'
  const exchangeUsesMethod = mode === 'exchange' && accountCurrency === 'VES'
  const usesPaymentMethod =
    mode !== 'income' && mode !== 'transfer' && mode !== 'exchange'
      ? true
      : exchangeUsesMethod
  const methodsForAccount = useMemo(
    () => compatibleMethods(paymentMethods, accountCurrency),
    [paymentMethods, accountCurrency]
  )

  const initialMethod = (() => {
    if (!usesPaymentMethod) return ''
    if (initial.method_id) {
      const found = methodsForAccount.find((m) => m.id === initial.method_id)
      if (found) return found.id
    }
    if (mode === 'exchange') {
      return getDefaultExchangeMethod(paymentMethods, accountCurrency)?.id || ''
    }
    return pickDefaultMethodId(methodsForAccount, mode)
  })()

  const [methodId, setMethodId] = useState(initialMethod)
  const [feeTouched, setFeeTouched] = useState(
    initial.fee_amount !== undefined && initial.fee_amount !== null && initial.fee_amount !== ''
  )
  const [feeAmount, setFeeAmount] = useState(() => {
    if (initial.fee_amount !== undefined && initial.fee_amount !== null && initial.fee_amount !== '') {
      return amountToInput(initial.fee_amount)
    }
    if (mode === 'exchange') {
      return amountToInput(round4(getExchangeDefaultFee(account?.currency || 'USDT')))
    }
    return '0'
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showNewCat, setShowNewCat] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [creatingCat, setCreatingCat] = useState(false)
  const [calcOpen, setCalcOpen] = useState(false)
  const [calcAmount, setCalcAmount] = useState('')
  const [calcCurrency, setCalcCurrency] = useState('USD_BCV')
  const clientIdRef = useRef(uid())

  const conversionPair = (() => {
    let fromCur = null
    let toCur = null
    if (mode === 'exchange') {
      fromCur = account?.currency || null
      toCur = target?.currency || null
    } else if (
      (mode === 'debt_payment' || mode === 'debt_collection') &&
      debt &&
      account
    ) {
      fromCur = account.currency
      toCur = debt.currency
    } else if (
      (mode === 'savings_deposit' || mode === 'savings_withdrawal') &&
      goal &&
      account
    ) {
      fromCur = account.currency
      toCur = goal.currency
    }
    if (!fromCur || !toCur || fromCur === toCur) {
      return { needsParallel: false, needsBcv: false }
    }
    const curs = new Set([fromCur, toCur])
    return {
      needsParallel: curs.has('USDT'),
      needsBcv:
        curs.has('USD_BCV') && (curs.has('VES') || curs.has('USDT')),
    }
  })()

  // Ajustar método cuando cambia la cuenta/moneda
  useEffect(() => {
    if (!usesPaymentMethod) {
      setMethodId('')
      return
    }
    const list = compatibleMethods(paymentMethods, accountCurrency)
    if (!list.some((m) => m.id === methodId)) {
      setMethodId(
        mode === 'exchange'
          ? getDefaultExchangeMethod(paymentMethods, accountCurrency)?.id || ''
          : pickDefaultMethodId(list, mode)
      )
      setFeeTouched(false)
    }
  }, [accountCurrency, paymentMethods, methodId, mode, usesPaymentMethod])

  useEffect(() => {
    if (mode !== 'income' && mode !== 'expense') return
    const cats = (data.categories || []).filter((c) => c.type === mode && !c.is_system)
    if (!cats.some((c) => c.id === categoryId)) {
      setCategoryId(cats[0]?.id || '')
    }
  }, [mode, data.categories, categoryId])

  const rateValRaw = parseAmount(rateInput)
  const bcvValRaw = parseAmount(bcvInput)
  const effectiveRate = conversionPair.needsParallel
    ? Number.isFinite(rateValRaw) && rateValRaw > 0
      ? rateValRaw
      : Number(rate) > 0
      ? Number(rate)
      : 1
    : Number(rate) > 0
    ? Number(rate)
    : 1
  const effectiveBcv = conversionPair.needsBcv
    ? Number.isFinite(bcvValRaw) && bcvValRaw > 0
      ? bcvValRaw
      : Number(bcvRate) > 0
      ? Number(bcvRate)
      : effectiveRate
    : Number(bcvRate) > 0
    ? Number(bcvRate)
    : effectiveRate

  const amountNum = parseAmount(amount)
  const feeBase = useMemo(() => {
    if (!Number.isFinite(amountNum) || amountNum <= 0) return 0
    if ((mode === 'savings_deposit' || mode === 'savings_withdrawal') && goal && account) {
      return convertCurrency(amountNum, goal.currency, account.currency, effectiveRate, effectiveBcv)
    }
    return amountNum
  }, [amountNum, mode, goal, account, effectiveRate, effectiveBcv])

  useEffect(() => {
    // Los ingresos nunca generan comisión.
    if (mode === 'income') {
      setFeeAmount('0')
      return
    }
    if (mode === 'transfer') {
      if (!feeTouched) setFeeAmount('0')
      return
    }
    if (mode === 'exchange') {
      if (accountCurrency === 'USDT') {
        if (!feeTouched) {
          setFeeAmount(amountToInput(round4(getExchangeDefaultFee('USDT'))))
        }
        return
      }
      if (feeTouched) return
      const method = paymentMethods.find((m) => m.id === methodId)
      const calculated = calcFee(method, feeBase, accountCurrency)
      setFeeAmount(amountToInput(round4(calculated)))
      return
    }
    if (feeTouched) return
    const method = paymentMethods.find((m) => m.id === methodId)
    const calculated = calcFee(method, feeBase, accountCurrency)
    setFeeAmount(amountToInput(round4(calculated)))
  }, [feeTouched, methodId, feeBase, accountCurrency, paymentMethods, mode])

  const isDebtMode = mode === 'debt_payment' || mode === 'debt_collection'

  // `balances` se usa en el selector de cuentas de todos los modos, pero los
  // estados de metas y deudas solo se calculan para el modo que los necesita:
  // abrir el formulario no debe recorrer movimientos tres veces.
  const balances = useMemo(
    () => getAccountBalanceMap(data.accounts || [], data.movements || [], data.movement_legs || []),
    [data.accounts, data.movements, data.movement_legs]
  )
  const goalStates = useMemo(
    () =>
      isSavingsMode
        ? getGoalStatesMap(data.savings_goals || [], data.movements || [], data.movement_legs || [])
        : new Map(),
    [isSavingsMode, data.savings_goals, data.movements, data.movement_legs]
  )
  const debtStates = useMemo(
    () =>
      isDebtMode
        ? getDebtStatesMap(data.debts || [], data.movements || [])
        : new Map(),
    [isDebtMode, data.debts, data.movements]
  )

  const remainingDebt = debt
    ? (debtStates.get(debt.id)?.remaining ?? (Number(debt.total_amount) || 0))
    : 0
  const currentGoal = goal ? goalStates.get(goal.id)?.current ?? 0 : 0

  const handleAccountChange = (nextId) => {
    setAccountId(nextId)
    setError('')
    const nextAcc = activeAccounts.find((a) => a.id === nextId)
    if (mode === 'exchange' && nextAcc) {
      const nextDirection = nextAcc.currency === 'USDT' ? 'USDT_VES' : 'VES_USDT'
      const defaults = getExchangeDefaultAccounts(activeAccounts, nextDirection)
      let nextTargetId = defaults.targetId
      if (
        !nextTargetId ||
        nextTargetId === nextId ||
        activeAccounts.find((a) => a.id === nextTargetId)?.currency === nextAcc.currency
      ) {
        nextTargetId =
          activeAccounts.find((a) => a.id !== nextId && a.currency !== nextAcc.currency)?.id || ''
      }
      setTargetAccountId(nextTargetId)
      setFeeTouched(false)
      setMethodId(
        nextAcc.currency === 'VES'
          ? getDefaultExchangeMethod(paymentMethods, 'VES')?.id || ''
          : ''
      )
    } else if (mode === 'transfer' && nextAcc) {
      const candidate = activeAccounts.find(
        (a) => a.id !== nextId && a.currency === nextAcc.currency
      )
      if (!target || target.id === nextId || target.currency !== nextAcc.currency) {
        setTargetAccountId(candidate?.id || '')
      }
    }
  }

  const handleMethodChange = (nextId) => {
    setMethodId(nextId)
    setFeeTouched(false)
    setError('')
  }

  const buildDraft = () => {
    const result = { error: '', warning: '', lines: [], rows: [], payload: null }
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      result.error = 'Ingresa un monto válido'
      return result
    }
    if (!account) {
      result.error = 'Selecciona una cuenta'
      return result
    }

    let feeVal = 0
    if (mode !== 'income' && String(feeAmount).trim() !== '') {
      const parsedFee = parseAmount(feeAmount)
      if (!Number.isFinite(parsedFee) || parsedFee < 0) {
        result.error = 'La comisión debe ser un número mayor o igual a cero'
        return result
      }
      feeVal = parsedFee
    }

    if (
      conversionPair.needsParallel &&
      (!Number.isFinite(rateValRaw) || rateValRaw <= 0)
    ) {
      result.error = 'Ingresa una tasa válida (Bs./USDT) mayor que cero'
      return result
    }
    if (
      conversionPair.needsBcv &&
      (!Number.isFinite(bcvValRaw) || bcvValRaw <= 0)
    ) {
      result.error = 'Ingresa una tasa BCV válida (Bs./$ BCV) mayor que cero'
      return result
    }

    const method = usesPaymentMethod
      ? paymentMethods.find((m) => m.id === methodId) || null
      : null
    if (method && !isMethodCompatible(method, accountCurrency)) {
      result.error = `El método ${method.name} no corresponde a la moneda ${accountCurrency}`
      return result
    }

    const accBalance = balances.get(account.id) || 0
    const fmt = (value, currency) => formatCurrency(value, currency)

    // En el registro por voz de varios movimientos, el saldo puede llegar
    // después (por ejemplo, un cambio dictado al final). No bloquea la
    // preparación del borrador: se avisa y el guardado real valida.
    const reportBalanceIssue = (message) => {
      if (allowInsufficientBalance) {
        result.warning = `${message}. Se valida al guardar el lote.`
      } else {
        result.error = message
      }
    }

    const basePayload = {
      account_id: account.id,
      method_id: usesPaymentMethod ? methodId || null : null,
      fee_amount: round4(feeVal),
      fee_currency: account.currency,
      rate_used: effectiveRate,
      bcv_rate_used: effectiveBcv,
      date,
      note: note.trim(),
      client_id: clientIdRef.current,
    }

    switch (mode) {
      case 'income': {
        if (feeVal >= amountNum) {
          result.error = 'La comisión debe ser menor que el monto'
          return result
        }
        const net = round4(amountNum - feeVal)
        result.lines = [
          `Entra a ${account.name}: ${fmt(net, account.currency)}`,
          feeVal > 0 ? `Comisión: ${fmt(feeVal, account.currency)}` : null,
        ].filter(Boolean)
        result.payload = {
          ...basePayload,
          type: 'income',
          amount: round4(amountNum),
          currency: account.currency,
          category_id: categoryId || null,
        }
        break
      }
      case 'expense': {
        const total = round4(amountNum + feeVal)
        if (accBalance + 0.0001 < total) {
          reportBalanceIssue(`Saldo insuficiente en ${account.name}. Disponible: ${fmt(accBalance, account.currency)}`)
        }
        result.lines = [
          `Sale de ${account.name}: ${fmt(total, account.currency)}`,
          feeVal > 0
            ? `Incluye gasto ${fmt(amountNum, account.currency)} + comisión ${fmt(feeVal, account.currency)}`
            : null,
        ].filter(Boolean)
        result.payload = {
          ...basePayload,
          type: 'expense',
          amount: round4(amountNum),
          currency: account.currency,
          category_id: categoryId || null,
        }
        break
      }
      case 'transfer': {
        if (!target) {
          result.error = 'Selecciona una cuenta destino'
          return result
        }
        if (target.id === account.id) {
          result.error = 'Las cuentas deben ser distintas'
          return result
        }
        if (target.currency !== account.currency) {
          result.error = 'Para monedas distintas usa un cambio'
          return result
        }
        if (feeVal >= amountNum) {
          result.error = 'La comisión debe ser menor que el monto'
          return result
        }
        if (accBalance + 0.0001 < amountNum) {
          reportBalanceIssue(`Saldo insuficiente en ${account.name}. Disponible: ${fmt(accBalance, account.currency)}`)
        }
        const received = round4(amountNum - feeVal)
        result.lines = [
          `Sale de ${account.name}: ${fmt(amountNum, account.currency)}`,
          `Entra a ${target.name}: ${fmt(received, target.currency)}`,
          feeVal > 0 ? `Comisión: ${fmt(feeVal, account.currency)}` : null,
        ].filter(Boolean)
        result.payload = {
          ...basePayload,
          type: 'transfer',
          amount: round4(amountNum),
          currency: account.currency,
          target_account_id: target.id,
        }
        break
      }
      case 'exchange': {
        if (!target) {
          result.error = 'Selecciona una cuenta destino'
          return result
        }
        if (target.id === account.id) {
          result.error = 'Las cuentas deben ser distintas'
          return result
        }
        if (target.currency === account.currency) {
          result.error = 'Para la misma moneda usa "Entre cuentas"'
          return result
        }
        if (feeVal >= amountNum) {
          result.error = 'La comisión debe ser menor que el monto'
          return result
        }
        if (accBalance + 0.0001 < amountNum) {
          reportBalanceIssue(`Saldo insuficiente en ${account.name}. Disponible: ${fmt(accBalance, account.currency)}`)
        }
        const received = round4(
          convertCurrency(amountNum - feeVal, account.currency, target.currency, effectiveRate, effectiveBcv)
        )
        result.rows = [
          { label: 'Salen', value: fmt(amountNum, account.currency) },
          { label: 'Comisión', value: fmt(feeVal, account.currency) },
          {
            label: 'Recibes',
            value: fmt(received, target.currency),
            emphasis: true,
          },
        ]
        result.payload = {
          ...basePayload,
          type: 'exchange',
          amount: round4(amountNum),
          currency: account.currency,
          target_account_id: target.id,
        }
        break
      }
      case 'debt_payment':
      case 'debt_collection': {
        if (!debt) {
          result.error = 'Deuda requerida'
          return result
        }
        const isPayment = mode === 'debt_payment'
        if (isPayment && debt.direction !== 'payable') {
          result.error = 'Esta deuda es por cobrar; usa Registrar cobro'
          return result
        }
        if (!isPayment && debt.direction !== 'receivable') {
          result.error = 'Esta deuda es por pagar; usa Registrar abono'
          return result
        }
        if (!isPayment && feeVal >= amountNum) {
          result.error = 'La comisión debe ser menor que el monto cobrado'
          return result
        }
        const applied = round4(
          convertCurrency(amountNum, account.currency, debt.currency, effectiveRate, effectiveBcv)
        )
        if (applied > remainingDebt + 0.005) {
          result.error = `Supera lo que resta por ${isPayment ? 'pagar' : 'cobrar'} (${fmt(remainingDebt, debt.currency)})`
          return result
        }
        const debitOrCredit = isPayment ? amountNum + feeVal : amountNum - feeVal
        if (isPayment && accBalance + 0.0001 < debitOrCredit) {
          reportBalanceIssue(`Saldo insuficiente en ${account.name}. Disponible: ${fmt(accBalance, account.currency)}`)
        }
        result.lines = [
          `Aplicado a deuda: ${fmt(applied, debt.currency)}`,
          isPayment
            ? `Sale de ${account.name}: ${fmt(debitOrCredit, account.currency)}`
            : `Entra a ${account.name}: ${fmt(debitOrCredit, account.currency)}`,
          feeVal > 0 ? `Comisión: ${fmt(feeVal, account.currency)}` : null,
          `Restante después: ${fmt(Math.max(0, remainingDebt - applied), debt.currency)}`,
        ].filter(Boolean)
        result.payload = {
          ...basePayload,
          type: mode,
          amount: round4(amountNum),
          currency: account.currency,
          debt_id: debt.id,
        }
        break
      }
      case 'savings_deposit':
      case 'savings_withdrawal': {
        if (!goal) {
          result.error = 'Apartado de ahorro requerido'
          return result
        }
        const converted = round4(
          convertCurrency(amountNum, goal.currency, account.currency, effectiveRate, effectiveBcv)
        )
        if (mode === 'savings_deposit') {
          const debit = round4(converted + feeVal)
          if (accBalance + 0.0001 < debit) {
            reportBalanceIssue(`Saldo insuficiente en ${account.name}. Disponible: ${fmt(accBalance, account.currency)}`)
          }
          // Aportar por encima de la meta no es un error: se avisa para que
          // no sorprenda el saldo extra al revisar el apartado.
          const goalTarget = Number(goal.target_amount) || 0
          if (
            goal.kind === 'goal' &&
            goalTarget > 0 &&
            currentGoal + amountNum > goalTarget + 0.005
          ) {
            const excess = round4(currentGoal + amountNum - goalTarget)
            const notice = `Este aporte supera la meta por ${fmt(excess, goal.currency)}; el apartado quedará por encima del objetivo.`
            result.warning = result.warning ? `${result.warning} ${notice}` : notice
          }
          result.lines = [
            `Sale de ${account.name}: ${fmt(debit, account.currency)}`,
            `Entra a ${goal.name}: ${fmt(amountNum, goal.currency)}`,
            feeVal > 0 ? `Comisión: ${fmt(feeVal, account.currency)}` : null,
          ].filter(Boolean)
        } else {
          if (amountNum > currentGoal + 0.005) {
            result.error = `No puedes retirar más de lo ahorrado (${fmt(currentGoal, goal.currency)})`
            return result
          }
          if (converted <= feeVal) {
            result.error = 'La comisión debe ser menor que el monto del retiro'
            return result
          }
          const credit = round4(converted - feeVal)
          result.lines = [
            `Sale de ${goal.name}: ${fmt(amountNum, goal.currency)}`,
            `Entra a ${account.name}: ${fmt(credit, account.currency)}`,
            feeVal > 0 ? `Comisión: ${fmt(feeVal, account.currency)}` : null,
          ].filter(Boolean)
        }
        result.payload = {
          ...basePayload,
          type: mode,
          amount: round4(amountNum),
          currency: goal.currency,
          savings_goal_id: goal.id,
          replenish: mode === 'savings_withdrawal' ? Boolean(replenish) : false,
        }
        break
      }
      default:
        result.error = 'Tipo de movimiento no soportado en este formulario'
    }
    return result
  }

  const draft = buildDraft()

  const amountCurrency = isSavingsMode
    ? goal?.currency || 'USDT'
    : accountCurrency

  // En USDT no hace falta convertir: se oculta la calculadora para no
  // añadir ruido al monto.
  const showCalculator = mode !== 'exchange' && amountCurrency !== 'USDT'

  useEffect(() => {
    if (!showCalculator && calcOpen) setCalcOpen(false)
  }, [showCalculator, calcOpen])

  // Si el dictado trae una moneda distinta a la de la cuenta, se muestra una
  // referencia ("≈ 30 $ BCV") para que el monto convertido no confunda.
  const saidCurrency = initial.amount_currency || null
  const amountConversionNote =
    saidCurrency && saidCurrency !== amountCurrency && Number(initial.amount) > 0
      ? { from: saidCurrency, value: Number(initial.amount) }
      : null

  const getDefaultCalcCurrency = () => {
    let preferred = null
    if (
      (mode === 'debt_payment' || mode === 'debt_collection') &&
      debt &&
      debt.currency !== amountCurrency
    ) {
      preferred = debt.currency
    } else if (
      isSavingsMode &&
      account?.currency &&
      account.currency !== amountCurrency
    ) {
      preferred = account.currency
    } else if (mode === 'exchange' && target?.currency && target.currency !== amountCurrency) {
      preferred = target.currency
    }
    if (preferred) return preferred
    if (amountCurrency === 'VES') return 'USD_BCV'
    return 'VES'
  }

  const openCalculator = () => {
    if (!showCalculator) return
    if (calcOpen) {
      setCalcOpen(false)
      return
    }
    setCalcCurrency(getDefaultCalcCurrency())
    setCalcAmount('')
    setCalcOpen(true)
  }

  const calcParsed = parseAmount(calcAmount)
  const calcValid = Number.isFinite(calcParsed) && calcParsed > 0
  const calcConverted = calcValid
    ? round4(
        convertCurrency(
          calcParsed,
          calcCurrency,
          amountCurrency,
          effectiveRate,
          effectiveBcv
        )
      )
    : 0

  const applyCalculator = () => {
    if (!calcValid) return
    setAmount(amountToInput(calcConverted))
    setError('')
    setCalcOpen(false)
  }

  const handlePayAll = () => {
    if (!debt || !account) return
    const max = convertCurrency(
      remainingDebt,
      debt.currency,
      account.currency,
      effectiveRate,
      effectiveBcv
    )
    setAmount(amountToInput(round4(max)))
    setError('')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (busy) return
    const result = buildDraft()
    if (result.error) {
      setError(result.error)
      return
    }
    setError('')
    setBusy(true)
    try {
      const res = await onSubmit(result.payload)
      if (res && res.ok === false) {
        setError(res.error || 'No se pudo guardar el movimiento')
      }
    } catch (err) {
      setError(err?.message || 'No se pudo guardar el movimiento')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateCategory = async (e) => {
    e.preventDefault()
    if (!newCatName.trim() || creatingCat || !onAddCategory) return
    const existing = (data.categories || []).find(
      (c) =>
        c.type === mode &&
        String(c.name || '').trim().toLowerCase() === newCatName.trim().toLowerCase()
    )
    if (existing) {
      setCategoryId(existing.id)
      setNewCatName('')
      setShowNewCat(false)
      setError('Esa categoría ya existe; se seleccionó automáticamente.')
      return
    }
    setCreatingCat(true)
    try {
      const res = await onAddCategory({
        name: newCatName.trim(),
        type: mode,
        color: mode === 'income' ? '#067647' : '#b54708',
      })
      if (res?.ok && res.data?.id) {
        setCategoryId(res.data.id)
        setNewCatName('')
        setShowNewCat(false)
      }
    } finally {
      setCreatingCat(false)
    }
  }

  if (activeAccounts.length === 0) {
    return (
      <div className="space-y-4">
        <p className="rounded-xl bg-warning-soft px-3 py-2.5 text-xs text-warning">
          No tienes cuentas activas. Crea una desde Resumen → Gestionar cuentas.
        </p>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="w-full rounded-xl border border-border bg-surface-subtle py-2.5 text-sm font-medium text-ink"
          >
            Cerrar
          </button>
        )}
      </div>
    )
  }

  const categories = (() => {
    if (mode !== 'income' && mode !== 'expense') return []
    const raw = (data.categories || []).filter((c) => c.type === mode && !c.is_system)
    const seen = new Set()
    return raw.filter((c) => {
      const key = String(c.name || '').trim().toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  })()

  const targetOptions =
    mode === 'exchange'
      ? activeAccounts.filter((a) => a.id !== accountId && a.currency !== accountCurrency)
      : mode === 'transfer'
      ? activeAccounts.filter((a) => a.id !== accountId && a.currency === accountCurrency)
      : []

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        // Enter en un campo de texto no debe enviar el formulario por accidente.
        if (e.key === 'Enter' && e.target?.tagName !== 'TEXTAREA') {
          e.preventDefault()
        }
      }}
      className="space-y-3.5"
    >
      <div>
        <label className="mb-1 block text-xs font-medium text-ink-muted">
          {ACCOUNT_LABELS[mode] || 'Cuenta'}
        </label>
        <select
          value={accountId}
          onChange={(e) => handleAccountChange(e.target.value)}
          className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
        >
          {accountOptions.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {formatCurrency(balances.get(a.id) || 0, a.currency)}
            </option>
          ))}
        </select>
      </div>

      {(mode === 'transfer' || mode === 'exchange') && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            Cuenta destino
          </label>
          <select
            value={targetAccountId}
            onChange={(e) => {
              setTargetAccountId(e.target.value)
              setError('')
            }}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
          >
            {targetOptions.length === 0 && (
              <option value="">
                {mode === 'exchange'
                  ? `Sin cuentas en moneda distinta a ${accountCurrency}`
                  : `Sin otra cuenta en ${accountCurrency}`}
              </option>
            )}
            {targetOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {formatCurrency(balances.get(a.id) || 0, a.currency)}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className={`grid gap-2.5 ${usesPaymentMethod ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <div className="min-w-0">
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-ink-muted">
              Monto ({CURRENCY_LABELS[amountCurrency]})
            </label>
            {showCalculator && (
              <button
                type="button"
                onClick={openCalculator}
                aria-label="Calcular desde otra moneda"
                aria-expanded={calcOpen}
                title="Calcular desde otra moneda"
                className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  calcOpen
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-subtle hover:bg-surface-subtle hover:text-accent'
                }`}
              >
                <Calculator className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <AmountInput
            required
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value)
              setError('')
            }}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
          />
          {amountConversionNote && (
            <p className="mt-1 text-[11px] text-ink-subtle">
              Dijiste{' '}
              <strong className="text-ink">
                {formatInputNumber(amountConversionNote.value)}{' '}
                {CURRENCY_LABELS[amountConversionNote.from]}
              </strong>{' '}
              ≈ {formatCurrency(parseAmount(amount) || 0, amountCurrency)} al
              tipo de cambio actual.
            </p>
          )}
        </div>
        {usesPaymentMethod && (
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-ink-muted">
              Método de pago
            </label>
            <select
              value={methodId}
              onChange={(e) => handleMethodChange(e.target.value)}
              className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            >
              {methodsForAccount.length === 0 && <option value="">Sin métodos</option>}
              {methodsForAccount.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {showCalculator && calcOpen && (
        <div className="space-y-2.5 rounded-xl border border-border bg-surface-subtle/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Calculator className="h-3.5 w-3.5 text-accent" />
              Calculadora
            </p>
            <button
              type="button"
              onClick={() => setCalcOpen(false)}
              className="text-[11px] font-medium text-ink-subtle hover:text-ink"
            >
              Cerrar
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0">
              <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                Cantidad en {CURRENCY_LABELS[calcCurrency]}
              </label>
              <AmountInput
                value={calcAmount}
                onChange={(e) => setCalcAmount(e.target.value)}
                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                Desde moneda
              </label>
              <select
                value={calcCurrency}
                onChange={(e) => setCalcCurrency(e.target.value)}
                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
              >
                {CURRENCY_OPTIONS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="rounded-lg bg-surface px-2.5 py-2 text-xs text-ink">
            {calcValid ? (
              <>
                {formatCurrency(calcParsed, calcCurrency)} ={' '}
                <strong className="tabular-nums">
                  {formatCurrency(calcConverted, amountCurrency)}
                </strong>
              </>
            ) : (
              <span className="text-ink-subtle">
                Escribe una cantidad para convertir a {CURRENCY_LABELS[amountCurrency]}.
              </span>
            )}
          </p>
          <p className="text-[10px] text-ink-subtle">
            Usa las tasas actuales: Bs./USDT {formatCurrency(effectiveRate, 'VES').replace('Bs. ', '')} ·
            BCV {formatCurrency(effectiveBcv, 'VES').replace('Bs. ', '')}. Al aplicar solo completa el
            monto; puedes editarlo después.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!calcValid}
              onClick={applyCalculator}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              Aplicar monto
            </button>
            <button
              type="button"
              onClick={() => setCalcOpen(false)}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {(mode === 'debt_payment' || mode === 'debt_collection') && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-ink-subtle">
          <span>
            Restante: <strong className="text-ink">{formatCurrency(remainingDebt, debt?.currency)}</strong>
          </span>
          <button
            type="button"
            onClick={handlePayAll}
            className="rounded-lg border border-border bg-surface-subtle px-2.5 py-1 text-[11px] font-medium text-ink hover:border-border-strong"
          >
            {mode === 'debt_payment' ? 'Pagar todo' : 'Cobrar todo'}
          </button>
        </div>
      )}

      {conversionPair.needsParallel && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            Tasa aplicada (Bs./USDT)
          </label>
          <AmountInput
            value={rateInput}
            onChange={(e) => {
              setRateInput(e.target.value)
              setError('')
            }}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm font-mono tabular-nums text-ink outline-none focus:border-accent"
          />
        </div>
      )}

      {conversionPair.needsBcv && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            Tasa BCV (Bs./$ BCV)
          </label>
          <AmountInput
            value={bcvInput}
            onChange={(e) => {
              setBcvInput(e.target.value)
              setError('')
            }}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm font-mono tabular-nums text-ink outline-none focus:border-accent"
          />
        </div>
      )}

      {conversionPair.needsParallel && conversionPair.needsBcv && (
        <p className="text-[11px] text-ink-subtle">
          Se usan ambas tasas para convertir entre USDT y $ BCV vía bolívares.
        </p>
      )}

      <div className={`grid gap-2.5 ${mode === 'income' ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {mode !== 'income' && (
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-ink-muted">
              {mode === 'transfer'
                ? 'Comisión (opcional)'
                : `Comisión (${CURRENCY_LABELS[accountCurrency]})`}
            </label>
            <AmountInput
              value={feeAmount}
              onChange={(e) => {
                setFeeAmount(e.target.value)
                setFeeTouched(true)
                setError('')
              }}
              className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
            />
          </div>
        )}
        <div className="min-w-0">
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            Fecha
          </label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
          />
        </div>
      </div>

      {(mode === 'income' || mode === 'expense') && (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs font-medium text-ink-muted">Categoría</label>
            {onAddCategory && (
              <button
                type="button"
                onClick={() => {
                  setShowNewCat((v) => !v)
                  setNewCatName('')
                  setError('')
                }}
                aria-expanded={showNewCat}
                className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                <Tag className="h-3 w-3" /> {showNewCat ? 'Cerrar' : 'Nueva categoría'}
              </button>
            )}
          </div>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {showNewCat && onAddCategory && (
            <div className="mt-1.5 rounded-xl border border-border bg-surface-subtle p-2">
              <label
                htmlFor="new-category-name"
                className="mb-1 block text-[11px] font-medium text-ink-muted"
              >
                Nombre de la categoría
              </label>
              <div className="flex gap-1.5">
                <input
                  id="new-category-name"
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                />
                <button
                  type="button"
                  disabled={creatingCat}
                  onClick={handleCreateCategory}
                  className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                >
                  {creatingCat ? '...' : 'Crear'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowNewCat(false)
                    setNewCatName('')
                    setError('')
                  }}
                  aria-label="Cancelar nueva categoría"
                  className="inline-flex items-center justify-center rounded-lg border border-border bg-surface px-2 py-1.5 text-ink-muted hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {mode === 'savings_withdrawal' && (
        <label className="flex items-start gap-2 text-xs text-ink-muted">
          <input
            type="checkbox"
            checked={replenish}
            onChange={(e) => setReplenish(e.target.checked)}
            className="mt-0.5 rounded border-border-strong accent-accent"
          />
          <span>Marcar como &quot;pendiente por reponer&quot;</span>
        </label>
      )}

      <div>
        <label className="mb-1 block text-xs font-medium text-ink-muted">Nota (opcional)</label>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
        />
      </div>

      {draft.rows.length > 0 && (
        <div className="space-y-1.5 rounded-xl bg-accent-soft px-3 py-2.5 text-xs text-ink">
          {draft.rows.map((row, idx) => (
            <div
              key={idx}
              className={`flex items-baseline justify-between gap-3 ${
                row.emphasis ? 'border-t border-accent/20 pt-1.5' : ''
              }`}
            >
              <span className="shrink-0 text-ink-muted">{row.label}</span>
              <span
                className={`text-right tabular-nums ${
                  row.emphasis ? 'font-semibold text-ink' : 'font-medium text-ink'
                }`}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {draft.lines.length > 0 && (
        <div className="space-y-1 rounded-xl bg-accent-soft px-3 py-2.5 text-xs text-ink">
          {draft.lines.map((line, idx) => (
            <p key={idx}>{line}</p>
          ))}
        </div>
      )}

      {draft.warning && !draft.error && (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-[11px] font-medium text-warning">
          {draft.warning}
        </p>
      )}

      {error && (
        <p className="rounded-xl bg-negative-soft px-3 py-2 text-xs font-medium text-negative">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="w-1/3 rounded-xl border border-border bg-surface-subtle py-2.5 text-sm font-medium text-ink hover:border-border-strong disabled:opacity-50"
          >
            Cancelar
          </button>
        )}
        <button
          type="submit"
          disabled={busy}
          className={`press inline-flex items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 ${
            onCancel ? 'w-2/3' : 'w-full'
          }`}
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy
            ? 'Guardando...'
            : submitLabel || SUBMIT_LABELS[mode] || `Registrar ${MOVEMENT_TYPE_LABELS[mode] || 'movimiento'}`}
        </button>
      </div>
    </form>
  )
}
