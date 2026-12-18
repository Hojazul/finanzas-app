/**
 * Medición ligera de rendimiento (Fase 0 del plan de rendimiento).
 *
 * Guarda muestras por métrica en memoria y las persiste en localStorage para
 * que la medición sobreviva a recargas desde el móvil. No usa dependencias ni
 * envía nada a ningún servidor: el panel de diagnóstico (Ajustes) solo lee
 * estas muestras.
 *
 * Coste: `performance.now()` + un push por operación; las muestras se guardan
 * con debounce, así que no se escribe localStorage en cada medición.
 */

const STORAGE_KEY = 'finanzas_perf_samples_v1'
const MAX_SAMPLES = 200
const SAVE_DEBOUNCE_MS = 800

export function now() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

// Instante en que se evaluó este módulo: referencia para "app lista".
const APP_START = now()

function loadSamples() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const result = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value)) result[key] = value.filter((n) => Number.isFinite(n))
    }
    return result
  } catch {
    return {}
  }
}

let samples = typeof window === 'undefined' ? {} : loadSamples()
let saveTimer = null

function scheduleSave() {
  if (typeof window === 'undefined') return
  if (saveTimer) return
  saveTimer = window.setTimeout(() => {
    saveTimer = null
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(samples))
    } catch {
      // Sin espacio o modo restringido: la medición sigue en memoria.
    }
  }, SAVE_DEBOUNCE_MS)
}

export function recordSample(metric, ms) {
  if (!metric || !Number.isFinite(ms) || ms < 0) return
  const list = samples[metric] || (samples[metric] = [])
  list.push(Math.round(ms * 10) / 10)
  if (list.length > MAX_SAMPLES) list.splice(0, list.length - MAX_SAMPLES)
  scheduleSave()
}

/** Devuelve una función que registra el tiempo transcurrido al llamarla. */
export function timer(metric) {
  const start = now()
  return () => {
    recordSample(metric, now() - start)
  }
}

export function appStartElapsed() {
  return now() - APP_START
}

export function getSamples() {
  return samples
}

function percentile(sorted, p) {
  if (!sorted.length) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]
}

export function summarize() {
  return Object.entries(samples)
    .filter(([, values]) => values.length > 0)
    .map(([metric, values]) => {
      const sorted = [...values].sort((a, b) => a - b)
      const sum = sorted.reduce((acc, n) => acc + n, 0)
      return {
        metric,
        count: sorted.length,
        p50: percentile(sorted, 50),
        p95: percentile(sorted, 95),
        avg: sum / sorted.length,
        max: sorted[sorted.length - 1],
        min: sorted[0],
      }
    })
    .sort((a, b) => a.metric.localeCompare(b.metric, 'es'))
}

export function resetSamples() {
  samples = {}
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

/**
 * Escucha long tasks (Chrome). Devuelve la función para dejar de observar.
 * Especialmente útil durante el dictado: el criterio del plan es no superar
 * 50 ms por tarea.
 */
export function observeLongTasks() {
  if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') {
    return () => {}
  }
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        recordSample('longtask > 50 ms', entry.duration)
      }
    })
    observer.observe({ entryTypes: ['longtask'] })
    return () => observer.disconnect()
  } catch {
    return () => {}
  }
}
