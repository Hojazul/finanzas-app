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
const { parseVoiceCommand, parseVoiceCommands, normalizeSpeechText } = await import('../src/lib/ledger/voiceParser.js')
const { buildKeyterms } = await import('../src/lib/ledger/voiceKeyterms.js')
const { parseBackupFile, buildBackupFile } = await import('../src/lib/backup.js')
const { LOCAL_KEY_V2 } = await import('../src/lib/ledger/constants.js')
const privacy = await import('../src/lib/privacy.js')

function fresh() {
  store.clear()
  return eng.loadLocalData()
}

/** ISO del día de la semana más reciente (1 = lunes … 7 = domingo). */
function isoForWeekday(target) {
  const base = new Date()
  const todayDow = (base.getDay() + 6) % 7 + 1
  const diff = (todayDow - target + 7) % 7
  const d = new Date(base)
  d.setDate(d.getDate() - diff)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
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

test('voz: BCV hablado, dólares por defecto y nota vacía', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)

  const bcvs = [
    'Recibí 50 dólares al BCV',
    'Recibí 50 dólares al b c v',
    'Recibí 50 dólares al be ce ve',
    'Recibí 50 dólares al bese',
    'Recibí 50 dólares',
  ]
  for (const frase of bcvs) {
    const r = parseVoiceCommand(frase, state)
    assert.equal(r.draft.type, 'income', frase)
    assert.equal(r.draft.currency, 'USD_BCV', frase)
    assert.equal(r.draft.amount, 50, frase)
    assert.deepEqual(r.warnings, [], frase)
    assert.equal(r.draft.note, '', frase)
  }

  // Con Binance en la frase, "dólares" sigue siendo ambiguo.
  const ambiguo = parseVoiceCommand('Recibí 50 dólares en Binance', state)
  assert.equal(ambiguo.draft.currency, null)
  assert.ok(ambiguo.warnings.length > 0)

  // Aporte a una meta que no existe: detecta el tipo y pide elegir el apartado.
  const aporteSinMeta = parseVoiceCommand('Aporté 30 USDT a la meta Viaje', state)
  assert.equal(aporteSinMeta.draft.type, 'savings_deposit')
  assert.ok(aporteSinMeta.missing.includes('apartado'))
  assert.ok(aporteSinMeta.warnings.some((w) => w.includes('aporte')))
})

test('voz: variantes del reconocedor y comisiones por defecto', () => {
  // Normalización pura (sin depender del parser).
  assert.equal(normalizeSpeechText('U ese de'), 'usdt')
  assert.equal(normalizeSpeechText('pago movi'), 'pago movil')
  assert.equal(normalizeSpeechText('Pagomovil'), 'pago movil')
  assert.equal(normalizeSpeechText('Binan'), 'binance')
  assert.equal(normalizeSpeechText('Viletera binance'), 'billetera binance')
  assert.equal(normalizeSpeechText('50 bolos'), '50 bolivares')
  assert.equal(normalizeSpeechText('50 ves'), '50 bolivares')

  const s = fresh()
  const vest = s.accounts.find((a) => a.currency === 'VES')
  const usdt = s.accounts.find((a) => a.currency === 'USDT')
  const methods = Object.fromEntries(s.payment_methods.map((m) => [m.kind, m]))
  const state = eng.loadLocalData()

  // Confusiones frecuentes del reconocedor.
  const usd = parseVoiceCommand('Recibí 20 u ese de por freelance en Binance', state)
  assert.equal(usd.draft.type, 'income')
  assert.equal(usd.draft.currency, 'USDT')
  assert.equal(usd.draft.amount, 20)
  assert.equal(usd.draft.account_id, usdt.id)

  const movi = parseVoiceCommand('Gasté 80 bolos en comida con pago movi', state)
  assert.equal(movi.draft.currency, 'VES')
  assert.equal(movi.draft.amount, 80)
  assert.equal(movi.draft.method_id, methods.pago_movil.id)

  // "me pagaron" sin deuda en contexto: es un ingreso.
  const ingreso = parseVoiceCommand('Me pagaron 100 USDT por un trabajo', state)
  assert.equal(ingreso.draft.type, 'income')
  assert.equal(ingreso.draft.amount, 100)

  // "entre cuentas" es transferencia sin comisión automática.
  const transfer = parseVoiceCommand(
    'Transferí 40 bolívares entre cuentas del banco a binance',
    state
  )
  assert.equal(transfer.draft.type, 'transfer')
  assert.equal(transfer.draft.amount, 40)
  assert.equal(transfer.draft.fee_amount, 0)
  assert.ok(transfer.draft.account_id)
  assert.ok(transfer.draft.target_account_id)

  // Cambio: 0,06 USDT solo al vender USDT.
  const cambioVenta = parseVoiceCommand('Cambié 100 USDT a bolívares a 52,30', state)
  assert.equal(cambioVenta.draft.fee_amount, 0.06)
  assert.equal(cambioVenta.draft.fee_currency, 'USDT')

  const cambioCompra = parseVoiceCommand('Cambié 5000 bolívares a USDT a 52,30', state)
  assert.equal(cambioCompra.draft.type, 'exchange')
  assert.equal(cambioCompra.draft.fee_amount, null)
  assert.equal(cambioCompra.draft.currency, 'VES')

  // Comisión explícita manda sobre el valor por defecto.
  const conComision = parseVoiceCommand(
    'Cambié 100 USDT a bolívares a 52,30 con comisión de 1',
    state
  )
  assert.equal(conComision.draft.fee_amount, 1)

  // Cuenta de origen en cambio: el saldo puede validarse después.
  const origen = parseVoiceCommand(
    'Cambié 100 USDT a bolívares a 52,30 desde binance',
    state
  )
  assert.equal(origen.draft.account_id, usdt.id)
  assert.equal(origen.draft.fee_amount, 0.06)
})

test('voz: "me pagaron" con deuda en contexto es cobro/abono', () => {
  const s = fresh()
  const usdt = s.accounts.find((a) => a.currency === 'USDT')
  // Sin `account_id` no se genera el desembolso (evita necesitar saldo).
  const cobrable = eng.createDebt({
    direction: 'receivable',
    creditor: 'María',
    description: 'Prestamo',
    total_amount: 100,
    currency: 'USDT',
    date: '2026-12-15',
    fee_amount: 0,
  }).debt
  assert.ok(usdt)
  const state = eng.loadLocalData()

  const cobro = parseVoiceCommand('Me pagaron 40 USDT de la deuda de María', state)
  assert.equal(cobro.draft.type, 'debt_collection')
  assert.equal(cobro.draft.debt_id, cobrable.id)
  assert.equal(cobro.draft.amount, 40)

  // Sin la deuda en los datos, vuelve a ser ingreso.
  const ingreso = parseVoiceCommand('Me pagaron 40 USDT de la deuda de María', {
    ...state,
    debts: [],
  })
  assert.equal(ingreso.draft.type, 'income')
})

test('voz: vocabulario para transcripción en la nube', () => {
  const terms = buildKeyterms({
    accounts: [{ name: 'Binance (USDT)' }, { name: 'Banco Banesco' }],
    savings_goals: [{ name: 'Laptop' }],
    debts: [{ creditor: 'Juan' }, { creditor: 'María' }],
    payment_methods: [{ name: 'Pago Móvil' }],
  })

  assert.ok(Array.isArray(terms))
  assert.ok(terms.includes('USDT'))
  assert.ok(terms.includes('BCV'))
  assert.ok(terms.includes('Binance (USDT)'))
  assert.ok(terms.includes('Laptop'))
  assert.ok(terms.includes('Juan'))
  assert.ok(terms.includes('María'))

  // Sin duplicados (ignorando mayúsculas) y con tope de 40.
  const lower = terms.map((t) => t.toLowerCase())
  assert.equal(new Set(lower).size, lower.length)
  assert.ok(terms.length <= 40)

  // Tolera datos vacíos o incompletos.
  const vacio = buildKeyterms()
  assert.ok(vacio.length > 0)
  assert.ok(vacio.every((t) => typeof t === 'string' && t.length > 0))

  const sucios = buildKeyterms({
    accounts: [{ name: '   ' }, { name: null }, {}],
    debts: [{ creditor: 'x'.repeat(60) }],
  })
  assert.ok(sucios.every((t) => t.trim() === t && t.length <= 40))
})

test('voz: cuenta por moneda y verbos en infinitivo', () => {
  const s = fresh()
  const expenseCat = s.categories.find((c) => c.type === 'expense')
  eng.createSavingsGoal({
    name: 'Cumpleanos Martiza',
    kind: 'goal',
    target_amount: 100,
    currency: 'USDT',
  })
  const state = eng.loadLocalData()

  // "abonar" (infinitivo) + meta: es aporte, no gasto.
  const usdtAcc = state.accounts.find((a) => a.currency === 'USDT')
  const stateGoal = state.savings_goals.find((g) => g.name === 'Cumpleanos Martiza')
  const aporte = parseVoiceCommand('Abonar 30 usdt a cumpleaños martiza', state)
  assert.equal(aporte.draft.type, 'savings_deposit')
  assert.equal(aporte.draft.savings_goal_id, stateGoal.id)
  assert.equal(aporte.draft.amount_currency, 'USDT')
  assert.equal(aporte.draft.account_id, usdtAcc.id)

  // Dólares BCV: es una tasa, no una cuenta. Se paga desde bolívares.
  const state2 = eng.loadLocalData()
  // Los IDs se leen del mismo estado que recibe el parser.
  const vesAcc = state2.accounts.find((a) => a.currency === 'VES')
  const bcv = parseVoiceCommand('Gasté 30 dólares al BCV en compras de la casa', state2)
  assert.equal(bcv.draft.type, 'expense')
  assert.equal(bcv.draft.currency, 'USD_BCV')
  assert.equal(bcv.draft.amount_currency, 'USD_BCV')
  assert.equal(bcv.draft.account_id, vesAcc.id)

  // Con la categoría dicha ("comida"), se reconoce.
  const bcvCat = parseVoiceCommand('Gasté 30 dólares al BCV en comida', state2)
  assert.equal(bcvCat.draft.currency, 'USD_BCV')
  assert.equal(bcvCat.draft.category_id, expenseCat.id)

  // Bolívares dichos: la cuenta en Bs. y sin conversión.
  const bs = parseVoiceCommand('Gasté 120 bolívares en comida', state2)
  assert.equal(bs.draft.amount_currency, 'VES')
  assert.equal(bs.draft.account_id, vesAcc.id)

  // "abonar a la deuda" sigue siendo pago de deuda, no ahorro.
  const debt = eng.createDebt({
    direction: 'payable',
    creditor: 'Juan',
    description: 'Prestamo',
    total_amount: 100,
    currency: 'USDT',
    date: '2026-12-15',
    fee_amount: 0,
  }).debt
  const pago = parseVoiceCommand('Abonar 50 a la deuda de Juan', eng.loadLocalData())
  assert.equal(pago.draft.type, 'debt_payment')
  assert.equal(pago.draft.debt_id, debt.id)

  // Deuda mencionada pero inexistente: pide elegirla y no cae en ahorro.
  const desconocida = parseVoiceCommand('Abonar 20 a la deuda del vecino', state)
  assert.equal(desconocida.draft.type, 'debt_payment')
  assert.ok(desconocida.missing.includes('deuda'))
  assert.equal(new Set(desconocida.missing).size, desconocida.missing.length)

  // Dos cuentas en Bs. y se dice BCV: no se adivina la cuenta.
  const multiple = {
    ...state,
    accounts: [...state.accounts, { id: 'otra', name: 'Otro banco', currency: 'VES' }],
  }
  const ambiguo = parseVoiceCommand('Gasté 30 dólares al BCV en comida', multiple)
  assert.equal(ambiguo.draft.account_id, null)
  assert.ok(ambiguo.warnings.some((w) => w.includes('varias cuentas')))
})

test('voz: fecha dicha en voz', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  const iso = /^\d{4}-\d{2}-\d{2}$/

  const hoy = new Date()
  const isoHoy = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(
    hoy.getDate()
  ).padStart(2, '0')}`

  // Sin fecha: hoy.
  assert.equal(parseVoiceCommand('Gasté 30 bolívares en comida', state).draft.date, isoHoy)

  // "12 de diciembre" (mes anterior a hoy debe ser del año actual).
  const dic = parseVoiceCommand('Gasté 30 bolívares el 12 de diciembre', state).draft.date
  assert.match(dic, iso)
  assert.ok(dic.endsWith('-12-12'))

  // Con año explícito.
  const conAnio = parseVoiceCommand('Gasté 30 bolívares el 12 de diciembre de 2025', state)
  assert.equal(conAnio.draft.date, '2025-12-12')

  // Numérica con año.
  const numerica = parseVoiceCommand('Gasté 30 bolívares el 12/12/2026', state)
  assert.equal(numerica.draft.date, '2026-12-12')

  // "ayer" y "hace 3 días".
  const ayer = parseVoiceCommand('Gasté 30 bolívares ayer', state)
  assert.match(ayer.draft.date, iso)
  assert.notEqual(ayer.draft.date, isoHoy)

  const hace = parseVoiceCommand('Gasté 30 bolívares hace 3 días', state)
  assert.match(hace.draft.date, iso)
  assert.notEqual(hace.draft.date, isoHoy)

  // La fecha no debe romper el monto ni la moneda.
  const completa = parseVoiceCommand('Gasté 30 dólares al BCV el 12 de diciembre', state)
  assert.equal(completa.draft.amount, 30)
  assert.equal(completa.draft.currency, 'USD_BCV')
  assert.equal(s.payment_methods.length > 0, true)
})

test('métodos: Tarjeta disponible por defecto', () => {
  const s = fresh()
  const card = s.payment_methods.find((m) => m.kind === 'card')
  assert.ok(card, 'debe existir el método Tarjeta')
  assert.equal(card.name, 'Tarjeta')
  assert.equal(card.currency, null)
  assert.equal(card.fee_type, 'none')
  // No se duplica al recargar el estado.
  const again = eng.loadLocalData()
  assert.equal(again.payment_methods.filter((m) => m.kind === 'card').length, 1)
})

test('respaldo: exportar e importar JSON', () => {
  const s = fresh()
  const payload = buildBackupFile(s, 'test@ejemplo.com')
  assert.equal(payload.app, 'finanzas-app')
  assert.equal(payload.account, 'test@ejemplo.com')
  assert.ok(Array.isArray(payload.data.movements))

  // Ida y vuelta.
  const parsed = parseBackupFile(JSON.stringify(payload))
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.accounts.length, s.accounts.length)
  assert.equal(parsed.count.accounts, s.accounts.length)

  // Archivos inválidos.
  assert.equal(parseBackupFile('no es json').ok, false)
  assert.equal(parseBackupFile('{"app":"otra"}').ok, false)
  assert.equal(
    parseBackupFile(JSON.stringify({ app: 'finanzas-app', data: { accounts: [] } })).ok,
    false
  )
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

test('recordatorios: vencidas, hoy y próximos 3 días por defecto', () => {
  const today = '2026-12-17'
  const debts = [
    { id: 'vencida', total_amount: 100, due_date: '2026-12-15' },
    { id: 'hoy', total_amount: 80, due_date: '2026-12-17' },
    { id: 'proxima', total_amount: 60, due_date: '2026-12-20' },
    { id: 'lejana', total_amount: 40, due_date: '2026-12-27' },
    { id: 'pagada', total_amount: 50, due_date: '2026-12-18' },
    {
      id: 'archivada',
      total_amount: 30,
      due_date: '2026-12-18',
      archived_at: '2026-01-01T00:00:00.000Z',
    },
    { id: 'sin-fecha', total_amount: 20, due_date: null },
  ]
  const movements = [
    {
      id: 'pago',
      debt_id: 'pagada',
      type: 'debt_payment',
      status: 'posted',
      debt_amount: 50,
      date: '2026-12-16',
      created_at: '2026-12-16T10:00:00.000Z',
    },
  ]
  const states = selectors.getDebtStatesMap(debts, movements)

  // Por defecto solo avisa con 3 días o menos de antelación.
  const defaultUpcoming = selectors.getUpcomingDebts(debts, states, today)
  assert.deepEqual(defaultUpcoming.map((d) => d.id), ['vencida', 'hoy', 'proxima'])
  assert.deepEqual(defaultUpcoming.map((d) => d.daysLeft), [-2, 0, 3])
  assert.equal(defaultUpcoming[0].remaining, 100)

  // La deuda a 10 días queda fuera incluso con un margen de 5.
  assert.deepEqual(
    selectors.getUpcomingDebts(debts, states, today, 5).map((d) => d.id),
    ['vencida', 'hoy', 'proxima']
  )

  const upcoming = selectors.getUpcomingDebts(debts, states, today, 7)
  assert.deepEqual(upcoming.map((d) => d.id), ['vencida', 'hoy', 'proxima'])

  // Con maxDays = 0 solo quedan vencidas y las de hoy
  assert.deepEqual(
    selectors.getUpcomingDebts(debts, states, today, 0).map((d) => d.id),
    ['vencida', 'hoy']
  )
})

test('cambio: cuentas y comisión por defecto', () => {
  const accounts = [
    { id: 'pm', name: 'Pago Móvil', currency: 'VES' },
    { id: 'bdv', name: 'Banco de Venezuela', currency: 'VES' },
    { id: 'wallet', name: 'Billetera', currency: 'USDT' },
    { id: 'binance', name: 'Binance', currency: 'USDT' },
  ]
  assert.deepEqual(fees.getExchangeDefaultAccounts(accounts, 'USDT_VES'), {
    originId: 'binance',
    targetId: 'bdv',
  })
  assert.deepEqual(fees.getExchangeDefaultAccounts(accounts, 'VES_USDT'), {
    originId: 'bdv',
    targetId: 'binance',
  })

  // Sin nombres reconocibles cae a la primera cuenta de cada moneda
  const renamed = [
    { id: 'u1', name: 'Cuenta A', currency: 'USDT' },
    { id: 'v1', name: 'Cuenta B', currency: 'VES' },
  ]
  assert.deepEqual(fees.getExchangeDefaultAccounts(renamed, 'USDT_VES'), {
    originId: 'u1',
    targetId: 'v1',
  })

  // Las archivadas no se usan como default
  const withArchived = [
    {
      id: 'bin-old',
      name: 'Binance viejo',
      currency: 'USDT',
      archived_at: '2026-01-01T00:00:00.000Z',
    },
    { id: 'u2', name: 'Otra USDT', currency: 'USDT' },
    { id: 'v2', name: 'Otra Bs.', currency: 'VES' },
  ]
  assert.deepEqual(fees.getExchangeDefaultAccounts(withArchived, 'USDT_VES'), {
    originId: 'u2',
    targetId: 'v2',
  })

  assert.equal(fees.getExchangeDefaultFee('USDT'), 0.06)
  assert.equal(fees.getExchangeDefaultFee('VES'), 0)
})

test('transferencia: sin método ni comisión entre cuentas', () => {
  const s = fresh()
  const origin = s.accounts.find((a) => a.currency === 'VES')
  const target = eng.createAccount({ name: 'Banco destino', currency: 'VES' })

  eng.createMovement({
    type: 'adjustment_in',
    amount: 100,
    currency: 'VES',
    account_id: origin.id,
    fee_amount: 0,
    note: 'fondo',
  })

  const res = eng.createMovement({
    type: 'transfer',
    amount: 40,
    currency: 'VES',
    account_id: origin.id,
    target_account_id: target.id,
    fee_amount: 0,
  })

  assert.equal(res.movement.method_id, null)
  assert.equal(res.movement.fee_amount, 0)
  assert.equal(res.legs.find((l) => l.account_id === origin.id).delta, -40)
  assert.equal(res.legs.find((l) => l.account_id === target.id).delta, 40)
})

test('filtros de movimientos: categoría, sin categoría y combinaciones', () => {
  const today = '2026-12-17'
  const movements = [
    { id: 'a', date: '2026-12-17', type: 'expense', status: 'posted', category_id: 'food', created_at: '2026-12-17T10:00:00.000Z' },
    { id: 'b', date: '2026-12-16', type: 'expense', status: 'posted', category_id: null, created_at: '2026-12-16T10:00:00.000Z' },
    { id: 'c', date: '2026-12-15', type: 'income', status: 'posted', category_id: 'food', created_at: '2026-12-15T10:00:00.000Z' },
    { id: 'd', date: '2026-12-14', type: 'debt_payment', status: 'posted', category_id: null, created_at: '2026-12-14T10:00:00.000Z' },
    { id: 'e', date: '2026-12-13', type: 'expense', status: 'voided', category_id: 'food', created_at: '2026-12-13T10:00:00.000Z' },
    { id: 'f', date: '2026-11-30', type: 'expense', status: 'posted', category_id: 'food', created_at: '2026-11-30T10:00:00.000Z' },
  ]
  const ids = (list) => list.map((m) => m.id)

  assert.deepEqual(ids(selectors.getVisibleMovements(movements, { category: 'food' }, today)), [
    'a',
    'c',
    'f',
  ])
  assert.deepEqual(ids(selectors.getVisibleMovements(movements, { category: 'none' }, today)), [
    'b',
    'd',
  ])
  assert.deepEqual(
    ids(selectors.getVisibleMovements(movements, { category: 'none', type: 'debt' }, today)),
    ['d']
  )
  assert.deepEqual(
    ids(selectors.getVisibleMovements(movements, { type: 'expense', period: 'week' }, today)),
    ['a', 'b']
  )
  assert.deepEqual(ids(selectors.getVisibleMovements(movements, { period: 'month' }, today)), [
    'a',
    'b',
    'c',
    'd',
  ])
  assert.deepEqual(
    ids(selectors.getVisibleMovements(movements, { period: 'month', includeVoided: true }, today)),
    ['a', 'b', 'c', 'd', 'e']
  )
})

test('privacidad: montos enmascarados por moneda', () => {
  assert.equal(privacy.maskCurrency('USDT'), '•••• USDT')
  assert.equal(privacy.maskCurrency('VES'), 'Bs. ••••')
  assert.equal(privacy.maskCurrency('USD_BCV'), '$ •••• BCV')

  assert.equal(privacy.formatMoney(1234.5, 'VES', { hidden: true }), 'Bs. ••••')
  assert.equal(privacy.formatMoney(-50, 'USDT', { hidden: true, signed: true }), '-•••• USDT')
  assert.equal(privacy.formatMoney(50, 'USD_BCV', { hidden: true, signed: true }), '+$ •••• BCV')

  // Sin ocultar, formatea normal y nunca mete el mask
  const visibleVes = privacy.formatMoney(10, 'VES')
  assert.ok(visibleVes.startsWith('Bs.'))
  assert.ok(!visibleVes.includes('••••'))
  assert.ok(!privacy.formatMoney(10, 'USD_BCV').includes('••••'))
  assert.ok(!privacy.formatMoney(10, 'USDT').includes('••••'))

  privacy.writeHideAmounts(true)
  assert.equal(privacy.readHideAmounts(), true)
  privacy.writeHideAmounts(false)
  assert.equal(privacy.readHideAmounts(), false)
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

// ---------------------------------------------------------------------------
// Fase 1: varios movimientos en una sola frase
// ---------------------------------------------------------------------------

test('voz múltiple: cinco operaciones en una frase', () => {
  const s = fresh()
  eng.createDebt({
    direction: 'payable',
    creditor: 'Maritza',
    description: 'prestamo',
    total_amount: 100,
    currency: 'USDT',
  })
  const state = eng.loadLocalData()
  assert.ok(s)

  const frase =
    'Gasté 5$ a Vivian por un yogur, gasté 5$ a Celina por gasto hormiga, compré una comida de 30$ BCV, aboné 30 USDT a Maritza y cambié 30 USDT a 1089,32'
  const r = parseVoiceCommands(frase, state)

  assert.equal(r.segments.length, 5)
  assert.deepEqual(
    r.segments.map((seg) => seg.draft.type),
    ['expense', 'expense', 'expense', 'debt_payment', 'exchange']
  )
  assert.deepEqual(
    r.segments.map((seg) => seg.draft.amount),
    [5, 5, 30, 30, 30]
  )
  assert.deepEqual(
    r.segments.slice(0, 3).map((seg) => seg.draft.currency),
    ['USD_BCV', 'USD_BCV', 'USD_BCV']
  )
  assert.equal(r.segments[3].draft.debt_id, state.debts[0].id)
  assert.equal(r.segments[4].draft.rate_used, 1089.32)
  // Los gastos quedan completos; el cambio aún necesita saber desde qué cuenta.
  assert.ok(r.segments.slice(0, 4).every((seg) => seg.missing.length === 0))
  assert.deepEqual(r.segments[4].missing, ['cuenta'])
  // Los cambios se guardan primero para que los gastos tengan saldo.
  assert.equal(r.order[0], 4)
})

test('voz múltiple: no parte números en palabras ni un solo movimiento', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)

  const solo = 'Gasté cincuenta y tres dólares BCV en transporte'
  const uno = parseVoiceCommands(solo, state)
  assert.equal(uno.segments.length, 1)
  assert.equal(uno.segments[0].draft.amount, 53)
  // Igual que el parser de un solo movimiento.
  assert.deepEqual(uno.segments[0].draft, parseVoiceCommand(solo, state).draft)

  const dos = 'Gasté 10 dólares BCV en comida y 20 dólares BCV en transporte'
  const multi = parseVoiceCommands(dos, state)
  assert.equal(multi.segments.length, 1)
  assert.equal(multi.segments[0].draft.amount, 10)

  const conY = 'Pagué 5$ a Vivian y también 5$ a Celina'
  const cortado = parseVoiceCommands(conY, state)
  assert.equal(cortado.segments.length, 2)
})

test('voz múltiple: orden de guardado y tope de segmentos', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)

  const dosCambios = 'Cambié 10 USDT a 50 y gasté 5 dólares BCV en comida'
  const r = parseVoiceCommands(dosCambios, state)
  assert.equal(r.segments.length, 2)
  assert.deepEqual(r.order, [0, 1])

  const muchos = Array.from({ length: 10 }, (_, i) => `Gasté ${i + 1} dólares BCV en comida`).join(', ')
  const tope = parseVoiceCommands(muchos, state)
  assert.ok(tope)
  assert.equal(tope.segments.length, 8)
  assert.ok(tope.warnings.some((w) => w.includes('agrupé')))
})

test('voz múltiple: nota con persona y motivo por segmento', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)

  const r = parseVoiceCommands(
    'Gasté 5$ a Vivian por un yogur y gasté 5$ a Celina por gasto hormiga',
    state
  )
  assert.equal(r.segments.length, 2)
  assert.match(r.segments[0].draft.note, /Vivian/i)
  assert.match(r.segments[0].draft.note, /yogur/i)
  assert.match(r.segments[1].draft.note, /Celina/i)
  assert.match(r.segments[1].draft.note, /hormiga/i)
  // La categoría no se copia entre segmentos.
  assert.notEqual(r.segments[0].draft.category_id, undefined)
})

test('voz múltiple: "en + motivo" también se guarda como nota', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)

  const soloMotivo = parseVoiceCommands('Gasté 5 dólares BCV en un yogur ayer', state)
  assert.equal(soloMotivo.segments[0].draft.note, 'yogur')

  const conPersona = parseVoiceCommands(
    'Gasté 5 dólares BCV en un yogur a Vivian con pago móvil',
    state
  )
  assert.match(conPersona.segments[0].draft.note, /Vivian/i)
  assert.match(conPersona.segments[0].draft.note, /yogur/i)
  // El método de pago no debe colarse en la nota.
  assert.doesNotMatch(conPersona.segments[0].draft.note, /pago movil/i)

  // Si el motivo es exactamente la categoría detectada, no se duplica.
  const conCategoria = parseVoiceCommands('Compré 30 dólares BCV en comida', state)
  assert.equal(conCategoria.segments[0].draft.note, '')
})

test('voz múltiple: hereda el tipo cuando falta el verbo', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)

  const r = parseVoiceCommands(
    'Gasté 5 dólares BCV a Vivian por un yogur y otra a Celina por gasto hormiga',
    state
  )
  assert.equal(r.segments.length, 2)
  assert.ok(r.segments.every((seg) => seg.draft.type === 'expense'))
  assert.equal(r.segments[0].draft.amount, 5)
  // La segunda operación no repite el monto: se pide completarlo.
  assert.equal(r.segments[1].draft.amount, null)
  assert.ok(r.segments[1].missing.includes('monto'))
})

test('voz múltiple: "pago movil" y verbos sustantivados no son movimientos', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)

  const casos = [
    'Gasté 5 dólares pago móvil',
    'Gasté 5 dólares con pago móvil',
    'Recibí un pago de 50 USDT',
    'Hice un abono de 30 USDT a Maritza',
  ]
  for (const frase of casos) {
    const r = parseVoiceCommands(frase, state)
    assert.equal(r.segments.length, 1, frase)
  }

  // "pago móvil" en medio de una frase con dos operaciones reales.
  const dos = parseVoiceCommands(
    'Pagué 10 dólares BCV con pago móvil y compré 20 dólares BCV en comida',
    state
  )
  assert.equal(dos.segments.length, 2)
  assert.deepEqual(
    dos.segments.map((seg) => seg.draft.amount),
    [10, 20]
  )
})

test('voz múltiple: las fechas sueltas no crean movimientos vacíos', async () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)

  const casos = [
    'Gasté 5 dólares BCV a Vivian por un yogur, ayer.',
    'Ayer gasté 5 dólares BCV en un yogur',
    'el lunes gasté 5 dólares BCV en comida',
    'Gasté 5 dólares BCV en comida el lunes',
  ]
  for (const frase of casos) {
    const r = parseVoiceCommands(frase, state)
    assert.equal(r.segments.length, 1, frase)
    assert.equal(r.segments[0].draft.amount, 5, frase)
  }

  // La fecha se aplica al movimiento, no a una tarjeta aparte.
  const fmt = await import('../src/lib/formatters.js')
  const ayer = parseVoiceCommands('Gasté 5 dólares BCV en un yogur, ayer.', state)
  assert.notEqual(ayer.segments[0].draft.date, fmt.todayISO())

  const diciembre = parseVoiceCommands('el 12 de diciembre gasté 5 dólares en comida', state)
  assert.equal(diciembre.segments.length, 1)
  assert.match(diciembre.segments[0].draft.date, /-12-12$/)
})

test('voz: protocolo tolerante (nota, orden de cuentas, conectores, dólares)', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)
  const binance = s.accounts.find((a) => a.currency === 'USDT')
  const vesAccounts = s.accounts.filter((a) => a.currency === 'VES')

  // 1. La nota se guarda también dictando un solo movimiento.
  const unico = parseVoiceCommand('Gasté 5 dólares BCV por un yogur', state)
  assert.match(unico.draft.note, /yogur/i)

  // 2. La categoría no se cuela en la nota.
  const cat = state.categories.find((c) => c.type === 'expense' && !c.is_system)
  if (cat) {
    const conCat = parseVoiceCommand(`Gasté 5 dólares BCV en ${cat.name} por un yogur`, state)
    assert.match(conCat.draft.note, /yogur/i)
    assert.doesNotMatch(conCat.draft.note, new RegExp(cat.name, 'i'))
  }

  // 3. Origen y destino siguen el orden en que se dictan, no el del catálogo.
  if (vesAccounts.length > 0 && binance) {
    const ves = vesAccounts[0]
    const mover = parseVoiceCommand(`Transferí 10 USDT de ${binance.name} a ${ves.name}`, state)
    assert.equal(mover.draft.type, 'transfer')
    assert.equal(mover.draft.account_id, binance.id)
    assert.equal(mover.draft.target_account_id, ves.id)

    const volver = parseVoiceCommand(`Transferí 10 bolívares de ${ves.name} a ${binance.name}`, state)
    assert.equal(volver.draft.account_id, ves.id)
    assert.equal(volver.draft.target_account_id, binance.id)
  }

  // 4. "Primero/segundo" separan operaciones sin crear tarjetas vacías.
  const orden = parseVoiceCommands(
    'Primero gasté 5 USDT en yogur, segundo recibí 100 USDT de salario',
    state
  )
  assert.equal(orden.segments.length, 2)
  assert.deepEqual(
    orden.segments.map((seg) => seg.draft.type),
    ['expense', 'income']
  )

  // 5. "Dólares" no se marca ambiguo cuando solo hay una cuenta de bolívares.
  if (vesAccounts.length > 0) {
    for (const a of vesAccounts.slice(1)) {
      eng.updateAccount({ account_id: a.id, archived: true })
    }
    const unica = eng.loadLocalData()
    const dolares = parseVoiceCommand('Pagué 20 dólares a la deuda de Cashea', {
      ...unica,
      debts: [
        {
          id: 'deuda-x',
          creditor: 'Cashea',
          description: 'Celular',
          direction: 'payable',
          total_amount: 100,
          currency: 'USD_BCV',
          archived_at: null,
        },
      ],
    })
    assert.equal(dolares.draft.type, 'debt_payment')
    assert.equal(dolares.draft.debt_id, 'deuda-x')
    assert.equal(dolares.draft.currency, 'USD_BCV')
    assert.deepEqual(dolares.missing, [])
  }
})

test('voz: no ofrece deudas saldadas ni metas completadas', () => {
  const s = fresh()
  const usdt = s.accounts.find((a) => a.currency === 'USDT')
  const debt = eng.createDebt({
    direction: 'payable',
    creditor: 'Cashea',
    description: 'Celular',
    total_amount: 50,
    currency: 'USDT',
    date: '2026-12-01',
    fee_amount: 0,
  }).debt
  const goal = eng.createSavingsGoal({
    name: 'Laptop',
    kind: 'goal',
    target_amount: 100,
    currency: 'USDT',
  }).goal
  // Se salda la deuda y se completa la meta.
  eng.createMovement({
    type: 'income',
    amount: 500,
    currency: 'USDT',
    account_id: usdt.id,
    date: '2026-12-01',
    fee_amount: 0,
    rate_used: 1,
  })
  eng.createMovement({
    type: 'debt_payment',
    amount: 50,
    currency: 'USDT',
    account_id: usdt.id,
    debt_id: debt.id,
    date: '2026-12-02',
    fee_amount: 0,
    rate_used: 1,
  })
  eng.createMovement({
    type: 'savings_deposit',
    amount: 100,
    currency: 'USDT',
    account_id: usdt.id,
    savings_goal_id: goal.id,
    date: '2026-12-02',
    fee_amount: 0,
    rate_used: 1,
  })

  const state = eng.loadLocalData()
  const pago = parseVoiceCommand('Pagué 20 USDT a la deuda de Cashea', state)
  assert.equal(pago.draft.debt_id, null)
  assert.ok(pago.missing.includes('deuda'))
  assert.ok(pago.warnings.some((w) => w.includes('saldada')))

  const aporte = parseVoiceCommand('Aporté 10 USDT a la meta Laptop', state)
  assert.equal(aporte.draft.savings_goal_id, null)
  assert.ok(aporte.missing.includes('apartado'))
  assert.ok(aporte.warnings.some((w) => w.includes('meta')))
})

test('voz: un abono mayor al restante se rechaza', () => {
  const s = fresh()
  const usdt = s.accounts.find((a) => a.currency === 'USDT')
  const debt = eng.createDebt({
    direction: 'payable',
    creditor: 'Cashea',
    description: 'Celular',
    total_amount: 50,
    currency: 'USDT',
    date: '2026-12-01',
    fee_amount: 0,
  }).debt
  const state = eng.loadLocalData()
  const r = parseVoiceCommand('Pagué 80 USDT a la deuda de Cashea', state)
  assert.equal(r.draft.type, 'debt_payment')
  assert.equal(r.draft.debt_id, debt.id)
  // El formulario de revisión bloquea el exceso antes de guardar.
  assert.throws(
    () =>
      eng.createMovement({
        type: 'debt_payment',
        amount: 80,
        currency: 'USDT',
        account_id: usdt.id,
        debt_id: debt.id,
        date: '2026-12-02',
        fee_amount: 0,
        rate_used: 1,
      }),
    /supera/i
  )
})

test('voz múltiple: los días de la semana se resuelven a su fecha', () => {
  const s = fresh()
  const state = eng.loadLocalData()
  assert.ok(s)

  const lunes = parseVoiceCommands('el lunes gasté 5 dólares BCV en comida', state)
  assert.equal(lunes.segments.length, 1)
  assert.equal(lunes.segments[0].draft.date, isoForWeekday(1))

  // La fecha al final también aplica.
  const alFinal = parseVoiceCommands('Gasté 5 dólares BCV en comida el lunes', state)
  assert.equal(alFinal.segments[0].draft.date, isoForWeekday(1))

  const pasado = parseVoiceCommands('el viernes pasado gasté 5 dólares BCV', state)
  assert.equal(pasado.segments.length, 1)
  assert.equal(pasado.segments[0].draft.date, isoForWeekday(5))

  // Dos días distintos en la misma frase: cada uno con su fecha y sin texto
  // sobrante pegado al movimiento anterior.
  const dos = parseVoiceCommands(
    'El lunes gasté 5 dólares BCV y el martes gasté 7 dólares BCV',
    state
  )
  assert.equal(dos.segments.length, 2)
  assert.equal(dos.segments[0].draft.date, isoForWeekday(1))
  assert.equal(dos.segments[1].draft.date, isoForWeekday(2))
  assert.doesNotMatch(dos.segments[0].transcript, /martes/)
})

test('voz: el monto no se confunde con el artículo "un"', () => {
  // Regresión: "hice un gasto de 1000 bolívares" elegía el artículo (1).
  const casos = [
    'Hice un gasto de 1000 bolívares.',
    'Hice un gasto de mil bolívares.',
    'gasté 1000 bolívares',
    'gasté mil bolívares',
    'registra una compra de 2500 bolívares',
  ]
  for (const t of casos) {
    const r = parseVoiceCommand(t, {})
    assert.equal(r.draft.amount, t.includes('2500') ? 2500 : 1000, t)
    assert.equal(r.draft.amount_currency, 'VES', t)
  }

  // El artículo sí es monto cuando acompaña a una moneda.
  assert.equal(parseVoiceCommand('un dólar bcv', {}).draft.amount, 1)
  assert.equal(parseVoiceCommand('una bolívar', {}).draft.amount, 1)
})

test('voz: la puntuación final no impide detectar la moneda', () => {
  const conPunto = parseVoiceCommand('gasté 1000 bolívares.', {})
  const sinPunto = parseVoiceCommand('gasté 1000 bolívares', {})
  assert.deepEqual(
    [conPunto.draft.amount, conPunto.draft.amount_currency],
    [sinPunto.draft.amount, sinPunto.draft.amount_currency]
  )
  assert.equal(conPunto.draft.amount_currency, 'VES')
})
