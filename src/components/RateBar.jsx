import { useEffect, useRef, useState } from 'react'
import { Settings, Loader2, ChevronDown, Check, Eye, EyeOff, CloudOff } from 'lucide-react'
import { formatNumber } from '../lib/formatters'
import RemindersBell from './RemindersBell'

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
  hideLoadingBadge = false,
  pendingWrites = 0,
  onOpenSettings,
  reminders = [],
  onNavigate,
  hideAmounts = false,
  onToggleHideAmounts,
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const itemRefs = useRef([])
  const focusOnOpenRef = useRef(false)

  const activeOption =
    DISPLAY_OPTIONS.find((opt) => opt.id === displayCurrency) || DISPLAY_OPTIONS[0]

  useEffect(() => {
    if (!menuOpen) return
    const onMouseDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setMenuOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!menuOpen) return
    if (focusOnOpenRef.current) {
      focusOnOpenRef.current = false
      const activeIndex = DISPLAY_OPTIONS.findIndex((opt) => opt.id === displayCurrency)
      const target = itemRefs.current[activeIndex >= 0 ? activeIndex : 0]
      target?.focus()
    }
  }, [menuOpen, displayCurrency])

  const closeAndFocusTrigger = () => {
    setMenuOpen(false)
    triggerRef.current?.focus()
  }

  const selectCurrency = (currency) => {
    onChangeDisplayCurrency(currency)
    closeAndFocusTrigger()
  }

  const handleTriggerKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (menuOpen) {
        const activeIndex = DISPLAY_OPTIONS.findIndex((opt) => opt.id === displayCurrency)
        const targetIndex =
          e.key === 'ArrowUp'
            ? (activeIndex <= 0 ? DISPLAY_OPTIONS.length - 1 : activeIndex - 1)
            : activeIndex >= 0
            ? activeIndex
            : 0
        itemRefs.current[targetIndex]?.focus()
      } else {
        focusOnOpenRef.current = true
        setMenuOpen(true)
      }
    }
  }

  const handleItemKeyDown = (e, index) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      itemRefs.current[(index + 1) % DISPLAY_OPTIONS.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      itemRefs.current[
        (index - 1 + DISPLAY_OPTIONS.length) % DISPLAY_OPTIONS.length
      ]?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      itemRefs.current[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      itemRefs.current[DISPLAY_OPTIONS.length - 1]?.focus()
    } else if (e.key === 'Tab') {
      setMenuOpen(false)
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface md:bg-surface/90 md:backdrop-blur-md">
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
            {loadingData && !hideLoadingBadge && (
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                <Loader2 className="h-3 w-3 animate-spin text-accent" />
                <span className="hidden xs:inline">Cargando</span>
              </span>
            )}
            {pendingWrites > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning"
                title={`${pendingWrites} guardado${pendingWrites === 1 ? '' : 's'} esperando conexión`}
              >
                <CloudOff className="h-3 w-3" />
                {pendingWrites}
              </span>
            )}
          </div>
        </div>

        {/* Selector de moneda de vista + Tasa discreta + Recordatorios + Privacidad + Configuración */}
        <div className="relative flex items-center gap-1.5 shrink-0 sm:gap-2">
          <div ref={containerRef} className="relative">
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              onKeyDown={handleTriggerKeyDown}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Moneda de visualización: ${activeOption.label}`}
              className={`press inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium text-ink transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                menuOpen
                  ? 'border-accent/50 bg-surface-subtle'
                  : 'border-border bg-surface hover:border-border-strong hover:bg-surface-subtle/60'
              }`}
            >
              <span>{activeOption.label}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-ink-subtle transition-transform ${
                  menuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Seleccionar moneda de visualización"
                className="absolute right-0 top-full z-40 mt-1.5 w-40 overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-xl"
              >
                {DISPLAY_OPTIONS.map((opt, index) => {
                  const active = displayCurrency === opt.id
                  return (
                    <button
                      key={opt.id}
                      ref={(el) => {
                        itemRefs.current[index] = el
                      }}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      tabIndex={-1}
                      onClick={() => selectCurrency(opt.id)}
                      onKeyDown={(e) => handleItemKeyDown(e, index)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        active
                          ? 'bg-accent-soft text-ink'
                          : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <Check className="h-3.5 w-3.5 text-accent" aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
            )}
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

          <RemindersBell reminders={reminders} onNavigate={onNavigate} />

          <button
            type="button"
            onClick={onToggleHideAmounts}
            aria-pressed={hideAmounts}
            aria-label={hideAmounts ? 'Mostrar montos' : 'Ocultar montos'}
            title={hideAmounts ? 'Mostrar montos' : 'Ocultar montos'}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border bg-surface transition hover:border-border-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              hideAmounts
                ? 'border-accent/50 bg-accent-soft text-accent'
                : 'border-border text-ink-muted'
            }`}
          >
            {hideAmounts ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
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
