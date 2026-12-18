import { useEffect, useState, useCallback, useMemo, useRef, lazy, Suspense } from 'react'
import { LayoutDashboard, ArrowLeftRight, CreditCard, PiggyBank } from 'lucide-react'
import { supabase } from './lib/supabase'
import { fetchAutoRates } from './lib/exchangeRate'
import { formatNumber, todayISO } from './lib/formatters'
import { readHideAmounts, writeHideAmounts } from './lib/privacy'
import { now, recordSample } from './lib/perf'
import { getUpcomingDebts } from './lib/ledger/selectors'
import { buildDerivedIndex } from './lib/ledger/derivedIndex'
import { PrivacyProvider } from './context/PrivacyContext'
import { PreferencesProvider } from './context/PreferencesContext'
import { readBoolPreference, writeBoolPreference, PREF_KEYS } from './lib/preferences'
import { useFinanceData } from './hooks/useFinanceData'
import RateBar from './components/RateBar'
import ToastContainer from './components/Toast'
import LoadingOverlay from './components/LoadingOverlay'
import ErrorBoundary from './components/ErrorBoundary'

// Fase 2: las secciones que no son la inicial se cargan aparte. El arranque
// deja de descargar y montar Debts/Savings antes de pintar Resumen.
const Dashboard = lazy(() => import('./components/Dashboard'))
const Movements = lazy(() => import('./components/Movements'))
const Debts = lazy(() => import('./components/Debts'))
const Savings = lazy(() => import('./components/Savings'))

// Ajustes y autenticación solo se descargan si el usuario los abre.
const SettingsModal = lazy(() => import('./components/SettingsModal'))
const AuthModal = lazy(() => import('./components/AuthModal'))

/**
 * Precarga ociosa: tras el primer pintado se piden los fragmentos de las
 * demás secciones con `requestIdleCallback`. Así el usuario no nota la espera
 * al cambiar de pestaña pero el arranque no la paga.
 */
const SECTION_LOADERS = {
  dashboard: () => import('./components/Dashboard'),
  movements: () => import('./components/Movements'),
  debts: () => import('./components/Debts'),
  savings: () => import('./components/Savings'),
}

function preloadSections(current) {
  if (typeof window === 'undefined') return
  const schedule =
    window.requestIdleCallback ||
    ((cb) => window.setTimeout(cb, 1200))
  schedule(() => {
    for (const [id, load] of Object.entries(SECTION_LOADERS)) {
      if (id === current) continue
      load().catch(() => {})
    }
  })
}

function SectionFallback() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Cargando sección">
      <div className="h-8 w-40 animate-pulse rounded-lg bg-surface-subtle" />
      <div className="h-24 animate-pulse rounded-2xl bg-surface-subtle" />
      <div className="h-24 animate-pulse rounded-2xl bg-surface-subtle" />
    </div>
  )
}

const TABS = [
  { id: 'dashboard', label: 'Resumen', icon: LayoutDashboard },
  { id: 'movements', label: 'Movimientos', icon: ArrowLeftRight },
  { id: 'debts', label: 'Deudas', icon: CreditCard },
  { id: 'savings', label: 'Ahorro', icon: PiggyBank },
]

const TAB_IDS = TABS.map((t) => t.id)

/** La sección activa vive en el hash de la URL: sobrevive a recargas y al
 *  botón atrás del navegador sin añadir un router. */
function readTabFromHash() {
  if (typeof window === 'undefined') return 'dashboard'
  const raw = window.location.hash.replace(/^#\/?/, '').trim()
  return TAB_IDS.includes(raw) ? raw : 'dashboard'
}

export default function App() {
  const [tab, setTab] = useState(readTabFromHash)
  const [showAuth, setShowAuth] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const tabStartRef = useRef(0)

  // Fase 0: mide el cambio de sección (clic → primer frame con la nueva
  // sección pintada).
  const switchTab = useCallback(
    (next) => {
      if (next === tab) return
      tabStartRef.current = now()
      setTab(next)
    },
    [tab]
  )

  useEffect(() => {
    if (!tabStartRef.current) return undefined
    const started = tabStartRef.current
    tabStartRef.current = 0
    const raf = window.requestAnimationFrame(() => {
      recordSample('section.switch', now() - started)
    })
    return () => window.cancelAnimationFrame(raf)
  }, [tab])

  const {
    user,
    data,
    loadingData,
    dataReady,
    firstLoad,
    toasts,
    lastSavedAt,
    lastLoadMs,
    pendingWrites,
    addToast,
    dismissToast,
    actions,
  } = useFinanceData()

  const [theme, setTheme] = useState(() => localStorage.getItem('finanzas_theme') || 'light')
  const [displayCurrency, setDisplayCurrency] = useState(
    () => localStorage.getItem('finanzas_display_currency') || 'USDT'
  )
  const [hideAmounts, setHideAmounts] = useState(() => readHideAmounts())
  const [showMethodTag, setShowMethodTagState] = useState(() =>
    readBoolPreference(PREF_KEYS.showMethodTag, true)
  )
  const [showCategoryTag, setShowCategoryTagState] = useState(() =>
    readBoolPreference(PREF_KEYS.showCategoryTag, true)
  )

  const setShowMethodTag = useCallback(
    (value) => {
      const next = Boolean(value)
      setShowMethodTagState(next)
      writeBoolPreference(PREF_KEYS.showMethodTag, next)
    },
    []
  )
  const setShowCategoryTag = useCallback(
    (value) => {
      const next = Boolean(value)
      setShowCategoryTagState(next)
      writeBoolPreference(PREF_KEYS.showCategoryTag, next)
    },
    []
  )
  const preferencesValue = useMemo(
    () => ({ showMethodTag, showCategoryTag, setShowMethodTag, setShowCategoryTag }),
    [showMethodTag, showCategoryTag, setShowMethodTag, setShowCategoryTag]
  )

  const [rates, setRates] = useState({ paralelo: 50, bcv: 45 })
  const [manualRate, setManualRate] = useState(null)
  const [loadingRate, setLoadingRate] = useState(false)

  const activeRate = manualRate ?? rates.paralelo ?? 50
  const bcvRate = rates.bcv || activeRate

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('finanzas_theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('finanzas_display_currency', displayCurrency)
  }, [displayCurrency])

  // Al cambiar de sección se vuelve arriba y no se hereda el scroll de la
  // anterior. Cada pestaña se guarda en el hash para conservarla al recargar.
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (window.location.hash !== `#${tab}`) {
      window.history.replaceState(null, '', `#${tab}`)
    }
    window.scrollTo(0, 0)
  }, [tab])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onHashChange = () => setTab(readTabFromHash())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    writeHideAmounts(hideAmounts)
  }, [hideAmounts])

  useEffect(() => {
    writeBoolPreference(PREF_KEYS.showMethodTag, showMethodTag)
  }, [showMethodTag])

  useEffect(() => {
    writeBoolPreference(PREF_KEYS.showCategoryTag, showCategoryTag)
  }, [showCategoryTag])

  // Fase 2: un solo índice compartido por secciones y formularios.
  const derived = useMemo(() => buildDerivedIndex(data), [data])
  const debtStates = derived.debtStates
  const upcomingDebts = useMemo(
    () => getUpcomingDebts(data.debts || [], debtStates, derived.today),
    [data.debts, debtStates, derived.today]
  )

  // Precarga perezosa del resto de secciones una vez pintada la activa.
  useEffect(() => {
    preloadSections(tab)
    // Solo al arrancar: no hace falta repetirlo en cada cambio de pestaña.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refreshRates = useCallback(async () => {
    setLoadingRate(true)
    try {
      const r = await fetchAutoRates()
      setRates(r)
    } finally {
      setLoadingRate(false)
    }
  }, [])

  useEffect(() => {
    refreshRates()
  }, [refreshRates])

  return (
    <ErrorBoundary>
    <PrivacyProvider hideAmounts={hideAmounts}>
    <PreferencesProvider value={preferencesValue}>
    <div className="min-h-screen bg-bg pb-24 text-ink sm:pb-12">
      <RateBar
        rate={activeRate}
        displayCurrency={displayCurrency}
        onChangeDisplayCurrency={setDisplayCurrency}
        loadingData={loadingData}
        hideLoadingBadge={firstLoad}
        pendingWrites={pendingWrites}
        onOpenSettings={() => setShowSettings(true)}
        reminders={upcomingDebts}
        onNavigate={switchTab}
        hideAmounts={hideAmounts}
        onToggleHideAmounts={() => setHideAmounts((prev) => !prev)}
      />

      {/* Navegación Desktop */}
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <nav
          aria-label="Secciones principales"
          className="mb-6 hidden gap-6 border-b border-border pt-2 sm:flex"
        >
          {TABS.map((t) => {
            const Icon = t.icon
            const active = tab === t.id
            return (
              <button
                key={t.id}
                onClick={() => switchTab(t.id)}
                className={`relative flex items-center gap-2 border-b-2 pb-3 pt-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  active
                    ? 'border-accent text-ink'
                    : 'border-transparent text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-accent' : 'text-ink-subtle'}`} />
                {t.label}
              </button>
            )
          })}
        </nav>

        <main className="pt-5 sm:pt-0">
          <Suspense fallback={<SectionFallback />}>
            {tab === 'dashboard' && (
              <Dashboard
                data={data}
                derived={derived}
                rate={activeRate}
                bcvRate={bcvRate}
                displayCurrency={displayCurrency}
                loadingData={loadingData}
                dataReady={dataReady}
                actions={actions}
                onNavigate={switchTab}
              />
            )}
            {tab === 'movements' && (
              <Movements
                data={data}
                derived={derived}
                rate={activeRate}
                bcvRate={bcvRate}
                loadingData={loadingData}
                actions={actions}
              />
            )}
            {tab === 'debts' && (
              <Debts
                data={data}
                derived={derived}
                rate={activeRate}
                bcvRate={bcvRate}
                loadingData={loadingData}
                actions={actions}
              />
            )}
            {tab === 'savings' && (
              <Savings
                data={data}
                derived={derived}
                rate={activeRate}
                bcvRate={bcvRate}
                loadingData={loadingData}
                actions={actions}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* Navegación Móvil Inferior */}
      <nav
        aria-label="Navegación móvil"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] sm:hidden"
      >
        {TABS.map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              onClick={() => switchTab(t.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition ${
                active ? 'text-accent' : 'text-ink-subtle'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{t.label}</span>
            </button>
          )
        })}
      </nav>

      {showSettings && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <SettingsModal
              onClose={() => setShowSettings(false)}
              rates={rates}
              manualRate={manualRate}
              onManualRate={(val) => {
                setManualRate(val)
                addToast(val === null ? 'Tasa automática restaurada' : `Tasa manual: ${formatNumber(val)} Bs.`)
              }}
              onRefreshRate={async () => {
                setManualRate(null)
                await refreshRates()
                addToast('Tasas actualizadas')
              }}
              loadingRate={loadingRate}
              theme={theme}
              onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              user={user}
              onOpenAuth={() => setShowAuth(true)}
              onSignOut={() => {
                supabase?.auth.signOut()
                addToast('Sesión cerrada')
              }}
              data={data}
              actions={actions}
              lastSavedAt={lastSavedAt}
              lastLoadMs={lastLoadMs}
              loadingData={loadingData}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {showAuth && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <AuthModal onClose={() => setShowAuth(false)} />
          </Suspense>
        </ErrorBoundary>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      <LoadingOverlay open={firstLoad} />
    </div>
    </PreferencesProvider>
    </PrivacyProvider>
    </ErrorBoundary>
  )
}
