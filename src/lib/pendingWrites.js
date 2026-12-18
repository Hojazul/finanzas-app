/**
 * Cola de escrituras pendientes para cuando no hay red (Fase 5).
 *
 * Si el usuario guarda un movimiento sin conexión, la escritura no se pierde:
 * queda aquí y se reintenta al volver la red o al abrir la app otra vez.
 *
 * Reglas:
 * - Solo se encola lo que **puede** encolarse sin datos previos del servidor.
 *   Los movimientos llevan `client_id`, y las RPC son idempotentes respecto a
 *   ese id, así que un reintento no duplica.
 * - Las operaciones que dependen de un id generado en el servidor (editar o
 *   borrar una fila) no se encolan: quedan como error visible.
 * - La cola sobrevive a recargas porque vive en `localStorage`.
 */

const STORAGE_KEY = 'finanzas_pending_writes_v1'

/**
 * Claves `kind` que se pueden guardar offline sin riesgo de duplicar.
 *
 * Solo entran operaciones cuya RPC es idempotente por `client_id`
 * (`rpc_create_movement`, `rpc_create_debt`, `rpc_create_savings_goal`).
 * `rpc_create_account` no acepta `client_id`, y categorías/métodos usan un
 * insert directo: reintentarlos offline podría crear duplicados, así que se
 * quedan fuera y su fallo se muestra como error.
 */
export const OFFLINE_KINDS = new Set([
  'addMovement',
  'addDebt',
  'addGoal',
])

export function canQueueOffline(action) {
  return Boolean(action) && OFFLINE_KINDS.has(action)
}

function readRaw(storage) {
  if (!storage) return []
  try {
    const raw = storage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeRaw(storage, list) {
  if (!storage) return
  try {
    if (list.length === 0) storage.removeItem(STORAGE_KEY)
    else storage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // Sin espacio o modo restringido: la cola se queda en memoria.
  }
}

export function createPendingWrites(storage) {
  let items = readRaw(storage)

  const persist = (next) => {
    items = next
    writeRaw(storage, items)
    return items
  }

  return {
    all: () => items,
    size: () => items.length,
    enqueue({ action, run, payload, kind, label }) {
      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        action,
        run,
        payload,
        kind,
        label: label || '',
        createdAt: new Date().toISOString(),
        attempts: 0,
      }
      persist([...items, entry])
      return entry
    },
    remove(id) {
      return persist(items.filter((item) => item.id !== id))
    },
    update(id, patch) {
      return persist(items.map((item) => (item.id === id ? { ...item, ...patch } : item)))
    },
    clear() {
      return persist([])
    },
  }
}
