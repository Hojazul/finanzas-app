import { test, expect, seedDataWithManyMovements } from './fixtures.js'

test.describe('paginación del historial', () => {
  test.use({ seed: seedDataWithManyMovements(150) })

  test('muestra 100 y carga el resto a demanda', async ({ seededPage: page }) => {
    await page.goto('/#/movements')

    await expect(page.getByText('150 registros')).toBeVisible()
    const rows = page.locator('section[aria-label] .divide-y > div')
    // El primer bloque está acotado; el resto no se pinta todavía.
    await expect(page.getByRole('button', { name: 'Cargar más movimientos' })).toBeVisible()
    await expect(page.getByText('100 de 150')).toBeVisible()

    await page.getByRole('button', { name: 'Cargar más movimientos' }).click()
    await expect(page.getByText('150 registros')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cargar más movimientos' })).toHaveCount(0)
    await expect(rows).toHaveCount(150)
  })
})
