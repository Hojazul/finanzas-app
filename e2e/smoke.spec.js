import { test, expect, seedDataWithMovement } from './fixtures.js'

/**
 * Pruebas de humo de la Fase 1: guardar debe cerrar el modal sin esperar la
 * recarga de las 7 tablas. Todo corre en modo local; ninguna prueba toca
 * Supabase (ver `fixtures.js`).
 */

async function lastSample(page, metric) {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem('finanzas_perf_samples_v1')
    if (!raw) return null
    const samples = JSON.parse(raw)
    const list = samples[key] || []
    return list.length ? list[list.length - 1] : null
  }, metric)
}

async function localData(page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('finanzas_app_local_data_v2')
    return raw ? JSON.parse(raw) : null
  })
}

test('guardar un gasto cierra el modal al instante', async ({ seededPage: page }) => {
  await page.goto('/#/movements')
  await page.getByRole('button', { name: 'Registrar movimiento' }).first().click()

  // Cuenta USDT para evitar conversiones en la prueba (el texto de la opción
  // incluye el saldo, así que se selecciona por valor).
  await page.locator('.modal-panel select').first().selectOption('acc-usdt')
  await page.locator('.modal-panel input[inputmode="decimal"]').first().fill('12,5')

  await page.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(page.locator('.modal-panel')).toHaveCount(0, { timeout: 2000 })

  const data = await localData(page)
  expect(data.movements).toHaveLength(1)
  expect(data.movements[0]).toMatchObject({ type: 'expense', status: 'posted' })

  // La interfaz lo muestra sin esperar la recarga en segundo plano.
  await expect(page.getByText('Comida y Mercado').first()).toBeVisible()

  // Criterio de la Fase 1: el cierre no puede incluir el refetch (~1 s antes).
  // Las muestras se persisten con debounce, así que se espera a que se guarden.
  await page.waitForTimeout(1000)
  const total = await lastSample(page, 'save.total')
  expect(total).not.toBeNull()
  expect(total).toBeLessThan(500)
})

test.describe('anulación', () => {
  // En móvil, "Ver detalle" y "Anular" viven detrás del swipe; a ancho de
  // escritorio son botones visibles y el flujo es el mismo que ejecuta el
  // usuario con ratón/teclado.
  test.use({ seed: seedDataWithMovement(), viewport: { width: 1024, height: 900 } })

  test('anular un movimiento lo marca como anulado', async ({ seededPage: page }) => {
    await page.goto('/#/movements')
    await expect(page.getByText('Almuerzo')).toBeVisible()
    await page.getByRole('button', { name: 'Ver detalle' }).first().click()
    await page.getByRole('button', { name: 'Anular movimiento' }).last().click()
    await page.locator('#movement-void-reason').fill('duplicado')
    await page.locator('.modal-panel').getByRole('button', { name: 'Anular' }).click()

    await expect(page.locator('.modal-panel')).toHaveCount(0, { timeout: 2000 })
    const data = await localData(page)
    expect(data.movements[0].status).toBe('voided')
    expect(data.movements[0].void_reason).toBe('duplicado')
  })
})

test('crear una deuda sin cuenta no genera movimientos', async ({ seededPage: page }) => {
  await page.goto('/#/debts')
  await page.getByRole('button', { name: 'Registrar', exact: true }).click()

  await page.locator('.modal-panel input[type="text"]').first().fill('Carlos')
  await page.locator('.modal-panel input[inputmode="decimal"]').first().fill('100')
  await page.getByRole('button', { name: 'Guardar deuda' }).click()

  await expect(page.locator('.modal-panel')).toHaveCount(0, { timeout: 2000 })
  const data = await localData(page)
  expect(data.debts).toHaveLength(1)
  expect(data.debts[0].creditor).toBe('Carlos')
  expect(data.movements).toHaveLength(0)

  // Tras la recarga agrupada el estado debe seguir igual.
  await page.waitForTimeout(1200)
  const afterReload = await localData(page)
  expect(afterReload.debts).toHaveLength(1)
})

test('crear un apartado aparece en Ahorro', async ({ seededPage: page }) => {
  await page.goto('/#/savings')
  await page.getByRole('button', { name: 'Nuevo', exact: true }).click()
  await page.locator('.modal-panel input[type="text"]').first().fill('Imprevisto')
  await page.locator('.modal-panel').getByRole('button', { name: /Crear|Guardar/ }).click()

  await expect(page.locator('.modal-panel')).toHaveCount(0, { timeout: 2000 })
  await expect(page.getByText('Imprevisto').first()).toBeVisible()

  const data = await localData(page)
  expect(data.savings_goals.map((g) => g.name)).toContain('Imprevisto')
})

test('crear una categoría desde Ajustes', async ({ seededPage: page }) => {
  await page.goto('/#/dashboard')
  await page.getByRole('button', { name: 'Abrir configuración' }).click()
  await page.getByRole('tab', { name: 'Categorías' }).click()
  await page.getByRole('button', { name: 'Nueva' }).click()
  await page.locator('.modal-panel input[type="text"]').last().fill('Prueba E2E')
  await page.getByRole('button', { name: 'Crear categoría' }).click()

  await expect(page.getByText('Prueba E2E').first()).toBeVisible()
  const data = await localData(page)
  expect(data.categories.map((c) => c.name)).toContain('Prueba E2E')
})

test('la comisión se deriva en render sin re-renderizar por tecla', async ({ seededPage: page }) => {
  await page.goto('/#/movements')
  await page.getByRole('button', { name: 'Registrar movimiento' }).first().click()
  await page.locator('.modal-panel select').first().selectOption('acc-ves')

  const feeInput = page
    .locator('.modal-panel label', { hasText: 'Comisión' })
    .locator('..')
    .locator('input')
    .first()
  const amountInput = page.locator('.modal-panel input[inputmode="decimal"]').first()

  await amountInput.fill('100')
  await expect(feeInput).toHaveValue('14') // 0,3 % = 0,30 → mínimo 14

  await amountInput.fill('10000')
  await expect(feeInput).toHaveValue('30') // 0,3 % = 30
})

test('modo local: no hay configuración de Supabase', async ({ seededPage: page }) => {
  await page.goto('/#/dashboard')
  const hasSession = await page.evaluate(() => {
    const keys = Object.keys(window.localStorage)
    return keys.some((key) => key.startsWith('sb-') && key.includes('auth-token'))
  })
  expect(hasSession).toBe(false)
})

test('refetch selectivo: crear una categoría recarga solo las tablas afectadas', async ({
  seededPage: page,
}) => {
  await page.goto('/#/dashboard')
  await page.getByRole('button', { name: 'Abrir configuración' }).click()
  await page.getByRole('tab', { name: 'Categorías' }).click()
  await page.getByRole('button', { name: 'Nueva' }).click()
  await page.locator('.modal-panel input[type="text"]').last().fill('Solo tablas')
  await page.getByRole('button', { name: 'Crear categoría' }).click()
  await expect(page.getByText('Solo tablas').first()).toBeVisible()

  // La recarga de fondo se dispara a los 700 ms y las muestras se persisten
  // con debounce, así que se espera a que ambas cosas ocurran.
  await page.waitForTimeout(2000)
  const partial = await lastSample(page, 'data.refetch.partial')
  expect(partial, 'debe medirse una recarga parcial').not.toBeNull()
  // Una categoría escribe una sola tabla: no debería tardar como las 7.
  expect(partial).toBeLessThan(500)
})
