import { defineConfig, devices } from '@playwright/test'

/**
 * Pruebas E2E en modo local, nunca contra Supabase.
 *
 * El servidor de pruebas arranca Vite con `VITE_SUPABASE_URL` y
 * `VITE_SUPABASE_ANON_KEY` vacías: `src/lib/supabase.js` detecta que no hay
 * configuración y la app usa el motor local (`localStorage`). Las variables del
 * proceso tienen prioridad sobre `.env`, así que tu configuración real no se
 * lee. Además, cada prueba bloquea las peticiones que no vayan a localhost.
 */
const PORT = 4174

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Pixel 7'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_ANON_KEY: '',
    },
  },
  projects: [
    {
      name: 'chromium-movil',
      use: { ...devices['Pixel 7'] },
    },
  ],
})
