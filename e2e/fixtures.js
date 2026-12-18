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

export const test = base.extend({
  externalRequests: [
    async ({ context }, use) => {
      const blocked = []
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (ALLOWED_HOSTS.has(url.hostname)) return route.continue()
        blocked.push(route.request().url())
        return route.abort()
      })
      await use(blocked)
      expect(blocked, 'Ninguna petición debe salir a un dominio externo').toEqual([])
    },
    { auto: true },
  ],

  seededPage: async ({ page }, use) => {
    await page.addInitScript((data) => {
      window.localStorage.setItem('finanzas_app_local_data_v2', JSON.stringify(data))
      window.localStorage.removeItem('finanzas_perf_samples_v1')
      // Tema claro estable para capturas y selectores previsibles.
      window.localStorage.setItem('finanzas_theme', 'light')
    }, seedData())
    await use(page)
  },
})

export { expect }
