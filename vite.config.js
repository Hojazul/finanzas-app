import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'

function readPkgVersion() {
  try {
    return JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
  } catch {
    return '0.0.0'
  }
}

function readCommitHash() {
  // Vercel expone el SHA del commit; en local se consulta git.
  const envSha =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    process.env.CF_PAGES_COMMIT_SHA
  if (envSha) return String(envSha).slice(0, 7)
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'local'
  }
}

const APP_VERSION = readPkgVersion()
const APP_COMMIT = readCommitHash()
const APP_BUILT_AT = new Date().toISOString()

/**
 * Ejecuta la función serverless `api/transcribe.js` durante `vite dev`.
 *
 * En Vercel la ruta `/api/transcribe` la sirve la plataforma; Vite no, así que
 * en local respondería con el `index.html` del SPA. Este middleware reutiliza
 * el mismo handler (req/res de Node son compatibles) y carga la clave desde
 * `.env`. Solo aplica en desarrollo: no se incluye en el build.
 */
function devTranscribeApi() {
  return {
    name: 'dev-transcribe-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = String(req.url || '')
        if (!url.startsWith('/api/transcribe')) return next()

        if (req.method !== 'POST') {
          res.statusCode = 405
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ error: 'Método no permitido.' }))
          return
        }

        // La clave vive en .env (sin prefijo VITE_, para no exponerla al cliente).
        if (!process.env.DEEPGRAM_API_KEY) {
          const env = loadEnv(server.config.mode, process.cwd(), '')
          if (env.DEEPGRAM_API_KEY) process.env.DEEPGRAM_API_KEY = env.DEEPGRAM_API_KEY
        }

        try {
          const mod = await server.ssrLoadModule('/api/transcribe.js')
          const handler = mod.default
          if (typeof handler !== 'function') throw new Error('handler no encontrado')
          await handler(req, res)
        } catch (err) {
          if (!res.writableEnded) {
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(
              JSON.stringify({
                error: `No se pudo ejecutar la API local de transcripción: ${err?.message || err}`,
              })
            )
          }
        }
      })
    },
  }
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_COMMIT__: JSON.stringify(APP_COMMIT),
    __APP_BUILT_AT__: JSON.stringify(APP_BUILT_AT),
  },
  plugins: [
    devTranscribeApi(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Finanzas App - USDT & Bs.',
        short_name: 'Finanzas',
        description: 'Gestión personal de ingresos, gastos, deudas y ahorros en USDT y Bolívares',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
})
