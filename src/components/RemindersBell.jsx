import { useEffect, useId, useRef, useState } from 'react'
import { Bell, AlertTriangle } from 'lucide-react'
import Money from './Money'

function ReminderRow({ reminder, onSelect }) {
  const isOverdue = reminder.daysLeft < 0
  const isToday = reminder.daysLeft === 0
  const days = Math.abs(reminder.daysLeft)
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-surface-subtle/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <AlertTriangle
          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
            isOverdue ? 'text-negative' : 'text-warning'
          }`}
        />
        <div className="min-w-0">
          <p className="break-words text-xs font-medium text-ink">
            {reminder.direction === 'receivable' && (
              <span className="mr-1.5 rounded bg-positive-soft px-1.5 py-0.5 text-[10px] font-semibold text-positive">
                Cobro
              </span>
            )}
            {reminder.creditor}
            {reminder.description ? ` — ${reminder.description}` : ''}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-subtle">
            {isOverdue
              ? `Venció hace ${days} día${days === 1 ? '' : 's'}`
              : isToday
              ? 'Vence hoy'
              : `Vence en ${reminder.daysLeft} día${reminder.daysLeft === 1 ? '' : 's'} (${reminder.due_date})`}
          </p>
        </div>
      </div>
      <Money
        amount={reminder.remaining}
        currency={reminder.currency}
        className={`shrink-0 text-xs font-semibold tabular-nums ${
          reminder.direction === 'receivable' ? 'text-positive' : 'text-negative'
        }`}
      />
    </button>
  )
}

export default function RemindersBell({ reminders = [], onNavigate }) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const count = reminders.length
  const overdue = reminders.filter((r) => r.daysLeft < 0)
  const today = reminders.filter((r) => r.daysLeft === 0)
  const upcoming = reminders.filter((r) => r.daysLeft > 0)

  const goToDebts = () => {
    setOpen(false)
    onNavigate?.('debts')
  }

  return (
    <div ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={
          count > 0
            ? `Recordatorios (${count} próximo${count === 1 ? '' : 's'})`
            : 'Recordatorios'
        }
        title="Recordatorios"
        className={`press relative flex h-8 w-8 items-center justify-center rounded-lg border bg-surface transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
          open
            ? 'border-accent/50 text-ink'
            : 'border-border text-ink-muted hover:border-border-strong hover:text-ink'
        }`}
      >
        <Bell className="h-4 w-4" />
        {count > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-negative px-1 text-[10px] font-bold leading-none text-white">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Recordatorios de deudas"
          className="absolute right-0 top-full z-40 mt-2.5 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-surface shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
            <p className="text-xs font-semibold text-ink">Recordatorios</p>
            {count > 0 && (
              <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                {count}
              </span>
            )}
          </div>

          {count === 0 ? (
            <p className="px-3 py-5 text-center text-xs text-ink-subtle">
              No hay recordatorios por ahora
            </p>
          ) : (
            <div className="hide-scrollbar max-h-80 overflow-y-auto">
              {overdue.length > 0 && (
                <div>
                  <p className="bg-negative-soft/60 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-negative">
                    Vencidos
                  </p>
                  <div className="divide-y divide-border">
                    {overdue.map((r) => (
                      <ReminderRow key={r.id} reminder={r} onSelect={goToDebts} />
                    ))}
                  </div>
                </div>
              )}
              {today.length > 0 && (
                <div>
                  <p className="bg-warning-soft/60 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-warning">
                    Vencen hoy
                  </p>
                  <div className="divide-y divide-border">
                    {today.map((r) => (
                      <ReminderRow key={r.id} reminder={r} onSelect={goToDebts} />
                    ))}
                  </div>
                </div>
              )}
              {upcoming.length > 0 && (
                <div>
                  <p className="bg-surface-subtle px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                    Próximos 3 días
                  </p>
                  <div className="divide-y divide-border">
                    {upcoming.map((r) => (
                      <ReminderRow key={r.id} reminder={r} onSelect={goToDebts} />
                    ))}
                  </div>
                </div>
              )}
              <div className="border-t border-border px-3 py-2 text-right">
                <button
                  type="button"
                  onClick={goToDebts}
                  className="text-xs font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                >
                  Ir a Deudas
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
