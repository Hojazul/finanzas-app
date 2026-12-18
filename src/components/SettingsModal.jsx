import { useEffect, useRef, useState } from 'react'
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
  SlidersHorizontal,
  CreditCard,
  Tag,
  Download,
  Upload,
  CheckCircle2,
  BarChart3,
} from 'lucide-react'
import { isSupabaseConfigured } from '../lib/supabase'
import { useLockBodyScroll } from '../lib/useLockBodyScroll'
import { now, recordSample } from '../lib/perf'
import ModalShell from './ModalShell'
import { formatNumber, parseAmount } from '../lib/formatters'
import {
  buildBackupFile,
  parseBackupFile,
  downloadJSON,
  backupFilename,
} from '../lib/backup'
import AmountInput from './AmountInput'
import PaymentMethodsSettings from './PaymentMethodsSettings'
import CategoriesSettings from './CategoriesSettings'
import PerfDiagnostics from './PerfDiagnostics'

function formatLastSaved(iso) {
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return 'recientemente'
  const diff = Math.max(0, Date.now() - then)
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'hace unos segundos'
  if (min === 1) return 'hace 1 minuto'
  if (min < 60) return `hace ${min} minutos`
  const hours = Math.floor(min / 60)
  if (hours === 1) return 'hace 1 hora'
  if (hours < 24) return `hace ${hours} horas`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'ayer' : `hace ${days} días`
}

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
  lastSavedAt,
  lastLoadMs = null,
  loadingData = false,
}) {
  const formatRateInput = (val) => {
    const n = Number(val)
    return Number.isFinite(n) && n > 0 ? formatNumber(n) : '50,00'
  }

  const [draftRate, setDraftRate] = useState(() => formatRateInput(manualRate ?? rates.paralelo ?? 50))
  const [activeTab, setActiveTab] = useState('general')
  const [importError, setImportError] = useState('')
  const [importedCount, setImportedCount] = useState(null)
  const fileInputRef = useRef(null)
  const [renderMs, setRenderMs] = useState(null)
  useLockBodyScroll(true)

  // Fase 0: tiempo de montaje de este modal (componente grande con pestañas).
  useEffect(() => {
    const started = now()
    const raf = window.requestAnimationFrame(() => {
      const elapsed = now() - started
      recordSample('modal.mount', elapsed)
      setRenderMs(elapsed)
    })
    return () => window.cancelAnimationFrame(raf)
  }, [])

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

  const handleExport = () => {
    const payload = buildBackupFile(data || {}, user?.email)
    downloadJSON(backupFilename(), payload)
  }

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setImportError('')
    setImportedCount(null)
    try {
      const text = await file.text()
      const result = parseBackupFile(text)
      if (!result.ok) {
        setImportError(result.error)
        return
      }
      setImportedCount(result.count)
    } catch {
      setImportError('No se pudo leer el archivo.')
    }
  }

  const hasData = Boolean(data && actions)
  const tabs = [
    { id: 'general', label: 'General', icon: SlidersHorizontal },
    ...(hasData
      ? [
          { id: 'methods', label: 'Métodos', icon: CreditCard },
          { id: 'categories', label: 'Categorías', icon: Tag },
        ]
      : []),
    { id: 'performance', label: 'Rendimiento', icon: BarChart3 },
  ]
  const currentTab = tabs.some((t) => t.id === activeTab) ? activeTab : 'general'

  const handleTabKeyDown = (e, index) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    let nextIndex = index
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length
    else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') nextIndex = 0
    else if (e.key === 'End') nextIndex = tabs.length - 1
    const nextTab = tabs[nextIndex]
    setActiveTab(nextTab.id)
    document.getElementById(`settings-tab-${nextTab.id}`)?.focus()
  }

  return (
    <ModalShell
      open
      onClose={onClose}
      labelledBy="settings-modal-title"
      className="max-h-[92dvh] overflow-hidden sm:max-h-[85vh] sm:max-w-lg"
    >
      <div className="shrink-0 border-b border-border px-5 pt-5 sm:px-6">
          <div className="flex items-start justify-between gap-3 pb-3">
            <div className="min-w-0">
              <h2 id="settings-modal-title" className="text-base font-bold text-ink">
                Configuración
              </h2>
              <p className="mt-0.5 text-[11px] text-ink-subtle">
                Tasas, métodos, categorías y cuenta
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar configuración"
              className="rounded-lg p-2 text-ink-subtle transition hover:bg-surface-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Secciones de configuración"
            className="flex items-stretch gap-1 text-xs font-medium"
          >
            {tabs.map((tab, index) => {
              const active = currentTab === tab.id
              const TabIcon = tab.icon
              return (
                <button
                  key={tab.id}
                  id={`settings-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`settings-panel-${tab.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={`relative flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-t-lg px-2 py-2.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                    active
                      ? 'text-ink'
                      : 'text-ink-muted hover:bg-surface-subtle/60 hover:text-ink'
                  }`}
                >
                  <TabIcon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? 'text-accent' : 'text-ink-subtle'
                    }`}
                    aria-hidden="true"
                  />
                  {tab.label}
                  {active && (
                    <span
                      className="tab-underline absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent"
                      aria-hidden="true"
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>

        <div className="hide-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          {currentTab === 'general' && (
            <div
              id="settings-panel-general"
              role="tabpanel"
              aria-labelledby="settings-tab-general"
              className="space-y-6"
            >
              {/* Tasas de cambio */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">Tasas de cambio</h3>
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
                  <label
                    htmlFor="manual-rate-input"
                    className="block text-xs font-medium text-ink-muted"
                  >
                    Tasa Paralelo personalizada (opcional)
                  </label>
                  <div className="flex gap-2">
                    <AmountInput
                      id="manual-rate-input"
                      value={draftRate}
                      onChange={(e) => setDraftRate(e.target.value)}
                      className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 font-mono text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                    />
                    <button
                      type="submit"
                      className="press shrink-0 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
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

              {/* Apariencia */}
              <section className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Apariencia</h3>
                  <p className="mt-0.5 text-xs text-ink-subtle">
                    {theme === 'dark' ? 'Tema oscuro activado' : 'Tema claro activado'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-border bg-surface-subtle px-3.5 py-2 text-xs font-medium text-ink transition hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
                <h3 className="text-sm font-semibold text-ink">Cuenta y sincronización</h3>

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
                      className="press flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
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

                {lastSavedAt && (
                  <p className="flex items-center gap-1.5 text-[11px] text-ink-subtle">
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-positive" />
                    Guardado {formatLastSaved(lastSavedAt)}
                  </p>
                )}

                {loadingData ? (
                  <p className="text-[11px] text-ink-subtle">Recargando datos…</p>
                ) : (
                  <p className="flex items-center gap-1.5 text-[11px] text-ink-subtle">
                    <BarChart3 className="h-3 w-3 shrink-0 text-ink-subtle" />
                    Última carga de datos:{' '}
                    <span className="font-mono tabular-nums text-ink">
                      {lastLoadMs == null ? '—' : `${Math.round(lastLoadMs)} ms`}
                    </span>
                    {renderMs != null && (
                      <>
                        {' · '}Apertura de ajustes:{' '}
                        <span className="font-mono tabular-nums text-ink">
                          {Math.round(renderMs)} ms
                        </span>
                      </>
                    )}
                  </p>
                )}
              </section>

              <hr className="border-border" />

              {/* Respaldo */}
              {hasData && (
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold text-ink">Respaldo</h3>
                  <p className="text-xs text-ink-subtle">
                    Descarga una copia completa de tus datos en un archivo JSON.
                  </p>
                  <button
                    type="button"
                    onClick={handleExport}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle py-2.5 text-xs font-semibold text-ink transition hover:border-border-strong"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar copia
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface py-2.5 text-xs font-medium text-ink-muted transition hover:border-border-strong hover:text-ink"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Importar copia
                  </button>

                  {importError && (
                    <p className="rounded-xl bg-negative-soft px-3 py-2 text-[11px] font-medium text-negative">
                      {importError}
                    </p>
                  )}
                  {importedCount && (
                    <p className="rounded-xl bg-warning-soft px-3 py-2 text-[11px] text-warning">
                      Copia válida: {importedCount.movements} movimientos y{' '}
                      {importedCount.accounts} cuentas. La restauración automática
                      no está disponible todavía; guarda el archivo en un lugar
                      seguro.
                    </p>
                  )}
                </section>
              )}
            </div>
          )}

          {currentTab === 'methods' && hasData && (
            <div
              id="settings-panel-methods"
              role="tabpanel"
              aria-labelledby="settings-tab-methods"
              className="space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink">Métodos de pago y comisiones</h3>
                <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-medium tabular-nums text-ink-muted">
                  {(data.payment_methods || []).length}
                </span>
              </div>
              <PaymentMethodsSettings data={data} actions={actions} />
            </div>
          )}

          {currentTab === 'categories' && hasData && (
            <div
              id="settings-panel-categories"
              role="tabpanel"
              aria-labelledby="settings-tab-categories"
              className="space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink">Categorías</h3>
                <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-medium tabular-nums text-ink-muted">
                  {(data.categories || []).length}
                </span>
              </div>
              <CategoriesSettings data={data} actions={actions} />
            </div>
          )}

          {currentTab === 'performance' && <PerfDiagnostics />}

          {/* Versión (siempre al final) */}
          <div className="mt-6 border-t border-border pt-3 text-center">
            <p className="text-[11px] text-ink-subtle tabular-nums">
              Finanzas App · v{__APP_VERSION__} · {__APP_COMMIT__}
            </p>
            <p className="mt-0.5 text-[10px] text-ink-subtle/70">
              Compilado {new Date(__APP_BUILT_AT__).toLocaleDateString('es-VE')}
            </p>
          </div>
      </div>
    </ModalShell>
  )
}
