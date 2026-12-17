import { useEffect, useState } from 'react'

export default function LoadingOverlay({ open = false }) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!open) {
      setVisible(false)
      return undefined
    }
    const timer = setTimeout(() => setVisible(true), 150)
    return () => clearTimeout(timer)
  }, [open])

  if (!open) return null

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Cargando tus finanzas"
      className={`fixed inset-0 z-50 flex items-center justify-center bg-bg/85 px-4 backdrop-blur-sm transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div className="w-full max-w-xs rounded-2xl border border-border bg-surface p-6 text-center shadow-lg">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-lg font-bold text-accent-ink">
          F
        </div>
        <p className="mt-4 text-sm font-semibold text-ink">Cargando tus finanzas…</p>
        <p className="mt-1 text-xs text-ink-subtle">Sincronizando cuentas y movimientos</p>
        <div
          className="loading-bar mt-5 h-1 w-full rounded-full bg-surface-subtle"
          aria-hidden="true"
        />
      </div>
    </div>
  )
}
