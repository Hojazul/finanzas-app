import { supabase, isSupabaseConfigured } from './supabase'

const LOCAL_KEY = 'finanzas_app_local_data_v1'

const DEFAULT_DATA = {
  accounts: [
    { id: 'acc-binance', name: 'Binance (USDT)', currency: 'USDT', balance: 0 },
    { id: 'acc-banco', name: 'Banco / Pago Móvil (Bs.)', currency: 'VES', balance: 0 },
  ],
  categories: [
    { id: 'cat-salario', name: 'Salario / Trabajo', type: 'income', color: '#10b981' },
    { id: 'cat-freelance', name: 'Freelance / Extra', type: 'income', color: '#06b6d4' },
    { id: 'cat-comida', name: 'Comida y Mercado', type: 'expense', color: '#f59e0b' },
    { id: 'cat-transporte', name: 'Transporte', type: 'expense', color: '#3b82f6' },
    { id: 'cat-servicios', name: 'Servicios / Internet', type: 'expense', color: '#8b5cf6' },
    { id: 'cat-salud', name: 'Salud', type: 'expense', color: '#ef4444' },
    { id: 'cat-gustos', name: 'Gustos / Salidas', type: 'expense', color: '#ec4899' },
  ],
  transactions: [],
  debts: [],
  debt_payments: [],
  savings_goals: [],
  savings_movements: [],
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export function loadLocalData() {
  const raw = localStorage.getItem(LOCAL_KEY)
  if (!raw) {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(DEFAULT_DATA))
    return structuredClone(DEFAULT_DATA)
  }
  try {
    return JSON.parse(raw)
  } catch {
    return structuredClone(DEFAULT_DATA)
  }
}

export function saveLocalData(data) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(data))
}

let inflightFetch = null

export async function fetchAllData(user) {
  if (!isSupabaseConfigured || !user) {
    return loadLocalData()
  }

  if (inflightFetch) {
    return inflightFetch
  }

  inflightFetch = (async () => {
    try {
      const [accounts, categories, transactions, debts, debtPayments, savingsGoals, savingsMovements] =
        await Promise.all([
          supabase.from('accounts').select('*').order('created_at', { ascending: true }),
          supabase.from('categories').select('*').order('created_at', { ascending: true }),
          supabase.from('transactions').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }),
          supabase.from('debts').select('*').order('created_at', { ascending: false }),
          supabase.from('debt_payments').select('*').order('paid_at', { ascending: false }),
          supabase.from('savings_goals').select('*').order('created_at', { ascending: true }),
          supabase.from('savings_movements').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }),
        ])

      // Si es usuario nuevo en Supabase sin cuentas/categorías, inicializamos las básicas
      let accList = accounts.data || []
      let catList = categories.data || []

      if (accList.length === 0) {
        const seedAcc = DEFAULT_DATA.accounts.map(({ name, currency, balance }) => ({
          user_id: user.id,
          name,
          currency,
          balance,
        }))
        const res = await supabase.from('accounts').insert(seedAcc).select()
        accList = res.data || []
      }

      if (catList.length === 0) {
        const seedCat = DEFAULT_DATA.categories.map(({ name, type, color }) => ({
          user_id: user.id,
          name,
          type,
          color,
        }))
        const res = await supabase.from('categories').insert(seedCat).select()
        catList = res.data || []
      }

      // Evitar mostrar categorías duplicadas si ya existían en la BD
      const seenCats = new Set()
      catList = catList.filter((c) => {
        const key = `${c.type}:${c.name}`
        if (seenCats.has(key)) return false
        seenCats.add(key)
        return true
      })

      return {
        accounts: accList,
        categories: catList,
        transactions: transactions.data || [],
        debts: debts.data || [],
        debt_payments: debtPayments.data || [],
        savings_goals: savingsGoals.data || [],
        savings_movements: savingsMovements.data || [],
      }
    } finally {
      inflightFetch = null
    }
  })()

  return inflightFetch
}

export async function insertRecord(table, record, user, localData) {
  if (!isSupabaseConfigured || !user) {
    const created = { id: uid(), ...record, created_at: new Date().toISOString() }
    const updated = { ...localData, [table]: [created, ...(localData[table] || [])] }
    saveLocalData(updated)
    return { created, updated }
  }

  const { data, error } = await supabase
    .from(table)
    .insert({ ...record, user_id: user.id })
    .select()
    .single()

  if (error) throw error
  return { created: data, updated: null }
}

export async function updateRecord(table, id, patch, user, localData) {
  if (!isSupabaseConfigured || !user) {
    const list = (localData[table] || []).map((item) =>
      item.id === id ? { ...item, ...patch } : item
    )
    const updated = { ...localData, [table]: list }
    saveLocalData(updated)
    return updated
  }

  const { error } = await supabase.from(table).update(patch).eq('id', id)
  if (error) throw error
  return null
}

export async function deleteRecord(table, id, user, localData) {
  if (!isSupabaseConfigured || !user) {
    const list = (localData[table] || []).filter((item) => item.id !== id)
    const updated = { ...localData, [table]: list }
    saveLocalData(updated)
    return updated
  }

  const { error } = await supabase.from(table).delete().eq('id', id)
  if (error) throw error
  return null
}
