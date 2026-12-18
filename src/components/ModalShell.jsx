import { useEffect, useState } from 'react'

// Debe cubrir la transición de salida más larga (transform 220ms) sin dejar
// el modal montado de más.
const EXIT_MS = 230

/**
 * Contenedor común de modales.
 *
 * En móvil se presenta como bottom sheet (sube desde abajo, con asa), y en
 * `sm:` en adelante como ventana centrada. La entrada y la salida son
 * transiciones CSS (interrumpibles); el panel permanece montado durante la
 * salida y se desmonta al terminar.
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
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    if (open) {
      setMounted(true)
      setClosing(false)
      return undefined
    }
    if (!mounted) return undefined
    setClosing(true)
    const id = window.setTimeout(() => {
      setMounted(false)
      setClosing(false)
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
      data-closing={closing ? 'true' : 'false'}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose?.()
      }}
    >
      <div
        className={`modal-panel relative flex w-full max-w-md flex-col rounded-t-2xl border border-border bg-surface shadow-lg sm:rounded-2xl ${className}`}
        data-closing={closing ? 'true' : 'false'}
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
