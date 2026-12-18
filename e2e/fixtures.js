import { test as base, expect } from '@playwright/test'

/**
 * Fixtures de las pruebas E2E.
 *
 * 1. Siembra `localStorage` con datos ficticios antes de que arranque la app.
 * 2. Bloquea cualquier petición que no sea a localhost: si algo intenta hablar
 *    con Supabase o una API externa, la prueba falla con una lista de fugas.
 * 3. Fuerza modo local borrando la configuración de Supabase al vuelo.
 */

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Terceros que la app pide por diseño y que no son una fuga de datos:
 * Google Fonts (tipografía) y dolarapi (tasa BCV). Se abortan igual que el
 * resto para que la prueba sea determinista y offline, pero no cuentan como
 * fallo. Cualquier otro dominio —Supabase incluido— sí es una fuga.
 */
const EXPECTED_THIRD_PARTY = new Set([
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  've.dolarapi.com',
])

export const seedData = () => {
  const now = new Date().toISOString()
  const today = now.slice(0, 10)
  return {
    accounts: [
      {
        id: 'acc-usdt',
        user_id: null,
        name: 'Binance (USDT)',
        currency: 'USDT',
        opening_balance: 500,
        opening_date: today,
        archived_at: null,
        created_at: now,
      },
      {
        id: 'acc-ves',
        user_id: null,
        name: 'Banco / Pago Movil (Bs.)',
        currency: 'VES',
        opening_balance: 50000,
        opening_date: today,
        archived_at: null,
        created_at: now,
      },
    ],
    categories: [
      {
        id: 'cat-food',
        user_id: null,
        name: 'Comida y Mercado',
        type: 'expense',
        color: '#b54708',
        is_system: false,
        created_at: now,
      },
      {
        id: 'cat-salary',
        user_id: null,
        name: 'Salario',
        type: 'income',
        color: '#067647',
        is_system: false,
        created_at: now,
      },
    ],
    payment_methods: [
      {
        id: 'pm-pago',
        user_id: null,
        name: 'Pago Movil',
        kind: 'pago_movil',
        currency: 'VES',
        fee_type: 'percent',
        fee_value: 0.3,
        min_fee: 14,
        is_active: true,
        sort_order: 30,
        created_at: now,
      },
      {
        id: 'pm-binance',
        user_id: null,
        name: 'Binance Pay',
        kind: 'binance_pay',
        currency: 'USDT',
        fee_type: 'none',
        fee_value: 0,
        min_fee: 0,
        is_active: true,
        sort_order: 10,
        created_at: now,
      },
    ],
    movements: [],
    movement_legs: [],
    debts: [],
    savings_goals: [],
  }
}

/** Datos base + un gasto ya registrado (para probar anulación y listas). */
export const seedDataWithMovement = () => {
  const data = seedData()
  const now = new Date().toISOString()
  data.movements = [
    {
      id: 'mv1',
      user_id: null,
      type: 'expense',
      status: 'posted',
      date: now.slice(0, 10),
      amount: 12.5,
      currency: 'VES',
      fee_amount: 0,
      fee_currency: 'VES',
      method_id: null,
      category_id: 'cat-food',
      rate_used: 1,
      bcv_rate_used: 1,
      amount_usdt: 12.5,
      fee_usdt: 0,
      note: 'Almuerzo',
      created_at: now,
    },
  ]
  data.movement_legs = [
    {
      id: 'leg1',
      user_id: null,
      movement_id: 'mv1',
      account_id: 'acc-ves',
      savings_goal_id: null,
      delta: -12.5,
      currency: 'VES',
      delta_usdt: -12.5,
      created_at: now,
    },
  ]
  return data
}

/** Datos base + N gastos repartidos en días, para probar la paginación. */
export const seedDataWithManyMovements = (count = 150) => {
  const data = seedData()
  const today = new Date()
  data.movements = []
  data.movement_legs = []
  for (let i = 0; i < count; i += 1) {
    // Todos dentro del mes actual para que el filtro por defecto los muestre.
    const day = Math.max(1, today.getDate() - (i % Math.max(1, today.getDate())))
    const date = new Date(today.getFullYear(), today.getMonth(), day, 12, i % 60, 0)
    const iso = date.toISOString()
    data.movements.push({
      id: `mv${i}`,
      user_id: null,
      type: 'expense',
      status: 'posted',
      date: iso.slice(0, 10),
      amount: 10,
      currency: 'VES',
      fee_amount: 0,
      fee_currency: 'VES',
      method_id: null,
      category_id: 'cat-food',
      rate_used: 1,
      bcv_rate_used: 1,
      amount_usdt: 10,
      fee_usdt: 0,
      note: `Movimiento ${i}`,
      created_at: iso,
    })
    data.movement_legs.push({
      id: `leg${i}`,
      user_id: null,
      movement_id: `mv${i}`,
      account_id: 'acc-ves',
      savings_goal_id: null,
      delta: -10,
      currency: 'VES',
      delta_usdt: -10,
      created_at: iso,
    })
  }
  return data
}

export const test = base.extend({
  // Permite a una prueba partir de datos sembrados distintos:
  //   test.use({ seed: seedDataWithMovement() })
  seed: [seedData(), { option: true }],

  externalRequests: [
    async ({ context }, use) => {
      const blocked = []
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (ALLOWED_HOSTS.has(url.hostname)) return route.continue()
        // Se aborta igual (prueba offline), pero los terceros esperados no se
        // reportan como fuga.
        if (EXPECTED_THIRD_PARTY.has(url.hostname)) return route.abort()
        blocked.push(route.request().url())
        return route.abort()
      })
      await use(blocked)
      expect(blocked, 'Ninguna petición debe salir a un dominio externo').toEqual([])
    },
    { auto: true },
  ],

  seededPage: async ({ page, seed }, use) => {
    await page.addInitScript((data) => {
      window.localStorage.setItem('finanzas_app_local_data_v2', JSON.stringify(data))
      window.localStorage.removeItem('finanzas_perf_samples_v1')
      // Tema claro estable para capturas y selectores previsibles.
      window.localStorage.setItem('finanzas_theme', 'light')
    }, seed)
    await use(page)
  },
})

export { expect }
