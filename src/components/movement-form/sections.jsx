import { memo } from 'react'
import { Loader2, Tag, X } from 'lucide-react'
import AmountInput from '../AmountInput'
import { CURRENCY_LABELS } from '../../lib/ledger/constants'

/**
 * Bloques memoizados de `MovementForm` (Fase 2): tasas, comisión/fecha,
 * categoría/nota, previsualización del borrador y acciones.
 */

const SELECT_CLASS =
  'w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent'

/** Tasas aplicadas cuando hay conversión entre monedas. */
function RatesBlockComponent({
  needsParallel,
  needsBcv,
  rateInput,
  bcvInput,
  onRateChange,
  onBcvChange,
}) {
  if (!needsParallel && !needsBcv) return null
  return (
    <>
      {needsParallel && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            Tasa aplicada (Bs./USDT)
          </label>
          <AmountInput
            value={rateInput}
            onChange={onRateChange}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm font-mono tabular-nums text-ink outline-none focus:border-accent"
          />
        </div>
      )}
      {needsBcv && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            Tasa BCV (Bs./$ BCV)
          </label>
          <AmountInput
            value={bcvInput}
            onChange={onBcvChange}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm font-mono tabular-nums text-ink outline-none focus:border-accent"
          />
        </div>
      )}
      {needsParallel && needsBcv && (
        <p className="text-[11px] text-ink-subtle">
          Se usan ambas tasas para convertir entre USDT y $ BCV vía bolívares.
        </p>
      )}
    </>
  )
}

export const RatesBlock = memo(RatesBlockComponent)

/** Comisión y fecha. */
function FeeAndDateComponent({ mode, accountCurrency, feeAmount, onFeeChange, date, onDateChange }) {
  return (
    <div className={`grid gap-2.5 ${mode === 'income' ? 'grid-cols-1' : 'grid-cols-2'}`}>
      {mode !== 'income' && (
        <div className="min-w-0">
          <label className="mb-1 block text-xs font-medium text-ink-muted">
            {mode === 'transfer'
              ? 'Comisión (opcional)'
              : `Comisión (${CURRENCY_LABELS[accountCurrency]})`}
          </label>
          <AmountInput
            value={feeAmount}
            onChange={onFeeChange}
            className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
          />
        </div>
      )}
      <div className="min-w-0">
        <label className="mb-1 block text-xs font-medium text-ink-muted">Fecha</label>
        <input
          type="date"
          value={date}
          onChange={onDateChange}
          className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
        />
      </div>
    </div>
  )
}

export const FeeAndDate = memo(FeeAndDateComponent)

/** Selector de categoría con creación rápida. */
function CategoryBlockComponent({
  showNewCat,
  newCatName,
  creatingCat,
  categories,
  categoryId,
  onCategoryChange,
  onToggleNewCategory,
  onNewCatNameChange,
  onCreateCategory,
  onCancelNewCategory,
  canAddCategory,
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <label className="text-xs font-medium text-ink-muted">Categoría</label>
        {canAddCategory && (
          <button
            type="button"
            onClick={onToggleNewCategory}
            aria-expanded={showNewCat}
            className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            <Tag className="h-3 w-3" /> {showNewCat ? 'Cerrar' : 'Nueva categoría'}
          </button>
        )}
      </div>
      <select value={categoryId} onChange={onCategoryChange} className={SELECT_CLASS}>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      {showNewCat && canAddCategory && (
        <div className="mt-1.5 rounded-xl border border-border bg-surface-subtle p-2">
          <label
            htmlFor="new-category-name"
            className="mb-1 block text-[11px] font-medium text-ink-muted"
          >
            Nombre de la categoría
          </label>
          <div className="flex gap-1.5">
            <input
              id="new-category-name"
              type="text"
              value={newCatName}
              onChange={(e) => onNewCatNameChange(e.target.value)}
              className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
            />
            <button
              type="button"
              disabled={creatingCat}
              onClick={onCreateCategory}
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
            >
              {creatingCat ? '...' : 'Crear'}
            </button>
            <button
              type="button"
              onClick={onCancelNewCategory}
              aria-label="Cancelar nueva categoría"
              className="inline-flex items-center justify-center rounded-lg border border-border bg-surface px-2 py-1.5 text-ink-muted hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export const CategoryBlock = memo(CategoryBlockComponent)

/** Nota (opcional). */
function NoteBlockComponent({ note, onNoteChange }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-ink-muted">Nota (opcional)</label>
      <input
        type="text"
        value={note}
        onChange={onNoteChange}
        className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
      />
    </div>
  )
}

export const NoteBlock = memo(NoteBlockComponent)

/** Previsualización del borrador: filas, líneas, aviso y error. */
function DraftPreviewComponent({ rows, lines, warning, error }) {
  const hasRows = rows.length > 0
  const hasLines = lines.length > 0
  if (!hasRows && !hasLines && !warning && !error) return null
  return (
    <>
      {hasRows && (
        <div className="space-y-1.5 rounded-xl bg-accent-soft px-3 py-2.5 text-xs text-ink">
          {rows.map((row, idx) => (
            <div
              key={idx}
              className={`flex items-baseline justify-between gap-3 ${
                row.emphasis ? 'border-t border-accent/20 pt-1.5' : ''
              }`}
            >
              <span className="shrink-0 text-ink-muted">{row.label}</span>
              <span
                className={`text-right tabular-nums ${
                  row.emphasis ? 'font-semibold text-ink' : 'font-medium text-ink'
                }`}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>
      )}
      {hasLines && (
        <div className="space-y-1 rounded-xl bg-accent-soft px-3 py-2.5 text-xs text-ink">
          {lines.map((line, idx) => (
            <p key={idx}>{line}</p>
          ))}
        </div>
      )}
      {warning && !error && (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-[11px] font-medium text-warning">
          {warning}
        </p>
      )}
      {error && (
        <p className="rounded-xl bg-negative-soft px-3 py-2 text-xs font-medium text-negative">
          {error}
        </p>
      )}
    </>
  )
}

export const DraftPreview = memo(DraftPreviewComponent)

/** Botonera final. */
function SubmitActionsComponent({ busy, onCancel, submitLabel }) {
  return (
    <div className="flex gap-2 pt-1">
      {onCancel && (
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="w-1/3 rounded-xl border border-border bg-surface-subtle py-2.5 text-sm font-medium text-ink hover:border-border-strong disabled:opacity-50"
        >
          Cancelar
        </button>
      )}
      <button
        type="submit"
        disabled={busy}
        className={`press inline-flex items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 ${
          onCancel ? 'w-2/3' : 'w-full'
        }`}
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {busy ? 'Guardando...' : submitLabel}
      </button>
    </div>
  )
}

export const SubmitActions = memo(SubmitActionsComponent)
