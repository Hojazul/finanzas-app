import { Settings, Loader2 } from 'lucide-react'
import { formatNumber } from '../lib/formatters'

const DISPLAY_OPTIONS = [
  { id: 'USDT', label: 'USDT' },
  { id: 'VES', label: 'Bs.' },
  { id: 'USD_BCV', label: '$ BCV' },
]

export default function RateBar({
  rate,
  displayCurrency,
  onChangeDisplayCurrency,
  loadingData,
  onOpenSettings,
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
        {/* Marca */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-sm font-bold text-accent-ink">
            F
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="truncate text-sm font-bold tracking-tight text-ink sm:text-base">
              Finanzas
            </h1>
            {loadingData && (
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                <Loader2 className="h-3 w-3 animate-spin text-accent" />
                <span className="hidden xs:inline">Cargando</span>
              </span>
            )}
          </div>
        </div>

        {/* Selector de moneda de vista + Tasa discreta + Configuración */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Moneda de visualización"
            className="flex items-center rounded-lg bg-surface-subtle p-0.5 text-xs"
          >
            {DISPLAY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeDisplayCurrency(opt.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  displayCurrency === opt.id
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className="hidden items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-ink-muted transition hover:border-border-strong hover:text-ink sm:inline-flex"
            title="Ver o editar tasas de cambio"
          >
            <span className="text-ink-subtle">Tasa:</span>
            <span className="font-mono font-semibold tabular-nums text-ink">
              {formatNumber(rate)}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Abrir configuración"
            title="Configuración, tasas y cuenta"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-ink-muted transition hover:border-border-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  )
}
