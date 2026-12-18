import { CheckCircle2, AlertCircle, CloudOff, X } from 'lucide-react'

export default function ToastContainer({ toasts, onDismiss }) {
  if (!toasts.length) return null

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:items-end"
    >
      {toasts.map((t) => {
        const isError = t.type === 'error'
        const isWarning = t.type === 'warning'
        const tone = isError
          ? 'bg-negative text-white'
          : isWarning
          ? 'border border-warning/40 bg-warning-soft text-warning'
          : 'bg-ink text-bg'
        return (
          <div
            key={t.id}
            role="status"
            data-leaving={t.leaving ? 'true' : 'false'}
            className={`toast-item pointer-events-auto flex w-full max-w-sm items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs font-semibold shadow-xl ${tone}`}
          >
            <div className="flex items-center gap-2.5">
              {isError ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-white" />
              ) : isWarning ? (
                <CloudOff className="h-4 w-4 shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-positive" />
              )}
              <span>{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Cerrar notificación"
              className="press -mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg opacity-70 hover:bg-white/10 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
