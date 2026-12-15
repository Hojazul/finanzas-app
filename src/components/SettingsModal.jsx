import { useEffect, useState } from 'react'
import {
  X,
  RefreshCw,
  Sun,
  Moon,
  Cloud,
  HardDrive,
  LogOut,
  LogIn,
  RotateCcw,
} from 'lucide-react'
import { isSupabaseConfigured } from '../lib/supabase'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'
import { formatNumber, parseAmount } from '../lib/formatters'
import AmountInput from './AmountInput'
import PaymentMethodsSettings from './PaymentMethodsSettings'
import CategoriesSettings from './CategoriesSettings'

export default function SettingsModal({
  onClose,
  rates,
  manualRate,
  onManualRate,
  onRefreshRate,
  loadingRate,
  theme,
  onToggleTheme,
  user,
  onOpenAuth,
  onSignOut,
  data,
  actions,
}) {
  const formatRateInput = (val) => {
    const n = Number(val)
    return Number.isFinite(n) && n > 0 ? formatNumber(n) : '50,00'
  }

  const [draftRate, setDraftRate] = useState(() => formatRateInput(manualRate ?? rates.paralelo ?? 50))
  useLockBodyScroll(true)

  useEffect(() => {
    setDraftRate(formatRateInput(manualRate ?? rates.paralelo ?? 50))
  }, [manualRate, rates.paralelo])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleSaveManualRate = (e) => {
    e.preventDefault()
    const val = parseAmount(draftRate)
    if (Number.isFinite(val) && val > 0) {
      onManualRate(val)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 id="settings-modal-title" className="text-base font-bold text-ink">
            Configuración
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar configuración"
            className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-surface-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-6">
          {/* Tasas de cambio */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-ink-muted">Tasas de cambio</h3>
              <button
                type="button"
                onClick={onRefreshRate}
                disabled={loadingRate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-subtle px-2.5 py-1 text-xs font-medium text-ink transition hover:border-border-strong disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${loadingRate ? 'animate-spin' : ''}`} />
                {loadingRate ? 'Actualizando...' : 'Actualizar'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border bg-surface-subtle/60 p-3">
                <p className="text-[11px] font-medium text-ink-subtle">Paralelo (Mercado)</p>
                <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
                  {formatNumber(rates.paralelo || 0)} Bs.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle/60 p-3">
                <p className="text-[11px] font-medium text-ink-subtle">BCV (Oficial)</p>
                <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
                  {formatNumber(rates.bcv || 0)} Bs.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveManualRate} className="space-y-2">
              <label htmlFor="manual-rate-input" className="block text-xs font-medium text-ink-muted">
                Tasa Paralelo personalizada (opcional)
              </label>
              <div className="flex gap-2">
                <AmountInput
                  id="manual-rate-input"
                  placeholder="0,00"
                  value={draftRate}
                  onChange={(e) => setDraftRate(e.target.value)}
                  className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 font-mono text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
                >
                  Aplicar
                </button>
                {manualRate !== null && (
                  <button
                    type="button"
                    onClick={() => onManualRate(null)}
                    title="Volver a tasa automática"
                    aria-label="Volver a tasa automática"
                    className="shrink-0 rounded-xl border border-border bg-surface-subtle px-2.5 py-2 text-ink-muted hover:text-ink"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                )}
              </div>
              {manualRate !== null && (
                <p className="text-[11px] text-warning">
                  Usando tasa manual: {formatNumber(manualRate)} Bs.
                </p>
              )}
            </form>
          </section>

          <hr className="border-border" />

          {/* Métodos de pago y comisiones */}
          {data && actions && (
            <>
              <section className="space-y-3">
                <h3 className="text-xs font-semibold text-ink-muted">
                  Métodos de pago y comisiones
                </h3>
                <PaymentMethodsSettings data={data} actions={actions} />
              </section>
              <hr className="border-border" />

              <section className="space-y-3">
                <h3 className="text-xs font-semibold text-ink-muted">Categorías</h3>
                <CategoriesSettings data={data} actions={actions} />
              </section>
              <hr className="border-border" />
            </>
          )}

          {/* Apariencia */}
          <section className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-ink">Apariencia</h3>
              <p className="text-xs text-ink-subtle">
                {theme === 'dark' ? 'Tema oscuro activado' : 'Tema claro activado'}
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface-subtle px-3.5 py-2 text-xs font-medium text-ink transition hover:border-border-strong"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-warning" />
                  Cambiar a claro
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-ink-muted" />
                  Cambiar a oscuro
                </>
              )}
            </button>
          </section>

          <hr className="border-border" />

          {/* Cuenta y sincronización */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-ink-muted">Cuenta y sincronización</h3>

            {isSupabaseConfigured ? (
              user ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Cloud className="h-4 w-4 shrink-0 text-positive" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink">Sincronizado en la nube</p>
                        <p className="truncate text-[11px] text-ink-subtle">{user.email}</p>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onSignOut()
                      onClose()
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-negative/30 bg-negative-soft py-2.5 text-xs font-semibold text-negative transition hover:opacity-90"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Cerrar sesión
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    onOpenAuth()
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Iniciar sesión para sincronizar
                </button>
              )
            ) : (
              <div className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-3 text-xs text-ink-muted">
                <HardDrive className="h-4 w-4 shrink-0 text-warning" />
                <span>Guardado localmente en este dispositivo.</span>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
