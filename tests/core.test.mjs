import test from 'node:test'
import assert from 'node:assert/strict'

// Polyfill localStorage para probar el motor local en Node
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
}

const eng = await import('../src/lib/ledger/localEngine.js')
const selectors = await import('../src/lib/ledger/selectors.js')
const fees = await import('../src/lib/fees.js')
const { parseVoiceCommand } = await import('../src/lib/ledger/voiceParser.js')
const { LOCAL_KEY_V2 } = await import('../src/lib/ledger/constants.js')

function fresh() {
  store.clear()
  return eng.loadLocalData()
}

test('fees: none, fixed, percent con mínimo', () => {
  const pay = { fee_type: 'none', fee_value: 0, min_fee: 0 }
  const wallet = { fee_type: 'fixed', fee_value: 0.06, min_fee: 0, currency: 'USDT' }
  const pago = { fee_type: 'percent', fee_value: 0.3, min_fee: 14, currency: 'VES' }
  assert.equal(fees.calcFee(pay, 1000, 'VES'), 0)
  assert.equal(fees.calcFee(wallet, 100, 'USDT'), 0.06)
  assert.equal(fees.calcFee(pago, 100, 'VES'), 14)
  assert.equal(fees.calcFee(pago, 10000, 'VES'), 30)
  assert.equal(fees.isMethodCompatible(wallet, 'VES'), false)
  assert.equal(fees.isMethodCompatible(pago, 'VES'), true)
})

test('ingresos: la comisión siempre es cero aunque se envíe', () => {
  const s = fresh()
  const ves = s.accounts.find((a) => a.currency === 'VES')
  const usdt = s.accounts.find((a) => a.currency === 'USDT')
  const m = Object.fromEntries(s.payment_methods.map((x) => [x.kind, x]))

  const incomeVes = eng.createMovement({
    type: 'income',
    date: '2026-12-15',
    amount: 100,
    currency: 'VES',
    account_id: ves.id,
    method_id: m.pago_movil.id,
    fee_amount: 14,
  })
  assert.equal(incomeVes.movement.fee_amount, 0)
  assert.equal(incomeVes.legs[0].delta, 100)

  const incomeUsdt = eng.createMovement({
    type: 'income',
    date: '2026-12-15',
    amount: 100,
    currency: 'USDT',
    account_id: usdt.id,
    method_id: m.binance_wallet.id,
    fee_amount: 0.06,
  })
  assert.equal(incomeUsdt.movement.fee_amount, 0)
  assert.equal(incomeUsdt.legs[0].delta, 100)
})

test('flujo completo local: ingresos, gastos con comisión, cambio, deuda y ahorro', () => {
  let s = fresh()
  const usdt = s.accounts.find((a) => a.currency === 'USDT')
  const ves = s.accounts.find((a) => a.currency === 'VES')
  const m = Object.fromEntries(s.payment_methods.map((x) => [x.kind, x]))
  const expCat = s.categories.find((c) => c.name.includes('Comida'))
  const incCat = s.categories.find((c) => c.name.includes('Salario'))
  const rates = { rate_used: 50, bcv_rate_used: 45 }

  eng.createMovement({
    type: 'adjustment_in',
    date: '2026-12-15',
    amount: 10000,
    currency: 'VES',
    account_id: ves.id,
    note: 'fondo de prueba',
    fee_amount: 0,
    ...rates,
  })

  eng.createMovement({
    type: 'income',
    date: '2026-12-15',
    amount: 100,
    currency: 'USDT',
    account_id: usdt.id,
    category_id: incCat.id,
    method_id: m.binance_pay.id,
    fee_amount: 0,
    ...rates,
  })

  const expense = eng.createMovement({
    type: 'expense',
    date: '2026-12-15',
    amount: 100,
    currency: 'VES',
    account_id: ves.id,
    category_id: expCat.id,
    method_id: m.pago_movil.id,
    fee_amount: 14,
    ...rates,
  })
  assert.equal(expense.legs[0].delta, -114)

  const exchange = eng.createMovement({
    type: 'exchange',
    date: '2026-12-15',
    amount: 10,
    currency: 'USDT',
    account_id: usdt.id,
    target_account_id: ves.id,
    method_id: m.binance_wallet.id,
    fee_amount: 0.06,
    ...rates,
  })
  assert.equal(exchange.legs[0].delta, -10)
  assert.equal(exchange.legs[1].delta, 497)

  const debt = eng.createDebt({
    direction: 'payable',
    creditor: 'Juan',
    description: 'Prueba',
    total_amount: 50,
    currency: 'USDT',
    account_id: usdt.id,
    date: '2026-12-15',
    fee_amount: 0,
    ...rates,
  }).debt
  assert.ok(debt.id)

  const payment = eng.createMovement({
    type: 'debt_payment',
    date: '2026-12-15',
    amount: 2500,
    currency: 'VES',
    account_id: ves.id,
    debt_id: debt.id,
    method_id: m.pago_movil.id,
    fee_amount: 14,
    ...rates,
  })
  assert.equal(payment.movement.debt_amount, 50)
  assert.equal(payment.legs[0].delta, -2514)

  const goal = eng.createSavingsGoal({
    name: 'Laptop',
    kind: 'goal',
    target_amount: 500,
    currency: 'USDT',
  }).goal

  const deposit = eng.createMovement({
    type: 'savings_deposit',
    date: '2026-12-15',
    amount: 20,
    currency: 'USDT',
    account_id: ves.id,
    savings_goal_id: goal.id,
    method_id: m.pago_movil.id,
    fee_amount: 14,
    ...rates,
  })
  assert.equal(deposit.legs.find((l) => l.account_id).delta, -1014)
  assert.equal(deposit.legs.find((l) => l.savings_goal_id).delta, 20)

  eng.createMovement({
    type: 'savings_withdrawal',
    date: '2026-12-15',
    amount: 5,
    currency: 'USDT',
    account_id: ves.id,
    savings_goal_id: goal.id,
    method_id: m.bank_transfer.id,
    fee_amount: 0,
    replenish: true,
    ...rates,
  })

  s = eng.loadLocalData()
  const bm = selectors.getAccountBalanceMap(s.accounts, s.movements, s.movement_legs)
  assert.equal(bm.get(usdt.id), 140)
  assert.equal(bm.get(ves.id), 7105)

  const gs = selectors.getGoalStatesMap(s.savings_goals, s.movements, s.movement_legs)
  assert.equal(gs.get(goal.id).current, 15)
  assert.equal(gs.get(goal.id).pendingReplenish, 5)

  const ds = selectors.getDebtStatesMap(s.debts, s.movements)
  assert.equal(ds.get(debt.id).paid, 50)
  assert.equal(ds.get(debt.id).status, 'paid')
  assert.equal(ds.get(debt.id).remaining, 0)

  const period = selectors.getPeriodSummary(s.movements, s.categories, 'month', '2026-12-15')
  assert.equal(period.incomeUSDT, 100)
  assert.equal(period.expenseUSDT, 2)
  assert.equal(period.feesUSDT, 0.9)
  assert.equal(period.totalExpenseUSDT, 2.9)

  // Anular retiro de ahorro y verificar saldo derivado
  const last = s.movements[s.movements.length - 1]
  eng.voidMovement(last.id, 'prueba')
  s = eng.loadLocalData()
  const gs2 = selectors.getGoalStatesMap(s.savings_goals, s.movements, s.movement_legs)
  assert.equal(gs2.get(goal.id).current, 20)

  // Cerrar meta devolviendo saldo
  eng.closeSavingsGoal({ goal_id: goal.id, account_id: ves.id, rate_used: 50, bcv_rate_used: 45 })
  s = eng.loadLocalData()
  assert.ok(s.savings_goals.find((g) => g.id === goal.id).archived_at)
})

test('validaciones: saldo insuficiente y anulación que dejaría negativo', () => {
  const s = fresh()
  const ves = s.accounts.find((a) => a.currency === 'VES')
  const m = Object.fromEntries(s.payment_methods.map((x) => [x.kind, x]))
  assert.throws(
    () =>
      eng.createMovement({
        type: 'expense',
        amount: 50,
        currency: 'VES',
        account_id: ves.id,
        fee_amount: 0,
      }),
    /Saldo insuficiente/
  )

  eng.createMovement({
    type: 'adjustment_in',
    amount: 100,
    currency: 'VES',
    account_id: ves.id,
    note: 'prueba',
    fee_amount: 0,
  })
  const income = eng.createMovement({
    type: 'income',
    amount: 100,
    currency: 'VES',
    account_id: ves.id,
    fee_amount: 0,
  }).movement
  eng.createMovement({
    type: 'expense',
    amount: 190,
    currency: 'VES',
    account_id: ves.id,
    fee_amount: 0,
  })
  // Anular el ingreso dejaría saldo negativo
  assert.throws(() => eng.voidMovement(income.id, 'error'), /saldo negativo/)
  assert.ok(m.pago_movil.id)
})

test('voz: frases a borrador', () => {
  const s = fresh()
  const ves = s.accounts.find((a) => a.currency === 'VES')
  const usdt = s.accounts.find((a) => a.currency === 'USDT')
  const methods = Object.fromEntries(s.payment_methods.map((m) => [m.kind, m]))
  const expCat = s.categories.find((c) => c.name.includes('Comida'))
  const goal = eng.createSavingsGoal({
    name: 'Laptop',
    kind: 'goal',
    target_amount: 500,
    currency: 'USDT',
  }).goal
  const state = eng.loadLocalData()

  const gasto = parseVoiceCommand('Gasté 120 bolívares en comida con pago móvil', state)
  assert.equal(gasto.draft.type, 'expense')
  assert.equal(gasto.draft.amount, 120)
  assert.equal(gasto.draft.currency, 'VES')
  assert.equal(gasto.draft.account_id, ves.id)
  assert.equal(gasto.draft.category_id, expCat.id)
  assert.equal(gasto.draft.method_id, methods.pago_movil.id)

  const ingreso = parseVoiceCommand('Recibí 50 USDT por freelance en Binance Pay', state)
  assert.equal(ingreso.draft.type, 'income')
  assert.equal(ingreso.draft.amount, 50)
  assert.equal(ingreso.draft.currency, 'USDT')
  assert.equal(ingreso.draft.account_id, usdt.id)
  assert.equal(ingreso.draft.method_id, methods.binance_pay.id)

  const aporte = parseVoiceCommand('Aporté 30 USDT a la meta Laptop', state)
  assert.equal(aporte.draft.type, 'savings_deposit')
  assert.equal(aporte.draft.savings_goal_id, goal.id)
  assert.equal(aporte.draft.amount, 30)

  const cambio = parseVoiceCommand('Cambié 100 USDT a bolívares a 52,30', state)
  assert.equal(cambio.draft.type, 'exchange')
  assert.equal(cambio.draft.amount, 100)
  assert.equal(cambio.draft.currency, 'USDT')
  assert.equal(cambio.draft.rate_used, 52.3)

  const ayer = parseVoiceCommand('Ayer gasté cincuenta con treinta dólares BCV en transporte', state)
  assert.equal(ayer.draft.type, 'expense')
  assert.equal(ayer.draft.amount, 50.3)
  assert.equal(ayer.draft.currency, 'USD_BCV')
  assert.match(ayer.draft.date, /^\d{4}-\d{2}-\d{2}$/)
})

test('categorías: crear, editar y evitar duplicados', () => {
  const s = fresh()
  const before = s.categories.length
  const created = eng.createCategory({ name: 'Mascotas', type: 'expense', color: '#123456' })
  assert.equal(eng.loadLocalData().categories.length, before + 1)
  assert.throws(
    () => eng.createCategory({ name: 'mascotas', type: 'expense' }),
    /Ya existe/
  )
  const updated = eng.updateCategory(created.id, { name: 'Mascotas y Veterinario', color: '#654321' })
  assert.equal(updated.name, 'Mascotas y Veterinario')
  assert.equal(updated.color, '#654321')
  assert.throws(
    () => eng.updateCategory(created.id, { name: 'Comida y Mercado' }),
    /Ya existe/
  )
  const system = s.categories.find((c) => c.is_system)
  assert.throws(() => eng.updateCategory(system.id, { name: 'Otra' }), /sistema/)
  assert.throws(() => eng.deleteCategory(system.id), /sistema/)
  eng.deleteCategory(created.id)
  assert.ok(!eng.loadLocalData().categories.some((c) => c.id === created.id))
})

test('migración local v1 conserva saldos', () => {
  store.clear()
  const v1 = {
    accounts: [
      { id: 'a1', name: 'Banco', currency: 'VES', balance: 1000, created_at: '2026-01-01T00:00:00.000Z' },
    ],
    categories: [{ id: 'c1', name: 'Salario', type: 'income', color: '#10b981' }],
    transactions: [
      {
        id: 't1',
        type: 'income',
        amount: 500,
        currency: 'VES',
        rate_used: 50,
        amount_usdt: 10,
        account_id: 'a1',
        category_id: 'c1',
        date: '2026-01-02',
        note: 'salario',
        created_at: '2026-01-02T10:00:00.000Z',
      },
    ],
    debts: [],
    debt_payments: [],
    savings_goals: [],
    savings_movements: [],
  }
  store.set('finanzas_app_local_data_v1', JSON.stringify(v1))
  const migrated = eng.loadLocalData()
  const bm = selectors.getAccountBalanceMap(migrated.accounts, migrated.movements, migrated.movement_legs)
  assert.equal(bm.get('a1'), 1000)
  const ves = migrated.accounts.find((a) => a.id === 'a1')
  // opening_balance absorbe la diferencia para igualar saldo legacy
  assert.equal(ves.opening_balance, 500)
  assert.ok(store.get('finanzas_app_local_data_v1_backup'))
  assert.ok(store.get(LOCAL_KEY_V2))
})
