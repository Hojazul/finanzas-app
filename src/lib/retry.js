/**
 * Reintentos con backoff para escrituras (Fase 5).
 *
 * Supabase falla de dos formas distintas y conviene tratarlas distinto:
 * - Transitorio: red caída, timeout, 5xx. Reintentar tiene sentido.
 * - Definitivo: RLS, validación de negocio, registro duplicado. Reintentar solo
 *   duplica el error y retrasa el aviso al usuario.
 *
 * La clasificación se hace por mensaje porque `@supabase/supabase-js` lanza
 * `Error` planos (PostgREST) o `TypeError: Failed to fetch` (red).
 */

const TRANSIENT_PATTERNS = [
  'failed to fetch',
  'network',
  'networkerror',
  'load failed',
  'timeout',
  'timed out',
  'econnreset',
  'etimedout',
  'enotfound',
  'fetch failed',
  'service unavailable',
  'bad gateway',
  'gateway timeout',
  'temporarily unavailable',
  'connection',
]

const TRANSIENT_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])

export function isTransientError(error) {
  if (!error) return false
  if (typeof error.status === 'number' && TRANSIENT_STATUS.has(error.status)) {
    return true
  }
  const name = String(error.name || '').toLowerCase()
  if (name === 'typeerror' && /fetch/i.test(String(error.message || ''))) return true
  if (name === 'aborterror') return true
  const message = String(error.message || error).toLowerCase()
  return TRANSIENT_PATTERNS.some((pattern) => message.includes(pattern))
}

/**
 * Retardo exponencial: 400 ms, 800, 1600… con techo. El jitter evita que
 * varios guardados en cola salgan a la vez al recuperar la red.
 */
export function backoffDelay(attempt, { base = 400, max = 8000, jitter = true } = {}) {
  const exponential = Math.min(max, base * 2 ** Math.max(0, attempt - 1))
  if (!jitter) return exponential
  return Math.round(exponential * (0.75 + Math.random() * 0.5))
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Ejecuta `fn` y reintenta solo ante errores transitorios.
 * Devuelve el resultado de `fn` o lanza el último error.
 */
export async function withRetry(
  fn,
  {
    attempts = 3,
    base = 400,
    max = 8000,
    shouldRetry = isTransientError,
    onRetry,
    sleep = defaultSleep,
  } = {}
) {
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn()
    } catch (error) {
      lastError = error
      const isLast = attempt >= attempts
      if (isLast || !shouldRetry(error)) throw error
      if (onRetry) onRetry({ attempt, error, delay: backoffDelay(attempt, { base, max }) })
      await sleep(backoffDelay(attempt, { base, max }))
    }
  }
  throw lastError
}
