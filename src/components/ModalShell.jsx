import { useEffect, useRef, useState } from 'react'
import { now, recordSample } from '../lib/perf'

// Debe cubrir la transición de salida más larga (transform 240ms).
const EXIT_MS = 260

/**
 * Contenedor común de modales.
 *
 * En móvil se presenta como bottom sheet (sube desde abajo, con asa), y en
 * `sm:` en adelante como ventana centrada.
 *
 * La entrada se dispara con `requestAnimationFrame` en lugar de
 * `@starting-style`: así la animación también ocurre en navegadores que no
 * soportan starting-style (Safari < 17.4, WebViews antiguos), donde el modal
 * aparecía de golpe y se percibía como un salto.
 *
 * El padre solo controla `open`; este componente se encarga de animar el
 * cierre aunque el botón que lo dispare esté dentro del contenido.
 */
export default function ModalShell({
  open,
  onClose,
  labelledBy,
  className = '',
  backdropClassName = '',
  closeOnBackdrop = true,
  zIndexClass = 'z-50',
  children,
}) {
  const [mounted, setMounted] = useState(open)
  // 'enter' = posición inicial sin transición, 'idle' = visible, 'exit' = saliendo
  const [phase, setPhase] = useState('enter')
  const rafRef = useRef(0)
  const rafInnerRef = useRef(0)
  const openStartedAtRef = useRef(0)

  // Fase 0: mide desde que el padre pide abrir hasta que este modal está
  // montado y visible.
  useEffect(() => {
    if (!open) return
    openStartedAtRef.current = now()
  }, [open])

  useEffect(() => {
    if (phase !== 'idle') return
    const start = openStartedAtRef.current
    if (!start) return
    recordSample('modal.mount', now() - start)
  }, [phase])

  useEffect(() => {
    if (open) {
      setMounted(true)
      setPhase('enter')
      // Doble rAF: el primer frame pinta la posición inicial, el segundo
      // arranca la transición. Sin esto la animación se pierde en algunos
      // navegadores y el panel aparece de golpe.
      rafRef.current = window.requestAnimationFrame(() => {
        rafInnerRef.current = window.requestAnimationFrame(() => {
          setPhase('idle')
        })
      })
      return () => {
        window.cancelAnimationFrame(rafRef.current)
        window.cancelAnimationFrame(rafInnerRef.current)
      }
    }
    if (!mounted) return undefined
    setPhase('exit')
    const id = window.setTimeout(() => {
      setMounted(false)
      setPhase('enter')
    }, EXIT_MS)
    return () => window.clearTimeout(id)
    // `mounted` se lee solo para evitar animar cuando nunca se abrió.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!mounted) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mounted, onClose])

  if (!mounted) return null

  return (
    <div
      className={`modal-backdrop fixed inset-0 ${zIndexClass} flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4 ${backdropClassName}`}
      data-phase={phase}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose?.()
      }}
    >
      <div
        className={`modal-panel relative flex w-full max-w-md flex-col rounded-t-2xl border border-border bg-surface shadow-lg sm:rounded-2xl ${className}`}
        data-phase={phase}
      >
        <span
          className="mx-auto mt-2 mb-1 h-1 w-9 shrink-0 rounded-full bg-border sm:hidden"
          aria-hidden="true"
        />
        {children}
      </div>
    </div>
  )
}
