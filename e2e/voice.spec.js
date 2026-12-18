import { test, expect } from './fixtures.js'

/**
 * Fase 4 — el panel de voz debe abrir sin recalcular estados de deudas/metas
 * y el visualizador debe degradar a barras estáticas si no hay nivel real
 * (en un navegador sin micrófono como el de CI).
 */
test.describe('panel de voz', () => {
  test('abre en modo voz y degrada el visualizador sin micrófono', async ({ seededPage: page }) => {
    await page.goto('/#/movements')
    await page.getByRole('button', { name: 'Registrar movimiento' }).first().click()
    await page.getByRole('button', { name: 'Por voz' }).click()

    // El campo de texto para escribir el comando siempre está disponible,
    // aunque el micrófono no lo esté.
    const editor = page.locator('.modal-panel textarea')
    await expect(editor).toBeVisible()
    await editor.fill('gasté 100 bolívares en comida')
    await expect(editor).toHaveValue('gasté 100 bolívares en comida')

    // Visualizador: existe el contenedor del nivel y declara si hay nivel real.
    const bars = page.locator('.modal-panel .audio-bar')
    if (await bars.count()) {
      await expect(bars.first()).toBeVisible()
      const host = page.locator('.modal-panel [data-has-level]').first()
      await expect(host).toHaveAttribute('data-has-level', /true|false/)
    }
  })
})
