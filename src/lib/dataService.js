import { supabase, isSupabaseConfigured } from './supabase'
import { uid } from './ledger/constants'
import * as local from './ledger/localEngine'

export function isCloudMode(user) {
  return Boolean(isSupabaseConfigured && supabase && user)
}

function assertNoError(result, context) {
  if (result?.error) {
    const msg = result.error.message || 'Error de Supabase'
    throw new Error(
      context
        ? `${context}: ${msg}`
        : msg
    )
  }
  return result?.data
}

async function callRpc(name, params) {
  if (!supabase) throw new Error('Supabase no configurado')
  const { data, error } = await supabase.rpc(name, params)
  if (error) throw new Error(error.message || `Error ejecutando ${name}`)
  return data
}

// Orden en que se piden las tablas. También es el orden por defecto de
// `fetchTables`, así que pedir "todo" sigue siendo equivalente a `fetchAllData`.
export const TABLE_ORDER = [
  'accounts',
  'categories',
  'payment_methods',
  'movements',
  'movement_legs',
  'debts',
  'savings_goals',
]

// Una consulta por tabla, con el mismo orden que la app espera al pintar.
const TABLE_QUERIES = {
  accounts: () => supabase.from('accounts').select('*').order('created_at', { ascending: true }),
  categories: () =>
    supabase.from('categories').select('*').order('created_at', { ascending: true }),
  payment_methods: () =>
    supabase
      .from('payment_methods')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
  movements: () =>
    supabase
      .from('movements')
      .select('*')
      .order('date', { ascending: false })
      .order('created_at', { ascending: false }),
  movement_legs: () =>
    supabase.from('movement_legs').select('*').order('created_at', { ascending: true }),
  debts: () => supabase.from('debts').select('*').order('created_at', { ascending: false }),
  savings_goals: () =>
    supabase.from('savings_goals').select('*').order('created_at', { ascending: true }),
}

/**
 * Trae solo las tablas pedidas y devuelve un objeto parcial.
 *
 * Las escrituras ya aplican su resultado al estado (`optimistic.js`), así que
 * la recarga de fondo solo necesita corregir las tablas que esa escritura pudo
 * tocar. En modo local devuelve las mismas claves leyendo el motor local (no
 * hay red que ahorrar, solo se mantiene la misma forma de respuesta).
 */
export async function fetchTables(user, tables = TABLE_ORDER) {
  const wanted = TABLE_ORDER.filter((table) => tables.includes(table))
  if (wanted.length === 0) return {}

  if (!isCloudMode(user)) {
    const state = local.loadLocalData()
    const picked = {}
    for (const table of wanted) picked[table] = state[table] ?? []
    return picked
  }

  const results = await Promise.all(wanted.map((table) => TABLE_QUERIES[table]()))
  const context =
    'No se pudieron cargar los datos (revisa la conexión y el esquema de Supabase)'

  const loaded = {}
  wanted.forEach((table, index) => {
    loaded[table] = assertNoError(results[index], context)
  })
  return loaded
}

export async function fetchAllData(user) {
  return fetchTables(user, TABLE_ORDER)
}

// ---------------------------------------------------------------------------
// Cuentas
// ---------------------------------------------------------------------------
export async function createAccount(payload, user) {
  if (!isCloudMode(user)) return local.createAccount(payload)
  return callRpc('rpc_create_account', {
    p_name: payload.name,
    p_currency: payload.currency,
    p_opening_balance: Number(payload.opening_balance) || 0,
    p_opening_date: payload.opening_date || null,
  })
}

export async function updateAccount(payload, user) {
  if (!isCloudMode(user)) return local.updateAccount(payload)
  return callRpc('rpc_update_account', {
    p_account_id: payload.account_id,
    p_name: payload.name ?? null,
    p_archived: payload.archived ?? null,
    p_opening_balance:
      payload.opening_balance != null ? Number(payload.opening_balance) : null,
    p_opening_date: payload.opening_date ?? null,
  })
}

export async function deleteAccount(accountId, user) {
  if (!isCloudMode(user)) return local.deleteAccount(accountId)
  return callRpc('rpc_delete_account', { p_account_id: accountId })
}

// ---------------------------------------------------------------------------
// Movimientos
// ---------------------------------------------------------------------------
function movementRpcParams(payload) {
  return {
    p_type: payload.type,
    p_date: payload.date || null,
    p_amount: Number(payload.amount),
    p_currency: payload.currency,
    p_account_id: payload.account_id || null,
    p_target_account_id: payload.target_account_id || null,
    p_savings_goal_id: payload.savings_goal_id || null,
    p_debt_id: payload.debt_id || null,
    p_category_id: payload.category_id || null,
    p_method_id: payload.method_id || null,
    p_fee_amount: Number(payload.fee_amount) || 0,
    p_fee_currency: payload.fee_currency || null,
    p_rate_used: Number(payload.rate_used) > 0 ? Number(payload.rate_used) : 1,
    p_bcv_rate_used:
      payload.bcv_rate_used != null && Number(payload.bcv_rate_used) > 0
        ? Number(payload.bcv_rate_used)
        : null,
    p_note: payload.note || '',
    p_replenish: Boolean(payload.replenish),
    p_client_id: payload.client_id || uid(),
  }
}

export async function createMovement(payload, user) {
  const withClientId = { ...payload, client_id: payload.client_id || uid() }
  if (!isCloudMode(user)) return local.createMovement(withClientId)
  return callRpc('rpc_create_movement', movementRpcParams(withClientId))
}

export async function voidMovement(movementId, reason, user) {
  if (!isCloudMode(user)) return local.voidMovement(movementId, reason)
  return callRpc('rpc_void_movement', {
    p_movement_id: movementId,
    p_reason: reason || '',
  })
}

// ---------------------------------------------------------------------------
// Deudas
// ---------------------------------------------------------------------------
export async function createDebt(payload, user) {
  if (!isCloudMode(user)) return local.createDebt(payload)
  return callRpc('rpc_create_debt', {
    p_direction: payload.direction,
    p_creditor: payload.creditor,
    p_description: payload.description || '',
    p_total_amount: Number(payload.total_amount),
    p_currency: payload.currency,
    p_due_date: payload.due_date || null,
    p_account_id: payload.account_id || null,
    p_date: payload.date || null,
    p_rate_used: Number(payload.rate_used) > 0 ? Number(payload.rate_used) : 1,
    p_bcv_rate_used:
      payload.bcv_rate_used != null && Number(payload.bcv_rate_used) > 0
        ? Number(payload.bcv_rate_used)
        : null,
    p_method_id: payload.method_id || null,
    p_fee_amount: Number(payload.fee_amount) || 0,
    p_note: payload.note || '',
    p_client_id: payload.client_id || uid(),
  })
}

export async function updateDebt(payload, user) {
  if (!isCloudMode(user)) return local.updateDebt(payload)
  return callRpc('rpc_update_debt', {
    p_debt_id: payload.debt_id,
    p_creditor: payload.creditor ?? null,
    p_description: payload.description ?? null,
    p_total_amount:
      payload.total_amount != null ? Number(payload.total_amount) : null,
    p_currency: payload.currency ?? null,
    p_due_date: payload.due_date || null,
    p_clear_due: Boolean(payload.clear_due),
    p_archived: payload.archived ?? null,
  })
}

export async function deleteDebt(debtId, user) {
  if (!isCloudMode(user)) return local.deleteDebt(debtId)
  return callRpc('rpc_delete_debt', { p_debt_id: debtId })
}

// ---------------------------------------------------------------------------
// Ahorros / metas
// ---------------------------------------------------------------------------
export async function createSavingsGoal(payload, user) {
  if (!isCloudMode(user)) return local.createSavingsGoal(payload)
  return callRpc('rpc_create_savings_goal', {
    p_name: payload.name,
    p_kind: payload.kind || 'fund',
    p_target_amount:
      payload.target_amount != null ? Number(payload.target_amount) : null,
    p_currency: payload.currency || 'USDT',
    p_client_id: payload.client_id || uid(),
  })
}

export async function updateSavingsGoal(payload, user) {
  if (!isCloudMode(user)) return local.updateSavingsGoal(payload)
  return callRpc('rpc_update_savings_goal', {
    p_goal_id: payload.goal_id,
    p_name: payload.name ?? null,
    p_kind: payload.kind ?? null,
    p_target_amount:
      payload.target_amount != null ? Number(payload.target_amount) : null,
    p_currency: payload.currency ?? null,
  })
}

export async function closeSavingsGoal(payload, user) {
  if (!isCloudMode(user)) return local.closeSavingsGoal(payload)
  return callRpc('rpc_close_savings_goal', {
    p_goal_id: payload.goal_id,
    p_account_id: payload.account_id || null,
    p_method_id: payload.method_id || null,
    p_fee_amount: Number(payload.fee_amount) || 0,
    p_rate_used: Number(payload.rate_used) > 0 ? Number(payload.rate_used) : 1,
    p_bcv_rate_used:
      payload.bcv_rate_used != null && Number(payload.bcv_rate_used) > 0
        ? Number(payload.bcv_rate_used)
        : null,
    p_client_id: payload.client_id || uid(),
  })
}

// ---------------------------------------------------------------------------
// Categorías (CRUD directo)
// ---------------------------------------------------------------------------
export async function createCategory(category, user) {
  if (!isCloudMode(user)) return local.createCategory(category)
  const { data, error } = await supabase
    .from('categories')
    .insert({
      user_id: user.id,
      name: String(category.name || '').trim(),
      type: category.type,
      color: category.color || (category.type === 'income' ? '#067647' : '#b54708'),
      is_system: false,
    })
    .select()
    .single()
  if (error) {
    if (error.code === '23505') throw new Error('Ya existe una categoría con ese nombre')
    throw error
  }
  return data
}

export async function updateCategory(categoryId, patch, user) {
  if (!isCloudMode(user)) return local.updateCategory(categoryId, patch)
  const record = {}
  if (patch.name !== undefined) record.name = String(patch.name || '').trim()
  if (patch.type !== undefined) record.type = patch.type
  if (patch.color !== undefined) record.color = patch.color
  const { data, error } = await supabase
    .from('categories')
    .update(record)
    .eq('id', categoryId)
    .select()
    .single()
  if (error) {
    if (error.code === '23505') throw new Error('Ya existe una categoría con ese nombre')
    throw error
  }
  return data
}

export async function deleteCategory(categoryId, user) {
  if (!isCloudMode(user)) return local.deleteCategory(categoryId)
  const { error } = await supabase.from('categories').delete().eq('id', categoryId)
  if (error) throw error
  return { deleted: true }
}

// ---------------------------------------------------------------------------
// Métodos de pago (CRUD directo)
// ---------------------------------------------------------------------------
function normalizeMethodPayload(payload) {
  return {
    name: String(payload.name || '').trim(),
    kind: payload.kind || 'other',
    currency: payload.currency || null,
    fee_type: payload.fee_type || 'none',
    fee_value: Math.max(0, Number(payload.fee_value) || 0),
    min_fee: Math.max(0, Number(payload.min_fee) || 0),
    is_active: payload.is_active !== false,
    sort_order: Number(payload.sort_order) || 0,
  }
}

export async function createPaymentMethod(payload, user) {
  if (!isCloudMode(user)) return local.createPaymentMethod(payload)
  const record = normalizeMethodPayload(payload)
  const { data, error } = await supabase
    .from('payment_methods')
    .insert({ ...record, user_id: user.id })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updatePaymentMethod(id, patch, user) {
  if (!isCloudMode(user)) return local.updatePaymentMethod(id, patch)
  const record = {}
  if (patch.name !== undefined) record.name = String(patch.name).trim()
  if (patch.kind !== undefined) record.kind = patch.kind
  if (patch.currency !== undefined) record.currency = patch.currency || null
  if (patch.fee_type !== undefined) record.fee_type = patch.fee_type
  if (patch.fee_value !== undefined) record.fee_value = Math.max(0, Number(patch.fee_value) || 0)
  if (patch.min_fee !== undefined) record.min_fee = Math.max(0, Number(patch.min_fee) || 0)
  if (patch.is_active !== undefined) record.is_active = Boolean(patch.is_active)
  if (patch.sort_order !== undefined) record.sort_order = Number(patch.sort_order) || 0
  const { data, error } = await supabase
    .from('payment_methods')
    .update(record)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deletePaymentMethod(id, user) {
  if (!isCloudMode(user)) return local.deletePaymentMethod(id)
  const { error } = await supabase.from('payment_methods').delete().eq('id', id)
  if (error) throw error
  return { deleted: true }
}
