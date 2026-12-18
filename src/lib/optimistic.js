/**
 * Aplicar a `data` el resultado que ya devuelve cada acción.
 *
 * Las escrituras (RPC de Supabase o motor local) responden con el registro
 * creado/actualizado. Antes, guardar esperaba una recarga completa de las 7
 * tablas (~1 s medido) solo para ver el cambio. Aquí ese cambio se pinta al
 * instante y la recarga pasa a segundo plano como red de seguridad.
 *
 * Reglas:
 * - Solo se aplican resultados con forma conocida; si algo no encaja, se deja
 *   el estado como estaba y la recarga en segundo plano lo corrige.
 * - Se respeta el orden en que la app muestra movimientos (fecha y creación
 *   descendente), igual que `fetchAllData`.
 */

/**
 * Tablas que cada escritura puede tocar.
 *
 * Sirve para que la recarga en segundo plano pida solo lo necesario en vez de
 * las 7 tablas (~1 s medido). Si una tabla falta en la lista, se deja el valor
 * optimista aplicado en pantalla hasta la siguiente recarga completa; por eso
 * el mapa es deliberadamente amplio donde hay dudas.
 *
 * `movement`: una RPC de movimiento escribe `movements` + `movement_legs` y,
 * según el tipo (debt_payment, savings_deposit…), toca `debts` o
 * `savings_goals`; se incluyen ambas para cubrirlo sin consultar más.
 * `debt`: `rpc_create_debt` con cuenta genera movimiento y legs.
 */
export const AFFECTED_TABLES = {
  movement: ['movements', 'movement_legs', 'debts', 'savings_goals'],
  movements: ['movements', 'movement_legs', 'debts', 'savings_goals'],
  voidMovement: ['movements', 'movement_legs', 'debts', 'savings_goals'],
  account: ['accounts'],
  deleteAccount: ['accounts', 'movements', 'movement_legs'],
  debt: ['debts', 'movements', 'movement_legs'],
  deleteDebt: ['debts'],
  goal: ['savings_goals'],
  closeGoal: ['savings_goals', 'movements', 'movement_legs'],
  category: ['categories'],
  deleteCategory: ['categories'],
  paymentMethod: ['payment_methods'],
  deletePaymentMethod: ['payment_methods'],
}

/** Devuelve las tablas a recargar para una o varias escrituras. */
export function tablesForKinds(kinds = []) {
  const set = new Set()
  const list = Array.isArray(kinds) ? kinds : [kinds]
  for (const kind of list) {
    for (const table of AFFECTED_TABLES[kind] || []) set.add(table)
  }
  return set.size > 0 ? [...set] : null
}

const byKeyDesc = (a, b, key = 'created_at') => {
  return String(b?.[key] || '').localeCompare(String(a?.[key] || ''))
}

function upsert(list, item, idKey = 'id') {
  if (!item?.id) return list
  const index = list.findIndex((entry) => entry[idKey] === item.id)
  if (index === -1) return [...list, item]
  const next = list.slice()
  next[index] = { ...list[index], ...item }
  return next
}

function removeById(list, id) {
  return list.filter((entry) => entry.id !== id)
}

/** Normaliza `{ movement, legs }` venga de RPC o del motor local. */
function readMovementResult(result) {
  if (!result || typeof result !== 'object') return null
  // RPC de deuda/apartado devuelve el movimiento anidado.
  if (result.movement && result.movement.movement) return result.movement.movement
  if (result.movement?.id) return result.movement
  if (result.id && result.amount !== undefined) return result
  return null
}

function readLegsResult(result) {
  if (!result || typeof result !== 'object') return []
  if (Array.isArray(result.legs)) return result.legs
  const inner = result.movement
  if (inner && Array.isArray(inner.legs)) return inner.legs
  return []
}

function readDeepMovement(result) {
  // rpc_create_debt / rpc_close_savings_goal pueden anidar el movimiento.
  if (!result || typeof result !== 'object') return null
  if (result.movement?.movement?.id) return result.movement.movement
  if (result.movement?.id) return result.movement
  return null
}

function readDeepLegs(result) {
  if (!result || typeof result !== 'object') return []
  if (Array.isArray(result.movement?.legs)) return result.movement.legs
  if (Array.isArray(result.legs)) return result.legs
  return []
}

function insertMovement(data, movement) {
  if (!movement?.id) return data
  if ((data.movements || []).some((m) => m.id === movement.id)) return data
  const movements = [movement, ...(data.movements || [])].sort((a, b) =>
    byKeyDesc(a, b)
  )
  return { ...data, movements }
}

function insertLegs(data, legs) {
  if (!Array.isArray(legs) || legs.length === 0) return data
  const existing = new Map((data.movement_legs || []).map((l) => [l.id, l]))
  for (const leg of legs) {
    if (leg?.id) existing.set(leg.id, { ...existing.get(leg.id), ...leg })
  }
  return { ...data, movement_legs: [...existing.values()] }
}

/** Aplica el resultado de una escritura concreta sobre el estado actual. */
export function applyActionResult(data, kind, result, payload) {
  if (!data || !result) return data

  switch (kind) {
    case 'movement': {
      const movement = readMovementResult(result)
      if (!movement) return data
      return insertLegs(insertMovement(data, movement), readLegsResult(result))
    }

    case 'movements': {
      // Lote: el resultado es una lista de respuestas de createMovement.
      let next = data
      for (const item of Array.isArray(result) ? result : []) {
        const movement = readMovementResult(item)
        if (!movement) continue
        next = insertLegs(insertMovement(next, movement), readLegsResult(item))
      }
      return next
    }

    case 'voidMovement': {
      const movement = readMovementResult(result)
      if (!movement) return data
      return {
        ...data,
        movements: (data.movements || []).map((m) =>
          m.id === movement.id ? { ...m, ...movement } : m
        ),
      }
    }

    case 'account': {
      if (!result?.id) return data
      const accounts = upsert(data.accounts || [], result).sort((a, b) =>
        String(a.created_at || '').localeCompare(String(b.created_at || ''))
      )
      return { ...data, accounts }
    }

    case 'deleteAccount': {
      if (!payload) return data
      return { ...data, accounts: removeById(data.accounts || [], payload) }
    }

    case 'debt': {
      const debt = result.debt || (result.id ? result : null)
      if (!debt?.id) return data
      const next = { ...data, debts: upsert(data.debts || [], debt).sort((a, b) => byKeyDesc(a, b)) }
      const movement = readDeepMovement(result)
      if (!movement) return next
      return insertLegs(insertMovement(next, movement), readDeepLegs(result))
    }

    case 'deleteDebt': {
      if (!payload) return data
      return { ...data, debts: removeById(data.debts || [], payload) }
    }

    case 'goal': {
      const goal = result.goal || (result.id ? result : null)
      if (!goal?.id) return data
      const savings_goals = upsert(data.savings_goals || [], goal).sort((a, b) =>
        String(a.created_at || '').localeCompare(String(b.created_at || ''))
      )
      return { ...data, savings_goals }
    }

    case 'closeGoal': {
      const action = result.action
      const goal = result.goal
      let next = data
      if (action === 'deleted' && payload) {
        next = { ...next, savings_goals: removeById(next.savings_goals || [], payload) }
      } else if (goal?.id) {
        next = {
          ...next,
          savings_goals: upsert(next.savings_goals || [], goal),
        }
      } else if (payload) {
        // La RPC responde solo `{ action: 'archived' }`: se archiva en local.
        next = {
          ...next,
          savings_goals: (next.savings_goals || []).map((g) =>
            g.id === payload ? { ...g, archived_at: g.archived_at || new Date().toISOString() } : g
          ),
        }
      }
      const movement = readDeepMovement(result)
      if (!movement) return next
      return insertLegs(insertMovement(next, movement), readDeepLegs(result))
    }

    case 'category': {
      if (!result?.id) return data
      const categories = upsert(data.categories || [], result).sort((a, b) =>
        String(a.created_at || '').localeCompare(String(b.created_at || ''))
      )
      return { ...data, categories }
    }

    case 'deleteCategory': {
      if (!payload) return data
      return { ...data, categories: removeById(data.categories || [], payload) }
    }

    case 'paymentMethod': {
      if (!result?.id) return data
      const payment_methods = upsert(data.payment_methods || [], result)
      return { ...data, payment_methods }
    }

    case 'deletePaymentMethod': {
      if (!payload) return data
      return { ...data, payment_methods: removeById(data.payment_methods || [], payload) }
    }

    default:
      return data
  }
}

