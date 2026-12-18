import test from 'node:test'
import assert from 'node:assert/strict'

import { applyActionResult, tablesForKinds } from '../src/lib/optimistic.js'

const emptyData = () => ({
  accounts: [],
  categories: [],
  payment_methods: [],
  movements: [],
  movement_legs: [],
  debts: [],
  savings_goals: [],
})

const movement = (overrides = {}) => ({
  id: 'm1',
  type: 'expense',
  status: 'posted',
  date: '2026-12-18',
  amount: 10,
  currency: 'USDT',
  created_at: '2026-12-18T10:00:00.000Z',
  ...overrides,
})

const leg = (overrides = {}) => ({
  id: 'l1',
  movement_id: 'm1',
  account_id: 'acc1',
  delta: -10,
  currency: 'USDT',
  created_at: '2026-12-18T10:00:00.000Z',
  ...overrides,
})

test('optimistic: un movimiento nuevo se inserta y ordena por fecha/creación', () => {
  const data = {
    ...emptyData(),
    movements: [movement({ id: 'old', date: '2026-12-01' })],
  }
  const next = applyActionResult(
    data,
    'movement',
    { movement: movement(), legs: [leg()] },
    {}
  )
  assert.equal(next.movements.length, 2)
  assert.equal(next.movements[0].id, 'm1')
  assert.equal(next.movement_legs.length, 1)
})

test('optimistic: no duplica si la RPC ya se había aplicado (mismo id)', () => {
  const data = { ...emptyData(), movements: [movement()], movement_legs: [leg()] }
  const next = applyActionResult(data, 'movement', { movement: movement(), legs: [leg()] }, {})
  assert.equal(next.movements.length, 1)
  assert.equal(next.movement_legs.length, 1)
})

test('optimistic: anular solo cambia el estado del movimiento, sin borrarlo', () => {
  const data = { ...emptyData(), movements: [movement()] }
  const next = applyActionResult(
    data,
    'voidMovement',
    { movement: movement({ status: 'voided', void_reason: 'duplicado' }), legs: [leg()] },
    'm1'
  )
  assert.equal(next.movements.length, 1)
  assert.equal(next.movements[0].status, 'voided')
  assert.equal(next.movements[0].void_reason, 'duplicado')
})

test('optimistic: crear deuda con movimiento anidado pinta deuda y movimiento', () => {
  const debt = {
    id: 'd1',
    direction: 'payable',
    creditor: 'Banco',
    total_amount: 100,
    currency: 'USDT',
    created_at: '2026-12-18T10:05:00.000Z',
  }
  const result = {
    debt,
    movement: { movement: movement({ type: 'debt_borrow' }), legs: [leg()] },
  }
  const next = applyActionResult(emptyData(), 'debt', result, {})
  assert.equal(next.debts.length, 1)
  assert.equal(next.movements.length, 1)
  assert.equal(next.movement_legs.length, 1)
})

test('optimistic: crear deuda sin cuenta no crea movimiento', () => {
  const debt = { id: 'd1', total_amount: 100, currency: 'USDT', created_at: '2026-12-18T10:05:00.000Z' }
  const next = applyActionResult(emptyData(), 'debt', { debt, movement: null }, {})
  assert.equal(next.debts.length, 1)
  assert.equal(next.movements.length, 0)
})

test('optimistic: cerrar apartado archivado sin datos de meta lo archiva localmente', () => {
  const goal = { id: 'g1', name: 'Fondo', currency: 'USDT', created_at: '2026-12-01T00:00:00.000Z' }
  const data = { ...emptyData(), savings_goals: [goal] }
  const next = applyActionResult(data, 'closeGoal', { action: 'archived' }, 'g1')
  assert.equal(next.savings_goals.length, 1)
  assert.ok(next.savings_goals[0].archived_at)
})

test('optimistic: cerrar apartado que se elimina lo quita del estado', () => {
  const goal = { id: 'g1', name: 'Fondo', currency: 'USDT', created_at: '2026-12-01T00:00:00.000Z' }
  const data = { ...emptyData(), savings_goals: [goal] }
  const next = applyActionResult(data, 'closeGoal', { action: 'deleted' }, 'g1')
  assert.equal(next.savings_goals.length, 0)
})

test('optimistic: categorías y métodos se actualizan sin duplicar', () => {
  const cat = { id: 'c1', name: 'Comida', type: 'expense', created_at: '2026-12-01T00:00:00.000Z' }
  const data = { ...emptyData(), categories: [cat] }
  const renamed = { ...cat, name: 'Mercado' }
  const next = applyActionResult(data, 'category', renamed, 'c1')
  assert.equal(next.categories.length, 1)
  assert.equal(next.categories[0].name, 'Mercado')

  const method = { id: 'pm1', name: 'Efectivo', fee_type: 'none' }
  const withMethod = applyActionResult(next, 'paymentMethod', method, {})
  assert.equal(withMethod.payment_methods.length, 1)
  const updated = applyActionResult(withMethod, 'paymentMethod', { ...method, name: 'Caja' }, 'pm1')
  assert.equal(updated.payment_methods.length, 1)
  assert.equal(updated.payment_methods[0].name, 'Caja')
})

test('optimistic: resultados desconocidos dejan el estado intacto', () => {
  const data = { ...emptyData(), movements: [movement()] }
  assert.equal(applyActionResult(data, 'movement', null, {}), data)
  assert.equal(applyActionResult(data, 'desconocido', { id: 'x' }, {}), data)
})

test('optimistic: las cuentas nuevas respetan el orden de creación', () => {
  const older = { id: 'a1', name: 'Vieja', currency: 'USDT', created_at: '2026-12-01T00:00:00.000Z' }
  const newer = { id: 'a2', name: 'Nueva', currency: 'VES', created_at: '2026-12-18T00:00:00.000Z' }
  let next = applyActionResult(emptyData(), 'account', older, {})
  next = applyActionResult(next, 'account', newer, {})
  assert.deepEqual(
    next.accounts.map((a) => a.id),
    ['a1', 'a2']
  )
})

test('refetch selectivo: una categoría solo recarga categories', () => {
  assert.deepEqual(tablesForKinds('category'), ['categories'])
  assert.deepEqual(tablesForKinds('paymentMethod'), ['payment_methods'])
  assert.deepEqual(tablesForKinds('account'), ['accounts'])
  assert.deepEqual(tablesForKinds('deleteDebt'), ['debts'])
})

test('refetch selectivo: un movimiento incluye legs y los estados derivados', () => {
  const tables = tablesForKinds('movement')
  assert.ok(tables.includes('movements'))
  assert.ok(tables.includes('movement_legs'))
  assert.ok(tables.includes('debts'))
  assert.ok(tables.includes('savings_goals'))
  // Nunca se piden tablas que un movimiento no puede cambiar.
  assert.ok(!tables.includes('categories'))
  assert.ok(!tables.includes('payment_methods'))
  assert.ok(!tables.includes('accounts'))
})

test('refetch selectivo: crear deuda con cuenta recarga también movimientos', () => {
  const tables = tablesForKinds('debt')
  assert.ok(tables.includes('debts'))
  assert.ok(tables.includes('movements'))
  assert.ok(tables.includes('movement_legs'))
})

test('refetch selectivo: varias escrituras se unifican sin duplicados', () => {
  const merged = tablesForKinds(['category', 'paymentMethod', 'category'])
  assert.deepEqual(merged.sort(), ['categories', 'payment_methods'])
})

test('refetch selectivo: un tipo desconocido no fuerza recarga parcial', () => {
  assert.equal(tablesForKinds('desconocido'), null)
  assert.equal(tablesForKinds([]), null)
})
