export default function TagVisibilitySwitch({
  label,
  description,
  checked,
  onChange,
  ariaLabel,
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle/50 px-3 py-2">
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-ink">{label}</p>
        {description && (
          <p className="mt-0.5 text-[10px] leading-snug text-ink-subtle">{description}</p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel || label}
        onClick={() => onChange?.(!checked)}
        className="inline-flex h-10 w-12 shrink-0 items-center justify-center rounded-xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span
          className={`flex h-6 w-11 items-center rounded-full p-1 transition-colors ${
            checked ? 'bg-accent' : 'bg-border-strong'
          }`}
        >
          <span
            className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-[220ms] ease-[var(--motion-ease-out)] ${
              checked ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </span>
      </button>
    </div>
  )
}
