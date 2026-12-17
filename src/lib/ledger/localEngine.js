import { convertCurrency, toUSDT, todayISO } from '../formatters.js'
import { round4 } from '../fees.js'
import {
  CURRENCIES,
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  DEFAULT_PAYMENT_METHODS,
  LOCAL_KEY_V1,
  LOCAL_KEY_V1_BACKUP,
  LOCAL_KEY_V2,
  MOVEMENT_TYPES,
  SYSTEM_FEE_CATEGORY,
  uid,
} from './constants.js'
import { getAccountBalanceMap, getGoalStatesMap, getDebtStatesMap } from './selectors.js'

const num = (v) => Number(v) || 0

let memoryStore = null

function getStorage() {
  if (typeof localStorage !== 'undefined') return localStorage
  return null
}

function nowISO() {
  return new Date().toISOString()
}

function makeDefaultState() {
  const now = nowISO()
  const accounts = DEFAULT_ACCOUNTS.map((a) => ({
    id: uid(),
    user_id: null,
    name: a.name,
    currency: a.currency,
    opening_balance: 0,
    opening_date: todayISO(),
    archived_at: null,
    created_at: now,
  }))
  const categories = [
    ...DEFAULT_CATEGORIES,
    SYSTEM_FEE_CATEGORY,
  ].map((c) => ({
    id: uid(),
    user_id: null,
    name: c.name,
    type: c.type,
    color: c.color,
    is_system: Boolean(c.is_system),
    created_at: now,
  }))
  const payment_methods = DEFAULT_PAYMENT_METHODS.map((m) => ({
    ...m,
    id: uid(),
    user_id: null,
    created_at: now,
  }))
  return {
    accounts,
    categories,
    payment_methods,
    movements: [],
    movement_legs: [],
    debts: [],
    savings_goals: [],
  }
}

function normalizeState(state) {
  const base = makeDefaultState()
  const merged = {
    ...base,
    ...(state || {}),
  }
  merged.accounts = Array.isArray(merged.accounts) ? merged.accounts : base.accounts
  merged.categories = Array.isArray(merged.categories) ? merged.categories : base.categories
  merged.payment_methods = Array.isArray(merged.payment_methods)
    ? merged.payment_methods
    : base.payment_methods
  merged.movements = Array.isArray(merged.movements) ? merged.movements : []
  merged.movement_legs = Array.isArray(merged.movement_legs) ? merged.movement_legs : []
  merged.debts = Array.isArray(merged.debts) ? merged.debts : []
  merged.savings_goals = Array.isArray(merged.savings_goals) ? merged.savings_goals : []
  return merged
}

function migrateV1(old) {
  const state = normalizeState({
    accounts: [],
    categories: [],
    payment_methods: DEFAULT_PAYMENT_METHODS.map((m) => ({
      ...m,
      id: uid(),
      user_id: null,
      created_at: nowISO(),
    })),
    movements: [],
    movement_legs: [],
    debts: [],
    savings_goals: [],
  })

  const oldAccounts = Array.isArray(old.accounts) ? old.accounts : []
  const now = nowISO()

  // Categorías
  const oldCategories = Array.isArray(old.categories) ? old.categories : []
  state.categories = oldCategories.map((c) => ({
    id: c.id || uid(),
    user_id: c.user_id || null,
    name: c.name,
    type: c.type,
    color: c.color || '#10b981',
    is_system: Boolean(c.is_system),
    created_at: c.created_at || now,
  }))
  if (!state.categories.some((c) => c.type === 'expense' && c.name === SYSTEM_FEE_CATEGORY.name)) {
    state.categories.push({
      id: uid(),
      user_id: null,
      name: SYSTEM_FEE_CATEGORY.name,
      type: SYSTEM_FEE_CATEGORY.type,
      color: SYSTEM_FEE_CATEGORY.color,
      is_system: true,
      created_at: now,
    })
  }
  // Dedupe visual (mismo type:name) conservando el primero
  const seenCats = new Set()
  state.categories = state.categories.filter((c) => {
    const key = `${c.type}:${c.name}`
    if (seenCats.has(key)) return false
    seenCats.add(key)
    return true
  })

  // Cuentas
  const sourceAccounts = oldAccounts.length
    ? oldAccounts
    : DEFAULT_ACCOUNTS.map((a, i) => ({
        id: `legacy-acc-${i}`,
        name: a.name,
        currency: a.currency,
        balance: 0,
        created_at: now,
      }))
  state.accounts = sourceAccounts.map((a) => ({
    id: a.id || uid(),
    user_id: a.user_id || null,
    name: a.name,
    currency: a.currency,
    opening_balance: 0,
    opening_date: (a.created_at || now).slice(0, 10),
    archived_at: null,
    created_at: a.created_at || now,
  }))
  const accById = new Map(state.accounts.map((a) => [a.id, a]))

  // Deudas y metas metadata
  const oldDebts = Array.isArray(old.debts) ? old.debts : []
  const oldGoals = Array.isArray(old.savings_goals) ? old.savings_goals : []
  const oldDebtById = new Map(oldDebts.map((d) => [d.id, d]))
  const oldGoalById = new Map(oldGoals.map((g) => [g.id, g]))

  state.debts = oldDebts.map((d) => ({
    id: d.id || uid(),
    user_id: d.user_id || null,
    client_id: null,
    direction: d.direction || 'payable',
    creditor: d.creditor || '',
    description: d.description || '',
    total_amount: num(d.total_amount),
    currency: d.currency || 'USDT',
    due_date: d.due_date || null,
    archived_at: null,
    created_at: d.created_at || now,
  }))
  state.savings_goals = oldGoals.map((g) => ({
    id: g.id || uid(),
    user_id: g.user_id || null,
    client_id: null,
    name: g.name || '',
    kind: g.kind || 'fund',
    target_amount: g.target_amount ?? null,
    currency: g.currency || 'USDT',
    archived_at: null,
    created_at: g.created_at || now,
  }))

  const addMovement = (movement, legs) => {
    state.movements.push(movement)
    for (const leg of legs) state.movement_legs.push(leg)
  }
  const makeLeg = (movement_id, owner, delta, currency, rate, bcv) => {
    const d = round4(delta)
    const rateUsed = Number(rate) > 0 ? Number(rate) : 1
    const bcvUsed = Number(bcv) > 0 ? Number(bcv) : rateUsed
    return {
      id: uid(),
      user_id: null,
      movement_id,
      account_id: owner.account_id || null,
      savings_goal_id: owner.savings_goal_id || null,
      delta: d,
      currency,
      delta_usdt: round4(
        (d < 0 ? -1 : 1) * toUSDT(Math.abs(d), currency, rateUsed, bcvUsed)
      ),
      created_at: now,
    }
  }

  // 1) Movimientos legacy
  const oldTransactions = Array.isArray(old.transactions) ? old.transactions : []
  for (const t of oldTransactions) {
    const r = Number(t.rate_used) > 0 ? Number(t.rate_used) : 1
    const bcv = r
    const amount = round4(Math.max(num(t.amount), 0.0001))
    const id = t.id || uid()
    const created = t.created_at || now
    const date = t.date || todayISO()
    const legs = []

    if (t.type === 'income' || t.type === 'expense') {
      const sign = t.type === 'income' ? 1 : -1
      const movement = {
        id,
        user_id: t.user_id || null,
        client_id: null,
        type: t.type,
        status: 'posted',
        date,
        amount,
        currency: t.currency,
        fee_amount: 0,
        fee_currency: null,
        method_id: null,
        method_name: 'Legado',
        category_id: t.category_id || null,
        debt_id: null,
        debt_amount: null,
        savings_goal_id: null,
        replenish_delta: 0,
        rate_used: r,
        bcv_rate_used: bcv,
        amount_usdt: round4(num(t.amount_usdt) || toUSDT(amount, t.currency, r, bcv)),
        fee_usdt: 0,
        note: t.note || '',
        voided_at: null,
        void_reason: null,
        created_at: created,
      }
      const acc = t.account_id ? accById.get(t.account_id) : null
      if (acc) {
        const converted = convertCurrency(amount, t.currency, acc.currency, r, bcv)
        legs.push(
          makeLeg(
            id,
            { account_id: acc.id },
            sign * converted,
            acc.currency,
            r,
            bcv
          )
        )
      }
      addMovement(movement, legs)
    } else if (t.type === 'exchange') {
      const originAcc = t.account_id ? accById.get(t.account_id) : null
      const targetAcc = t.target_account_id ? accById.get(t.target_account_id) : null
      let fee = 0
      if (targetAcc && t.target_amount != null) {
        const netOrigin = convertCurrency(
          num(t.target_amount),
          targetAcc.currency,
          t.currency,
          r,
          bcv
        )
        fee = round4(Math.max(0, amount - netOrigin))
      }
      const movement = {
        id,
        user_id: t.user_id || null,
        client_id: null,
        type: 'exchange',
        status: 'posted',
        date,
        amount,
        currency: t.currency,
        fee_amount: fee,
        fee_currency: fee > 0 ? t.currency : null,
        method_id: null,
        method_name: 'Legado',
        category_id: null,
        debt_id: null,
        debt_amount: null,
        savings_goal_id: null,
        replenish_delta: 0,
        rate_used: r,
        bcv_rate_used: bcv,
        amount_usdt: round4(num(t.amount_usdt) || toUSDT(amount, t.currency, r, bcv)),
        fee_usdt: round4(toUSDT(fee, t.currency, r, bcv)),
        note: t.note || '',
        voided_at: null,
        void_reason: null,
        created_at: created,
      }
      if (originAcc) {
        legs.push(
          makeLeg(
            id,
            { account_id: originAcc.id },
            -amount,
            originAcc.currency,
            r,
            bcv
          )
        )
      }
      if (targetAcc && t.target_amount != null && num(t.target_amount) > 0) {
        legs.push(
          makeLeg(
            id,
            { account_id: targetAcc.id },
            num(t.target_amount),
            targetAcc.currency,
            r,
            bcv
          )
        )
      }
      addMovement(movement, legs)
    }
  }

  // 2) Pagos de deuda legacy
  const oldPayments = Array.isArray(old.debt_payments) ? old.debt_payments : []
  for (const p of oldPayments) {
    const debt = oldDebtById.get(p.debt_id)
    if (!debt) continue
    const r = Number(p.rate_used) > 0 ? Number(p.rate_used) : 1
    const bcv = r
    const id = p.id || uid()
    const amount = round4(Math.max(num(p.amount), 0.0001))
    const direction = debt.direction || 'payable'
    const sign = direction === 'receivable' ? 1 : -1
    const movement = {
      id,
      user_id: p.user_id || null,
      client_id: null,
      type: direction === 'receivable' ? 'debt_collection' : 'debt_payment',
      status: 'posted',
      date: p.paid_at || todayISO(),
      amount,
      currency: p.currency || debt.currency || 'USDT',
      fee_amount: 0,
      fee_currency: null,
      method_id: null,
      method_name: 'Legado',
      category_id: null,
      debt_id: debt.id,
      debt_amount: round4(num(p.amount_in_debt_currency) || amount),
      savings_goal_id: null,
      replenish_delta: 0,
      rate_used: r,
      bcv_rate_used: bcv,
      amount_usdt:
        p.currency === 'USD_BCV' ? 0 : round4(toUSDT(amount, p.currency || debt.currency, r, bcv)),
      fee_usdt: 0,
      note: p.note || '',
      voided_at: null,
      void_reason: null,
      created_at: p.created_at || now,
    }
    const legs = []
    const acc = p.account_id ? accById.get(p.account_id) : null
    if (acc) {
      const converted = convertCurrency(amount, movement.currency, acc.currency, r, bcv)
      legs.push(makeLeg(id, { account_id: acc.id }, sign * converted, acc.currency, r, bcv))
    }
    addMovement(movement, legs)
  }

  // 3) Préstamos otorgados con salida de cuenta
  for (const d of oldDebts) {
    if (
      (d.direction || 'payable') === 'receivable' &&
      d.source_account_id &&
      num(d.source_amount) > 0.0001
    ) {
      const acc = accById.get(d.source_account_id)
      if (!acc) continue
      const id = uid()
      const amount = round4(num(d.source_amount))
      const movement = {
        id,
        user_id: d.user_id || null,
        client_id: null,
        type: 'debt_loan',
        status: 'posted',
        date: (d.created_at || now).slice(0, 10),
        amount,
        currency: acc.currency,
        fee_amount: 0,
        fee_currency: null,
        method_id: null,
        method_name: 'Legado',
        category_id: null,
        debt_id: d.id,
        debt_amount: null,
        savings_goal_id: null,
        replenish_delta: 0,
        rate_used: 1,
        bcv_rate_used: 1,
        amount_usdt: acc.currency === 'USDT' ? amount : 0,
        fee_usdt: 0,
        note: 'Préstamo migrado',
        voided_at: null,
        void_reason: null,
        created_at: d.created_at || now,
      }
      addMovement(movement, [
        makeLeg(
          id,
          { account_id: acc.id },
          -amount,
          acc.currency,
          1,
          1
        ),
      ])
    }
  }

  // 4) Conciliación de deudas
  const paidByDebt = new Map()
  for (const m of state.movements) {
    if (m.debt_id && (m.type === 'debt_payment' || m.type === 'debt_collection')) {
      paidByDebt.set(m.debt_id, (paidByDebt.get(m.debt_id) || 0) + num(m.debt_amount))
    }
  }
  for (const d of oldDebts) {
    const derived = paidByDebt.get(d.id) || 0
    const oldPaid = num(d.paid_amount)
    const diff = round4(oldPaid - derived)
    if (diff > 0.005) {
      const id = uid()
      addMovement(
        {
          id,
          user_id: d.user_id || null,
          client_id: null,
          type: (d.direction || 'payable') === 'receivable' ? 'debt_collection' : 'debt_payment',
          status: 'posted',
          date: (d.created_at || now).slice(0, 10),
          amount: diff,
          currency: d.currency || 'USDT',
          fee_amount: 0,
          fee_currency: null,
          method_id: null,
          method_name: 'Migración',
          category_id: null,
          debt_id: d.id,
          debt_amount: diff,
          savings_goal_id: null,
          replenish_delta: 0,
          rate_used: 1,
          bcv_rate_used: 1,
          amount_usdt: 0,
          fee_usdt: 0,
          note: 'Saldo pagado migrado sin detalle',
          voided_at: null,
          void_reason: null,
          created_at: now,
        },
        []
      )
    }
  }

  // 5) Movimientos de ahorro legacy
  const oldSavingsMoves = Array.isArray(old.savings_movements) ? old.savings_movements : []
  for (const m of oldSavingsMoves) {
    const goal = oldGoalById.get(m.goal_id)
    if (!goal) continue
    const id = m.id || uid()
    const amount = round4(Math.max(num(m.amount), 0.0001))
    const isDeposit = m.type === 'deposit'
    let replenishDelta = num(m.replenish_delta)
    if (!isDeposit && m.mark_replenish && replenishDelta === 0) replenishDelta = amount
    const movement = {
      id,
      user_id: m.user_id || null,
      client_id: null,
      type: isDeposit ? 'savings_deposit' : 'savings_withdrawal',
      status: 'posted',
      date: m.date || todayISO(),
      amount,
      currency: goal.currency || 'USDT',
      fee_amount: 0,
      fee_currency: null,
      method_id: null,
      method_name: 'Legado',
      category_id: null,
      debt_id: null,
      debt_amount: null,
      savings_goal_id: goal.id,
      replenish_delta: round4(replenishDelta),
      rate_used: 1,
      bcv_rate_used: 1,
      amount_usdt: goal.currency === 'USDT' ? amount : 0,
      fee_usdt: 0,
      note: m.note || '',
      voided_at: null,
      void_reason: null,
      created_at: m.created_at || now,
    }
    const legs = [
      makeLeg(
        id,
        { savings_goal_id: goal.id },
        isDeposit ? amount : -amount,
        goal.currency || 'USDT',
        1,
        1
      ),
    ]
    const acc = m.account_id ? accById.get(m.account_id) : null
    if (acc) {
      legs.push(
        makeLeg(
          id,
          { account_id: acc.id },
          isDeposit ? -amount : amount,
          acc.currency,
          1,
          1
        )
      )
    }
    addMovement(movement, legs)
  }

  // 6) Conciliación de saldo de metas
  const goalBalances = getGoalStatesMap(state.savings_goals, state.movements, state.movement_legs)
  for (const g of oldGoals) {
    const derived = goalBalances.get(g.id)?.current || 0
    const diff = round4(num(g.current_amount) - derived)
    if (Math.abs(diff) > 0.005) {
      const id = uid()
      const type = diff > 0 ? 'savings_deposit' : 'savings_withdrawal'
      const amount = Math.abs(diff)
      addMovement(
        {
          id,
          user_id: g.user_id || null,
          client_id: null,
          type,
          status: 'posted',
          date: todayISO(),
          amount,
          currency: g.currency || 'USDT',
          fee_amount: 0,
          fee_currency: null,
          method_id: null,
          method_name: 'Migración',
          category_id: null,
          debt_id: null,
          debt_amount: null,
          savings_goal_id: g.id,
          replenish_delta: 0,
          rate_used: 1,
          bcv_rate_used: 1,
          amount_usdt: 0,
          fee_usdt: 0,
          note: 'Conciliación de saldo migrado',
          voided_at: null,
          void_reason: null,
          created_at: now,
        },
        [
          makeLeg(
            id,
            { savings_goal_id: g.id },
            diff,
            g.currency || 'USDT',
            1,
            1
          ),
        ]
      )
    }
  }

  // 7) opening_balance para igualar saldos legacy
  const balances = getAccountBalanceMap(state.accounts, state.movements, state.movement_legs)
  for (const acc of state.accounts) {
    const oldAcc = sourceAccounts.find((a) => a.id === acc.id)
    acc.opening_balance = round4(num(oldAcc?.balance) - (balances.get(acc.id) || 0))
  }

  return state
}

function readState() {
  const storage = getStorage()
  if (!storage) {
    if (!memoryStore) memoryStore = makeDefaultState()
    return structuredCloneSafe(memoryStore)
  }
  const rawV2 = storage.getItem(LOCAL_KEY_V2)
  if (rawV2) {
    try {
      return normalizeState(JSON.parse(rawV2))
    } catch {
      return makeDefaultState()
    }
  }
  const rawV1 = storage.getItem(LOCAL_KEY_V1)
  if (rawV1) {
    try {
      const old = JSON.parse(rawV1)
      const migrated = migrateV1(old)
      storage.setItem(LOCAL_KEY_V1_BACKUP, rawV1)
      storage.setItem(LOCAL_KEY_V2, JSON.stringify(migrated))
      return migrated
    } catch (err) {
      console.error('Error migrando datos locales v1', err)
    }
  }
  const fresh = makeDefaultState()
  storage.setItem(LOCAL_KEY_V2, JSON.stringify(fresh))
  return fresh
}

function structuredCloneSafe(obj) {
  if (typeof structuredClone === 'function') return structuredClone(obj)
  return JSON.parse(JSON.stringify(obj))
}

function writeState(state) {
  const storage = getStorage()
  if (!storage) {
    memoryStore = structuredCloneSafe(state)
    return
  }
  storage.setItem(LOCAL_KEY_V2, JSON.stringify(state))
}

function cloneState(state) {
  return structuredCloneSafe(state)
}

export function loadLocalData() {
  return readState()
}

export function saveLocalData(state) {
  writeState(state)
}

function isCurrency(c) {
  return CURRENCIES.includes(c)
}

function checkAmount(amount) {
  const n = Number(amount)
  if (!Number.isFinite(n) || n <= 0) throw new Error('El monto debe ser mayor que cero')
  return n
}

function applyCreateMovement(state, payload) {
  const {
    type,
    currency,
    account_id = null,
    target_account_id = null,
    savings_goal_id = null,
    debt_id = null,
    category_id = null,
    method_id = null,
    rate_used = 1,
    bcv_rate_used = null,
    note = '',
    replenish = false,
    client_id = null,
  } = payload || {}

  if (!Object.values(MOVEMENT_TYPES).includes(type)) {
    throw new Error('Tipo de movimiento inválido')
  }
  const amount = checkAmount(payload.amount)
  if (!isCurrency(currency)) throw new Error('Moneda inválida')
  const rawFee = round4(Math.max(0, num(payload.fee_amount)))
  if (num(payload.fee_amount) < 0) throw new Error('La comisión no puede ser negativa')
  // Los ingresos no generan comisión.
  const fee = type === 'income' ? 0 : rawFee

  let rate = num(rate_used)
  if (!(rate > 0)) rate = 1
  let bcv = num(bcv_rate_used)
  if (!(bcv > 0)) bcv = rate
  const date = payload.date || todayISO()

  if (client_id) {
    const existing = state.movements.find((m) => m.client_id === client_id)
    if (existing) {
      return {
        movement: existing,
        legs: state.movement_legs.filter((l) => l.movement_id === existing.id),
      }
    }
  }

  const acc = account_id ? state.accounts.find((a) => a.id === account_id) : null
  if (account_id && !acc) throw new Error('Cuenta no encontrada')
  if (acc?.archived_at) throw new Error(`La cuenta ${acc.name} está archivada`)

  const tgt = target_account_id
    ? state.accounts.find((a) => a.id === target_account_id)
    : null
  if (target_account_id && !tgt) throw new Error('Cuenta destino no encontrada')
  if (tgt?.archived_at) throw new Error(`La cuenta destino ${tgt.name} está archivada`)

  const goal = savings_goal_id
    ? state.savings_goals.find((g) => g.id === savings_goal_id)
    : null
  if (savings_goal_id && !goal) throw new Error('Apartado de ahorro no encontrado')

  const debt = debt_id ? state.debts.find((d) => d.id === debt_id) : null
  if (debt_id && !debt) throw new Error('Deuda no encontrada')

  const method = method_id
    ? state.payment_methods.find((m) => m.id === method_id)
    : null
  if (method_id && !method) throw new Error('Método de pago no encontrado')

  if (category_id && !state.categories.some((c) => c.id === category_id)) {
    throw new Error('Categoría no encontrada')
  }

  const balanceMap = getAccountBalanceMap(state.accounts, state.movements, state.movement_legs)
  const goalStates = getGoalStatesMap(state.savings_goals, state.movements, state.movement_legs)
  const debtStates = getDebtStatesMap(state.debts, state.movements)
  const accBalance = (a) => balanceMap.get(a.id) || 0
  const fmt = (n) => Number(n).toFixed(2)

  let feeCur = currency
  let amountUsdt = 0
  let feeUsdt = 0
  let debtAmount = null
  let replenishDelta = 0
  const legs = []
  let accDelta = null
  let accCur = acc?.currency
  let tgtDelta = null
  let tgtCur = tgt?.currency
  let goalDelta = null
  let goalCur = goal?.currency

  switch (type) {
    case 'income': {
      if (!acc) throw new Error('Selecciona una cuenta')
      if (acc.currency !== currency) throw new Error('La moneda del ingreso debe coincidir con la cuenta')
      if (fee >= amount) throw new Error('La comisión debe ser menor que el monto')
      feeCur = acc.currency
      accDelta = round4(amount - fee)
      break
    }
    case 'expense': {
      if (!acc) throw new Error('Selecciona una cuenta')
      if (acc.currency !== currency) throw new Error('La moneda del gasto debe coincidir con la cuenta')
      feeCur = acc.currency
      if (accBalance(acc) + 0.0001 < amount + fee) {
        throw new Error(
          `Saldo insuficiente en ${acc.name} (disponible ${fmt(accBalance(acc))}, requerido ${fmt(amount + fee)})`
        )
      }
      accDelta = round4(-(amount + fee))
      break
    }
    case 'transfer': {
      if (!acc || !tgt) throw new Error('Selecciona cuenta origen y cuenta destino')
      if (acc.id === tgt.id) throw new Error('Las cuentas deben ser distintas')
      if (acc.currency !== currency) throw new Error('La moneda debe coincidir con la cuenta origen')
      if (tgt.currency !== acc.currency) throw new Error('Para monedas distintas usa un cambio')
      if (fee >= amount) throw new Error('La comisión debe ser menor que el monto')
      feeCur = acc.currency
      if (accBalance(acc) + 0.0001 < amount) {
        throw new Error(`Saldo insuficiente en ${acc.name} (disponible ${fmt(accBalance(acc))})`)
      }
      accDelta = round4(-amount)
      tgtDelta = round4(amount - fee)
      break
    }
    case 'exchange': {
      if (!acc || !tgt) throw new Error('Selecciona cuenta origen y cuenta destino')
      if (acc.id === tgt.id) throw new Error('Las cuentas deben ser distintas')
      if (acc.currency !== currency) throw new Error('La moneda debe coincidir con la cuenta origen')
      if (tgt.currency === acc.currency) throw new Error('Para la misma moneda usa una transferencia')
      if (fee >= amount) throw new Error('La comisión debe ser menor que el monto')
      feeCur = acc.currency
      if (accBalance(acc) + 0.0001 < amount) {
        throw new Error(`Saldo insuficiente en ${acc.name} (disponible ${fmt(accBalance(acc))})`)
      }
      const net = amount - fee
      const received = round4(convertCurrency(net, acc.currency, tgt.currency, rate, bcv))
      if (received <= 0) throw new Error('El monto convertido debe ser mayor que cero')
      accDelta = round4(-amount)
      tgtDelta = received
      break
    }
    case 'debt_borrow': {
      if (!debt) throw new Error('Deuda requerida')
      if (debt.direction !== 'payable') throw new Error('Solo se puede registrar desembolso en deudas por pagar')
      if (debt.archived_at) throw new Error('La deuda está archivada')
      if (!acc) throw new Error('Selecciona una cuenta')
      if (acc.currency !== currency) throw new Error('La moneda debe coincidir con la cuenta')
      if (fee >= amount) throw new Error('La comisión debe ser menor que el monto')
      feeCur = acc.currency
      debtAmount = round4(convertCurrency(amount, acc.currency, debt.currency, rate, bcv))
      if (debtAmount <= 0) throw new Error('Conversión inválida para la deuda')
      accDelta = round4(amount - fee)
      break
    }
    case 'debt_loan': {
      if (!debt) throw new Error('Deuda requerida')
      if (debt.direction !== 'receivable') throw new Error('Solo se puede registrar préstamo en deudas por cobrar')
      if (debt.archived_at) throw new Error('La deuda está archivada')
      if (!acc) throw new Error('Selecciona una cuenta')
      if (acc.currency !== currency) throw new Error('La moneda debe coincidir con la cuenta')
      feeCur = acc.currency
      if (accBalance(acc) + 0.0001 < amount + fee) {
        throw new Error(
          `Saldo insuficiente en ${acc.name} (disponible ${fmt(accBalance(acc))}, requerido ${fmt(amount + fee)})`
        )
      }
      debtAmount = round4(convertCurrency(amount, acc.currency, debt.currency, rate, bcv))
      if (debtAmount <= 0) throw new Error('Conversión inválida para la deuda')
      accDelta = round4(-(amount + fee))
      break
    }
    case 'debt_payment': {
      if (!debt) throw new Error('Deuda requerida')
      if (debt.direction !== 'payable') throw new Error('Esta deuda es por cobrar; usa Registrar cobro')
      if (debt.archived_at) throw new Error('La deuda está archivada')
      if (!acc) throw new Error('Selecciona una cuenta')
      if (acc.currency !== currency) throw new Error('La moneda debe coincidir con la cuenta')
      feeCur = acc.currency
      debtAmount = round4(convertCurrency(amount, acc.currency, debt.currency, rate, bcv))
      if (debtAmount <= 0) throw new Error('Conversión inválida para la deuda')
      const remaining = debtStates.get(debt.id)?.remaining ?? num(debt.total_amount)
      if (debtAmount > remaining + 0.005) {
        throw new Error(`El abono supera lo que resta por pagar (restante ${fmt(remaining)})`)
      }
      if (accBalance(acc) + 0.0001 < amount + fee) {
        throw new Error(
          `Saldo insuficiente en ${acc.name} (disponible ${fmt(accBalance(acc))}, requerido ${fmt(amount + fee)})`
        )
      }
      accDelta = round4(-(amount + fee))
      break
    }
    case 'debt_collection': {
      if (!debt) throw new Error('Deuda requerida')
      if (debt.direction !== 'receivable') throw new Error('Esta deuda es por pagar; usa Registrar abono')
      if (debt.archived_at) throw new Error('La deuda está archivada')
      if (!acc) throw new Error('Selecciona una cuenta')
      if (acc.currency !== currency) throw new Error('La moneda debe coincidir con la cuenta')
      if (fee >= amount) throw new Error('La comisión debe ser menor que el monto cobrado')
      feeCur = acc.currency
      debtAmount = round4(convertCurrency(amount, acc.currency, debt.currency, rate, bcv))
      if (debtAmount <= 0) throw new Error('Conversión inválida para la deuda')
      const remaining = debtStates.get(debt.id)?.remaining ?? num(debt.total_amount)
      if (debtAmount > remaining + 0.005) {
        throw new Error(`El cobro supera lo que resta por cobrar (restante ${fmt(remaining)})`)
      }
      accDelta = round4(amount - fee)
      break
    }
    case 'savings_deposit': {
      if (!goal) throw new Error('Apartado de ahorro requerido')
      if (goal.archived_at) throw new Error('El apartado está archivado')
      if (!acc) throw new Error('Selecciona una cuenta')
      if (currency !== goal.currency) throw new Error('La moneda del aporte debe ser la moneda de la meta')
      feeCur = acc.currency
      const converted = round4(convertCurrency(amount, goal.currency, acc.currency, rate, bcv))
      if (converted <= 0) throw new Error('Conversión inválida')
      if (accBalance(acc) + 0.0001 < converted + fee) {
        throw new Error(
          `Saldo insuficiente en ${acc.name} (disponible ${fmt(accBalance(acc))}, requerido ${fmt(converted + fee)})`
        )
      }
      const pending = goalStates.get(goal.id)?.pendingReplenish || 0
      replenishDelta = round4(-Math.min(pending, amount))
      accDelta = round4(-(converted + fee))
      goalDelta = round4(amount)
      goalCur = goal.currency
      break
    }
    case 'savings_withdrawal': {
      if (!goal) throw new Error('Apartado de ahorro requerido')
      if (goal.archived_at) throw new Error('El apartado está archivado')
      if (!acc) throw new Error('Selecciona una cuenta')
      if (currency !== goal.currency) throw new Error('La moneda del retiro debe ser la moneda de la meta')
      feeCur = acc.currency
      const current = goalStates.get(goal.id)?.current || 0
      if (amount > current + 0.005) throw new Error('No puedes retirar más de lo ahorrado en el apartado')
      const converted = round4(convertCurrency(amount, goal.currency, acc.currency, rate, bcv))
      if (converted <= fee) throw new Error('La comisión debe ser menor que el monto del retiro')
      replenishDelta = replenish ? round4(amount) : 0
      goalDelta = round4(-amount)
      goalCur = goal.currency
      accDelta = round4(converted - fee)
      break
    }
    case 'adjustment_in': {
      if (!acc) throw new Error('Selecciona una cuenta')
      if (acc.currency !== currency) throw new Error('La moneda del ajuste debe coincidir con la cuenta')
      if (fee !== 0) throw new Error('Un ajuste no puede tener comisión')
      if (!String(note || '').trim()) throw new Error('El ajuste requiere una nota que explique el motivo')
      feeCur = acc.currency
      accDelta = round4(amount)
      break
    }
    case 'adjustment_out': {
      if (!acc) throw new Error('Selecciona una cuenta')
      if (acc.currency !== currency) throw new Error('La moneda del ajuste debe coincidir con la cuenta')
      if (fee !== 0) throw new Error('Un ajuste no puede tener comisión')
      if (!String(note || '').trim()) throw new Error('El ajuste requiere una nota que explique el motivo')
      feeCur = acc.currency
      if (accBalance(acc) + 0.0001 < amount) {
        throw new Error(`Saldo insuficiente en ${acc.name} (disponible ${fmt(accBalance(acc))})`)
      }
      accDelta = round4(-amount)
      break
    }
    default:
      throw new Error('Tipo de movimiento inválido')
  }

  if (payload.fee_currency && payload.fee_currency !== feeCur) {
    throw new Error(`La comisión debe ser en moneda ${feeCur}`)
  }
  if (method && method.currency && method.currency !== feeCur) {
    throw new Error(`El método ${method.name} no corresponde a la moneda ${feeCur}`)
  }

  amountUsdt = round4(toUSDT(amount, currency, rate, bcv))
  feeUsdt = round4(toUSDT(fee, feeCur, rate, bcv))

  const id = uid()
  const created = nowISO()
  const movement = {
    id,
    user_id: null,
    client_id: client_id || null,
    type,
    status: 'posted',
    date,
    amount: round4(amount),
    currency,
    fee_amount: fee,
    fee_currency: feeCur,
    method_id: method_id || null,
    method_name: method?.name || '',
    category_id: category_id || null,
    debt_id: debt_id || null,
    debt_amount: debtAmount,
    savings_goal_id: savings_goal_id || null,
    replenish_delta: replenishDelta,
    rate_used: round4(rate),
    bcv_rate_used: round4(bcv),
    amount_usdt: amountUsdt,
    fee_usdt: feeUsdt,
    note: note || '',
    voided_at: null,
    void_reason: null,
    created_at: created,
  }
  state.movements.push(movement)

  const addLeg = (owner, delta, legCurrency) => {
    const d = round4(delta)
    const leg = {
      id: uid(),
      user_id: null,
      movement_id: id,
      account_id: owner.account_id || null,
      savings_goal_id: owner.savings_goal_id || null,
      delta: d,
      currency: legCurrency,
      delta_usdt: round4(
        (d < 0 ? -1 : 1) * toUSDT(Math.abs(d), legCurrency, rate, bcv)
      ),
      created_at: created,
    }
    state.movement_legs.push(leg)
    return leg
  }

  if (accDelta !== null && acc) addLeg({ account_id: acc.id }, accDelta, accCur)
  if (tgtDelta !== null && tgt) addLeg({ account_id: tgt.id }, tgtDelta, tgtCur)
  if (goalDelta !== null && goal) addLeg({ savings_goal_id: goal.id }, goalDelta, goalCur)

  return {
    movement,
    legs: state.movement_legs.filter((l) => l.movement_id === id),
  }
}

export function createMovement(payload) {
  const state = cloneState(readState())
  const result = applyCreateMovement(state, payload)
  writeState(state)
  return result
}

export function voidMovement(id, reason = '') {
  const state = cloneState(readState())
  const movement = state.movements.find((m) => m.id === id)
  if (!movement) throw new Error('Movimiento no encontrado')
  if (movement.status === 'voided') throw new Error('El movimiento ya está anulado')

  const posted = state.movements.filter((m) => m.status !== 'voided')
  const balances = getAccountBalanceMap(state.accounts, posted, state.movement_legs)
  const goalStates = getGoalStatesMap(state.savings_goals, posted, state.movement_legs)
  const legs = state.movement_legs.filter((l) => l.movement_id === id)

  for (const leg of legs) {
    if (leg.account_id) {
      const next = (balances.get(leg.account_id) || 0) - num(leg.delta)
      if (next < -0.0001) {
        throw new Error(
          `No se puede anular: una cuenta quedaría con saldo negativo (${next.toFixed(2)}). Ajusta o transfiere primero.`
        )
      }
    }
    if (leg.savings_goal_id) {
      const next = (goalStates.get(leg.savings_goal_id)?.current || 0) - num(leg.delta)
      if (next < -0.0001) {
        throw new Error(
          `No se puede anular: un apartado quedaría con saldo negativo (${next.toFixed(2)}).`
        )
      }
    }
  }

  movement.status = 'voided'
  movement.voided_at = nowISO()
  movement.void_reason = reason || ''
  writeState(state)
  return {
    movement,
    legs: state.movement_legs.filter((l) => l.movement_id === id),
  }
}

function makeAccountRecord({ name, currency, opening_balance = 0, opening_date = todayISO() }) {
  if (!String(name || '').trim()) throw new Error('El nombre de la cuenta es requerido')
  if (!isCurrency(currency)) throw new Error('Moneda inválida')
  return {
    id: uid(),
    user_id: null,
    name: String(name).trim(),
    currency,
    opening_balance: round4(opening_balance),
    opening_date: opening_date || todayISO(),
    archived_at: null,
    created_at: nowISO(),
  }
}

export function createAccount(payload) {
  const state = cloneState(readState())
  const acc = makeAccountRecord(payload || {})
  state.accounts.push(acc)
  writeState(state)
  return acc
}

export function updateAccount(payload) {
  const { account_id, name, archived, opening_balance, opening_date } = payload || {}
  const state = cloneState(readState())
  const acc = state.accounts.find((a) => a.id === account_id)
  if (!acc) throw new Error('Cuenta no encontrada')

  if (name != null) {
    if (!String(name).trim()) throw new Error('El nombre no puede estar vacío')
    acc.name = String(name).trim()
  }
  if (opening_balance != null || opening_date != null) {
    if (state.movement_legs.some((l) => l.account_id === account_id)) {
      throw new Error('No se puede editar el saldo inicial: la cuenta ya tiene movimientos. Usa un ajuste de saldo.')
    }
    if (opening_balance != null) acc.opening_balance = round4(opening_balance)
    if (opening_date != null) acc.opening_date = opening_date
  }
  if (archived != null) {
    if (archived) {
      const balances = getAccountBalanceMap(state.accounts, state.movements, state.movement_legs)
      const balance = balances.get(account_id) || 0
      if (Math.abs(balance) > 0.005) {
        throw new Error(
          `No se puede archivar una cuenta con saldo distinto de cero (${balance.toFixed(2)}). Transfiere, ajusta o retira el saldo primero.`
        )
      }
      acc.archived_at = acc.archived_at || nowISO()
    } else {
      acc.archived_at = null
    }
  }
  writeState(state)
  return acc
}

export function deleteAccount(accountId) {
  const state = cloneState(readState())
  if (state.movement_legs.some((l) => l.account_id === accountId)) {
    throw new Error('La cuenta tiene movimientos asociados; archívala en lugar de eliminarla.')
  }
  const idx = state.accounts.findIndex((a) => a.id === accountId)
  if (idx === -1) throw new Error('Cuenta no encontrada')
  state.accounts.splice(idx, 1)
  writeState(state)
  return { deleted: true }
}

export function createDebt(payload) {
  const state = cloneState(readState())
  const {
    direction,
    creditor,
    description,
    currency,
    due_date = null,
    account_id = null,
    date = todayISO(),
    rate_used = 1,
    bcv_rate_used = null,
    method_id = null,
    fee_amount = 0,
    note = '',
    client_id = null,
  } = payload || {}
  if (!['payable', 'receivable'].includes(direction)) throw new Error('Dirección de deuda inválida')
  if (!String(creditor || '').trim()) throw new Error('Indica el acreedor o deudor')
  const total = checkAmount(payload.total_amount)
  if (!isCurrency(currency)) throw new Error('Moneda inválida')

  if (client_id) {
    const exists = state.debts.find((d) => d.client_id === client_id)
    if (exists) return { debt: exists }
  }

  let rate = num(rate_used)
  if (!(rate > 0)) rate = 1
  let bcv = num(bcv_rate_used)
  if (!(bcv > 0)) bcv = rate

  const debt = {
    id: uid(),
    user_id: null,
    client_id: client_id || null,
    direction,
    creditor: String(creditor).trim(),
    description:
      String(description || '').trim() ||
      (direction === 'receivable' ? 'Préstamo otorgado' : 'Deuda personal'),
    total_amount: round4(total),
    currency,
    due_date: due_date || null,
    archived_at: null,
    created_at: nowISO(),
  }
  state.debts.push(debt)

  let movement = null
  if (account_id) {
    const acc = state.accounts.find((a) => a.id === account_id)
    if (!acc) throw new Error('Cuenta no encontrada')
    if (acc.archived_at) throw new Error('La cuenta está archivada')
    const amountAccount = round4(convertCurrency(total, currency, acc.currency, rate, bcv))
    if (amountAccount <= 0) throw new Error('Conversión inválida para la cuenta')
    const res = applyCreateMovement(state, {
      type: direction === 'receivable' ? 'debt_loan' : 'debt_borrow',
      date,
      amount: amountAccount,
      currency: acc.currency,
      account_id,
      debt_id: debt.id,
      method_id,
      fee_amount,
      fee_currency: null,
      rate_used: rate,
      bcv_rate_used: bcv,
      note,
      replenish: false,
      client_id: client_id || uid(),
    })
    movement = res
  }

  writeState(state)
  return { debt, movement }
}

export function updateDebt(payload) {
  const {
    debt_id,
    creditor,
    description,
    total_amount,
    currency,
    due_date,
    clear_due = false,
    archived,
  } = payload || {}
  const state = cloneState(readState())
  const debt = state.debts.find((d) => d.id === debt_id)
  if (!debt) throw new Error('Deuda no encontrada')

  if (currency != null && currency !== debt.currency) {
    if (!isCurrency(currency)) throw new Error('Moneda inválida')
    if (state.movements.some((m) => m.debt_id === debt.id)) {
      throw new Error('No se puede cambiar la moneda de una deuda con movimientos')
    }
    debt.currency = currency
  }
  if (total_amount != null) {
    const total = checkAmount(total_amount)
    const states = getDebtStatesMap(state.debts, state.movements)
    const paid = states.get(debt.id)?.paid || 0
    if (total < paid - 0.005) {
      throw new Error(`El total no puede ser menor que lo ya pagado (${paid.toFixed(2)})`)
    }
    debt.total_amount = round4(total)
  }
  if (creditor != null) {
    if (!String(creditor).trim()) throw new Error('El acreedor/deudor no puede estar vacío')
    debt.creditor = String(creditor).trim()
  }
  if (description != null) debt.description = String(description).trim()
  if (clear_due) debt.due_date = null
  else if (due_date != null) debt.due_date = due_date || null
  if (archived != null) debt.archived_at = archived ? debt.archived_at || nowISO() : null

  writeState(state)
  return debt
}

export function deleteDebt(debtId) {
  const state = cloneState(readState())
  if (state.movements.some((m) => m.debt_id === debtId)) {
    throw new Error('La deuda tiene movimientos; archívala en lugar de eliminarla.')
  }
  const idx = state.debts.findIndex((d) => d.id === debtId)
  if (idx === -1) throw new Error('Deuda no encontrada')
  state.debts.splice(idx, 1)
  writeState(state)
  return { deleted: true }
}

export function createSavingsGoal(payload) {
  const state = cloneState(readState())
  const {
    name,
    kind = 'fund',
    target_amount = null,
    currency = 'USDT',
    client_id = null,
  } = payload || {}
  if (!String(name || '').trim()) throw new Error('El nombre del apartado es requerido')
  if (!['fund', 'goal'].includes(kind)) throw new Error('Tipo de apartado inválido')
  if (!isCurrency(currency)) throw new Error('Moneda inválida')
  if (kind === 'goal' && (!(Number(target_amount) > 0))) {
    throw new Error('Una meta requiere un monto objetivo mayor que cero')
  }
  if (client_id) {
    const exists = state.savings_goals.find((g) => g.client_id === client_id)
    if (exists) return { goal: exists }
  }
  const goal = {
    id: uid(),
    user_id: null,
    client_id: client_id || null,
    name: String(name).trim(),
    kind,
    target_amount: kind === 'goal' ? round4(target_amount) : null,
    currency,
    archived_at: null,
    created_at: nowISO(),
  }
  state.savings_goals.push(goal)
  writeState(state)
  return { goal }
}

export function updateSavingsGoal(payload) {
  const { goal_id, name, kind, target_amount, currency } = payload || {}
  const state = cloneState(readState())
  const goal = state.savings_goals.find((g) => g.id === goal_id)
  if (!goal) throw new Error('Apartado no encontrado')

  if (currency != null && currency !== goal.currency) {
    if (!isCurrency(currency)) throw new Error('Moneda inválida')
    if (state.movement_legs.some((l) => l.savings_goal_id === goal.id)) {
      throw new Error('No se puede cambiar la moneda de un apartado con movimientos')
    }
    goal.currency = currency
  }
  if (name != null) {
    if (!String(name).trim()) throw new Error('El nombre no puede estar vacío')
    goal.name = String(name).trim()
  }
  if (kind != null) {
    if (!['fund', 'goal'].includes(kind)) throw new Error('Tipo de apartado inválido')
    goal.kind = kind
  }
  if (target_amount != null) {
    if (!(Number(target_amount) > 0)) throw new Error('El objetivo debe ser mayor que cero')
    goal.target_amount = round4(target_amount)
  }
  if (goal.kind === 'goal' && (!(Number(goal.target_amount) > 0))) {
    throw new Error('Una meta requiere un monto objetivo mayor que cero')
  }
  if (goal.kind === 'fund') goal.target_amount = null
  writeState(state)
  return { goal }
}

export function closeSavingsGoal(payload) {
  const {
    goal_id,
    account_id = null,
    method_id = null,
    fee_amount = 0,
    rate_used = 1,
    bcv_rate_used = null,
    client_id = null,
  } = payload || {}
  const state = cloneState(readState())
  const goal = state.savings_goals.find((g) => g.id === goal_id)
  if (!goal) throw new Error('Apartado no encontrado')
  if (goal.archived_at) throw new Error('El apartado ya está cerrado')

  const goalStates = getGoalStatesMap(state.savings_goals, state.movements, state.movement_legs)
  const current = goalStates.get(goal.id)?.current || 0
  let movement = null
  if (current > 0.005) {
    if (!account_id) throw new Error('Selecciona una cuenta para devolver el saldo del apartado')
    movement = applyCreateMovement(state, {
      type: 'savings_withdrawal',
      date: todayISO(),
      amount: current,
      currency: goal.currency,
      account_id,
      savings_goal_id: goal.id,
      method_id,
      fee_amount,
      fee_currency: null,
      rate_used,
      bcv_rate_used,
      note: 'Cierre de apartado',
      replenish: false,
      client_id: client_id || uid(),
    })
    goal.archived_at = nowISO()
    writeState(state)
    return { action: 'archived', movement }
  }

  const hasHistory =
    state.movement_legs.some((l) => l.savings_goal_id === goal.id) ||
    state.movements.some((m) => m.savings_goal_id === goal.id)
  if (hasHistory) {
    goal.archived_at = nowISO()
    writeState(state)
    return { action: 'archived' }
  }
  state.savings_goals = state.savings_goals.filter((g) => g.id !== goal.id)
  writeState(state)
  return { action: 'deleted' }
}

export function createCategory(category) {
  const state = cloneState(readState())
  const name = String(category?.name || '').trim()
  const type = category?.type
  if (!name) throw new Error('Nombre de categoría requerido')
  if (!['income', 'expense'].includes(type)) throw new Error('Tipo de categoría inválido')
  if (
    state.categories.some(
      (c) =>
        c.type === type &&
        String(c.name || '').trim().toLowerCase() === name.toLowerCase()
    )
  ) {
    throw new Error('Ya existe una categoría con ese nombre')
  }
  const created = {
    id: uid(),
    user_id: null,
    name,
    type,
    color: category?.color || (type === 'income' ? '#067647' : '#b54708'),
    is_system: false,
    created_at: nowISO(),
  }
  state.categories.push(created)
  writeState(state)
  return created
}

export function updateCategory(id, patch) {
  const state = cloneState(readState())
  const cat = state.categories.find((c) => c.id === id)
  if (!cat) throw new Error('Categoría no encontrada')
  if (cat.is_system) throw new Error('No se puede editar una categoría del sistema')

  const nextName = patch?.name != null ? String(patch.name).trim() : cat.name
  const nextType = patch?.type != null ? patch.type : cat.type
  if (!nextName) throw new Error('Nombre de categoría requerido')
  if (!['income', 'expense'].includes(nextType)) throw new Error('Tipo de categoría inválido')
  if (
    state.categories.some(
      (c) =>
        c.id !== id &&
        c.type === nextType &&
        String(c.name || '').trim().toLowerCase() === nextName.toLowerCase()
    )
  ) {
    throw new Error('Ya existe una categoría con ese nombre')
  }
  cat.name = nextName
  cat.type = nextType
  if (patch?.color) cat.color = patch.color
  writeState(state)
  return cat
}

export function deleteCategory(id) {
  const state = cloneState(readState())
  const cat = state.categories.find((c) => c.id === id)
  if (!cat) throw new Error('Categoría no encontrada')
  if (cat.is_system) throw new Error('No se puede eliminar una categoría del sistema')
  for (const m of state.movements) {
    if (m.category_id === id) m.category_id = null
  }
  state.categories = state.categories.filter((c) => c.id !== id)
  writeState(state)
  return { deleted: true }
}

export function createPaymentMethod(payload) {
  const state = cloneState(readState())
  const name = String(payload?.name || '').trim()
  if (!name) throw new Error('El nombre del método es requerido')
  const kind = payload?.kind || 'other'
  const fee_type = payload?.fee_type || 'none'
  const fee_value = Math.max(0, num(payload?.fee_value))
  const min_fee = Math.max(0, num(payload?.min_fee))
  const currency = payload?.currency || null
  if (currency && !isCurrency(currency)) throw new Error('Moneda inválida')
  const created = {
    id: uid(),
    user_id: null,
    name,
    kind,
    currency,
    fee_type,
    fee_value: round4(fee_value),
    min_fee: round4(min_fee),
    is_active: payload?.is_active !== false,
    sort_order: num(payload?.sort_order),
    created_at: nowISO(),
  }
  state.payment_methods.push(created)
  writeState(state)
  return created
}

export function updatePaymentMethod(id, patch) {
  const state = cloneState(readState())
  const method = state.payment_methods.find((m) => m.id === id)
  if (!method) throw new Error('Método de pago no encontrado')
  if (patch.name != null) {
    if (!String(patch.name).trim()) throw new Error('El nombre no puede estar vacío')
    method.name = String(patch.name).trim()
  }
  if (patch.kind != null) method.kind = patch.kind
  if (patch.currency !== undefined) {
    const cur = patch.currency || null
    if (cur && !isCurrency(cur)) throw new Error('Moneda inválida')
    method.currency = cur
  }
  if (patch.fee_type != null) method.fee_type = patch.fee_type
  if (patch.fee_value != null) method.fee_value = round4(Math.max(0, num(patch.fee_value)))
  if (patch.min_fee != null) method.min_fee = round4(Math.max(0, num(patch.min_fee)))
  if (patch.is_active != null) method.is_active = Boolean(patch.is_active)
  if (patch.sort_order != null) method.sort_order = num(patch.sort_order)
  writeState(state)
  return method
}

export function deletePaymentMethod(id) {
  const state = cloneState(readState())
  const exists = state.payment_methods.some((m) => m.id === id)
  if (!exists) throw new Error('Método de pago no encontrado')
  for (const m of state.movements) {
    if (m.method_id === id) m.method_id = null
  }
  state.payment_methods = state.payment_methods.filter((m) => m.id !== id)
  writeState(state)
  return { deleted: true }
}
