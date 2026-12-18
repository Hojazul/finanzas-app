import { useEffect, useRef, useState } from 'react'

/**
 * Cronómetro en segundos para la UI de grabación.
 *
 * El valor se deriva de `performance.now()` (no se acumula a mano), así el
 * cronómetro no se desfasa ni salta. Se usa `setInterval` solo para refrescar
 * la vista cada 250 ms.
 *
 * - `active`: mientras sea `true` corre.
 * - `frozen`: si pasa a `true` (p. ej. al transcribir) deja de avanzar pero
 *   conserva el último valor.
 */
export function useElapsedSeconds(active, { frozen = false } = {}) {
  const [elapsed, setElapsed] = useState(0)
  const startRef = useRef(0)
  const frozenAtRef = useRef(null)

  useEffect(() => {
    if (!active) {
      startRef.current = 0
      frozenAtRef.current = null
      setElapsed(0)
      return undefined
    }

    startRef.current = performance.now()
    frozenAtRef.current = null
    setElapsed(0)

    const id = setInterval(() => {
      if (frozenAtRef.current != null) return
      const value = Math.floor((performance.now() - startRef.current) / 1000)
      setElapsed((prev) => (value === prev ? prev : value))
    }, 250)

    return () => clearInterval(id)
  }, [active])

  // Congela el valor cuando cambia `frozen` sin reiniciar el cronómetro.
  useEffect(() => {
    if (!active) return
    if (frozen && frozenAtRef.current == null) {
      frozenAtRef.current = performance.now()
      setElapsed(Math.floor((frozenAtRef.current - startRef.current) / 1000))
    } else if (!frozen) {
      frozenAtRef.current = null
    }
  }, [active, frozen])

  return elapsed
}

/** Formatea segundos como `m:ss`. */
export function formatElapsed(totalSeconds) {
  const value = Math.max(0, Math.floor(totalSeconds || 0))
  const minutes = Math.floor(value / 60)
  const seconds = value % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
