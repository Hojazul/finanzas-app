import test from 'node:test'
import assert from 'node:assert/strict'

import { backoffDelay, isTransientError, withRetry } from '../src/lib/retry.js'
import { canQueueOffline, createPendingWrites, OFFLINE_KINDS } from '../src/lib/pendingWrites.js'

// --- Reintentos ------------------------------------------------------------

test('retry: un error de red se considera transitorio', () => {
  assert.equal(isTransientError(new TypeError('Failed to fetch')), true)
  assert.equal(isTransientError(new Error('NetworkError when attempting to fetch')), true)
  assert.equal(isTransientError(new Error('timeout of 10000ms exceeded')), true)
  assert.equal(isTransientError({ status: 503, message: 'unavailable' }), true)
  assert.equal(isTransientError({ status: 429 }), true)
})

test('retry: un error de validación o permisos no se reintenta', () => {
  assert.equal(isTransientError(new Error('La comisión debe ser menor que el monto')), false)
  assert.equal(isTransientError(new Error('new row violates row-level security policy')), false)
  assert.equal(isTransientError({ status: 400, message: 'bad request' }), false)
  assert.equal(isTransientError({ status: 409, message: 'duplicate key' }), false)
  assert.equal(isTransientError(null), false)
})

test('retry: el backoff crece y respeta el techo', () => {
  assert.equal(backoffDelay(1, { jitter: false }), 400)
  assert.equal(backoffDelay(2, { jitter: false }), 800)
  assert.equal(backoffDelay(3, { jitter: false }), 1600)
  assert.equal(backoffDelay(10, { jitter: false, max: 4000 }), 4000)
  // Con jitter nunca sale del rango 75–125 % del valor base.
  const withJitter = backoffDelay(2, { base: 400 })
  assert.ok(withJitter >= 600 && withJitter <= 1000)
})

test('retry: reintenta un fallo transitorio y devuelve el resultado', async () => {
  let calls = 0
  const sleeps = []
  const result = await withRetry(
    async () => {
      calls += 1
      if (calls < 3) throw new TypeError('Failed to fetch')
      return 'ok'
    },
    { attempts: 3, sleep: async (ms) => sleeps.push(ms) }
  )
  assert.equal(result, 'ok')
  assert.equal(calls, 3)
  assert.equal(sleeps.length, 2)
})

test('retry: no reintenta un error definitivo', async () => {
  let calls = 0
  await assert.rejects(
    withRetry(
      async () => {
        calls += 1
        throw new Error('Saldo insuficiente')
      },
      { attempts: 3, sleep: async () => {} }
    ),
    /Saldo insuficiente/
  )
  assert.equal(calls, 1)
})

test('retry: se rinde tras agotar intentos', async () => {
  let calls = 0
  await assert.rejects(
    withRetry(
      async () => {
        calls += 1
        throw new TypeError('Failed to fetch')
      },
      { attempts: 2, sleep: async () => {} }
    ),
    /Failed to fetch/
  )
  assert.equal(calls, 2)
})

// --- Cola offline ----------------------------------------------------------

function fakeStorage() {
  const data = new Map()
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    size: () => data.size,
  }
}

test('offline: solo se encolan operaciones idempotentes por client_id', () => {
  assert.equal(canQueueOffline('addMovement'), true)
  assert.equal(canQueueOffline('addDebt'), true)
  assert.equal(canQueueOffline('addGoal'), true)
  // Sin `client_id` en la RPC/insert, reintentar podría duplicar.
  assert.equal(canQueueOffline('addAccount'), false)
  assert.equal(canQueueOffline('addCategory'), false)
  assert.equal(canQueueOffline('addPaymentMethod'), false)
  assert.equal(canQueueOffline('voidMovement'), false)
  assert.equal(canQueueOffline('deleteDebt'), false)
  assert.equal(canQueueOffline(undefined), false)
  assert.equal(OFFLINE_KINDS.size, 3)
})

test('offline: la cola sobrevive a "recargar" la app ', () => {
  const storage = fakeStorage()
  const queue = createPendingWrites(storage)
  const entry = queue.enqueue({
    action: 'addMovement',
    run: () => {},
    payload: { amount: 10 },
    kind: 'movement',
  })
  assert.equal(queue.size(), 1)

  // Nueva instancia = app recargada: lee de localStorage.
  const reloaded = createPendingWrites(storage)
  assert.equal(reloaded.size(), 1)
  assert.equal(reloaded.all()[0].id, entry.id)
})

test('offline: quitar entradas y vaciar deja el almacenamiento limpio', () => {
  const storage = fakeStorage()
  const queue = createPendingWrites(storage)
  const a = queue.enqueue({ action: 'addMovement', run: () => {}, payload: {} })
  const b = queue.enqueue({ action: 'addGoal', run: () => {}, payload: {} })
  assert.equal(queue.size(), 2)

  queue.remove(a.id)
  assert.equal(queue.size(), 1)
  assert.equal(queue.all()[0].id, b.id)
  assert.ok(storage.size() > 0)

  queue.clear()
  assert.equal(queue.size(), 0)
  assert.equal(storage.size(), 0)
})

test('offline: una entrada corrupta en storage no rompe la cola', () => {
  const storage = fakeStorage()
  storage.setItem('finanzas_pending_writes_v1', '{no es json')
  const queue = createPendingWrites(storage)
  assert.equal(queue.size(), 0)
  queue.enqueue({ action: 'addMovement', run: () => {}, payload: {} })
  assert.equal(queue.size(), 1)
})

test('offline: update conserva el resto de campos', () => {
  const storage = fakeStorage()
  const queue = createPendingWrites(storage)
  const entry = queue.enqueue({
    action: 'addMovement',
    run: () => {},
    payload: { amount: 10 },
    label: 'Movimiento',
  })
  const [updated] = queue.update(entry.id, { attempts: 2 })
  assert.equal(updated.attempts, 2)
  assert.equal(updated.label, 'Movimiento')
  assert.equal(updated.payload.amount, 10)
})
