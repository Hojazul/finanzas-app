import { test, expect } from './fixtures.js'

/**
 * Fase 5 — robustez de la barra superior.
 *
 * En modo local no hay red de por medio, así que la prueba comprueba lo que sí
 * es verificable sin un servidor: la app arranca sin sesión de Supabase, no
 * muestra el indicador de pendientes cuando no hay nada en cola y no rompe si
 * el storage tiene una cola corrupta.
 */
test.describe('cola de pendientes', () => {
  test('sin escrituras pendientes no hay indicador', async ({ seededPage: page }) => {
    await page.goto('/#/dashboard')
    const badge = page.locator('header').getByText(/^\d+$/)
    await expect(badge).toHaveCount(0)
  })

  test('una cola corrupta en storage no rompe el arranque', async ({ seededPage: page }) => {
    await page.goto('/#/dashboard')
    await page.evaluate(() => {
      window.localStorage.setItem('finanzas_pending_writes_v1', '{no es json')
    })
    await page.reload()
    await expect(page.getByText('Liquidez disponible en cuentas')).toBeVisible()
    const badge = page.locator('header').getByText(/^\d+$/)
    await expect(badge).toHaveCount(0)
  })
})
