import { memo } from 'react'
import AmountInput from '../AmountInput'
import { formatCurrency, formatInputNumber, parseAmount } from '../../lib/formatters'
import { CURRENCY_LABELS, CURRENCY_OPTIONS } from '../../lib/ledger/constants'

/**
 * Subcomponentes memoizados de `MovementForm` (Fase 2).
 *
 * Todos reciben callbacks estables (guardados en refs dentro del formulario) y
 * valores primitivos, de modo que escribir una nota no vuelve a renderizar el
 * selector de cuentas ni la calculadora.
 */

const SELECT_CLASS =
  'w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent'

function AccountSelectComponent({
  label,
  value,
  options,
  balances,
  emptyLabel,
  onChange,
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-ink-muted">{label}</label>
      <select value={value} onChange={onChange} className={SELECT_CLASS}>
        {emptyLabel && <option value="">{emptyLabel}</option>}
        {options.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {formatCurrency(balances.get(a.id) || 0, a.currency)}
          </option>
        ))}
      </select>
    </div>
  )
}

export const AccountSelect = memo(AccountSelectComponent)

/** Monto + método de pago. */
function AmountAndMethodComponent({
  usesPaymentMethod,
  amountCurrency,
  amount,
  onAmountChange,
  showCalculator,
  calcOpen,
  onToggleCalculator,
  amountConversionNote,
  methods,
  methodId,
  onMethodChange,
}) {
  return (
    <div className={`grid gap-2.5 ${usesPaymentMethod ? 'grid-cols-2' : 'grid-cols-1'}`}>
      <div className="min-w-0">
        <div className="mb-1 flex items-center justify-between gap-2">
          <label className="text-xs font-medium text-ink-muted">
            Monto ({CURRENCY_LABELS[amountCurrency]})
          </label>
          {showCalculator && (
            <button
              type="button"
              onClick={onToggleCalculator}
              aria-label="Calcular desde otra moneda"
              aria-expanded={calcOpen}
              title="Calcular desde otra moneda"
              className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                calcOpen
                  ? 'bg-accent-soft text-accent'
                  : 'text-ink-subtle hover:bg-surface-subtle hover:text-accent'
              }`}
            >
              <CalcIcon />
            </button>
          )}
        </div>
        <AmountInput
          required
          value={amount}
          onChange={onAmountChange}
          className="w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
        />
        {amountConversionNote && (
          <p className="mt-1 text-[11px] text-ink-subtle">
            Dijiste{' '}
            <strong className="text-ink">
              {formatInputNumber(amountConversionNote.value)}{' '}
              {CURRENCY_LABELS[amountConversionNote.from]}
            </strong>{' '}
            ≈ {formatCurrency(parseAmount(amount) || 0, amountCurrency)} al tipo de cambio actual.
          </p>
        )}
      </div>
      {usesPaymentMethod && (
        <div className="min-w-0">
          <label className="mb-1 block text-xs font-medium text-ink-muted">Método de pago</label>
          <select value={methodId} onChange={onMethodChange} className={SELECT_CLASS}>
            {methods.length === 0 && <option value="">Sin métodos</option>}
            {methods.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  )
}

function CalcIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5"
      aria-hidden="true"
    >
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <line x1="8" x2="16" y1="6" y2="6" />
      <line x1="8" x2="8" y1="14" y2="14" />
      <line x1="12" x2="12" y1="14" y2="14" />
      <line x1="16" x2="16" y1="14" y2="14" />
    </svg>
  )
}

export const AmountAndMethod = memo(AmountAndMethodComponent)

/** Calculadora de conversión. */
function CalculatorPanelComponent({
  calcOpen,
  calcCurrency,
  calcAmount,
  onCalcCurrencyChange,
  onCalcAmountChange,
  onClose,
  onApply,
  calcValid,
  calcParsed,
  calcConverted,
  amountCurrency,
  effectiveRate,
  effectiveBcv,
}) {
  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-surface-subtle/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
          <span className="text-accent">
            <CalcIcon />
          </span>
          Calculadora
        </p>
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] font-medium text-ink-subtle hover:text-ink"
        >
          Cerrar
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <label className="mb-1 block text-[11px] font-medium text-ink-muted">
            Cantidad en {CURRENCY_LABELS[calcCurrency]}
          </label>
          <AmountInput
            value={calcAmount}
            onChange={onCalcAmountChange}
            className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
          />
        </div>
        <div className="min-w-0">
          <label className="mb-1 block text-[11px] font-medium text-ink-muted">Desde moneda</label>
          <select
            value={calcCurrency}
            onChange={onCalcCurrencyChange}
            className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
          >
            {CURRENCY_OPTIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="rounded-lg bg-surface px-2.5 py-2 text-xs text-ink">
        {calcValid ? (
          <>
            {formatCurrency(calcParsed, calcCurrency)} ={' '}
            <strong className="tabular-nums">{formatCurrency(calcConverted, amountCurrency)}</strong>
          </>
        ) : (
          <span className="text-ink-subtle">
            Escribe una cantidad para convertir a {CURRENCY_LABELS[amountCurrency]}.
          </span>
        )}
      </p>
      <p className="text-[10px] text-ink-subtle">
        Usa las tasas actuales: Bs./USDT{' '}
        {formatCurrency(effectiveRate, 'VES').replace('Bs. ', '')} · BCV{' '}
        {formatCurrency(effectiveBcv, 'VES').replace('Bs. ', '')}. Al aplicar solo completa el
        monto; puedes editarlo después.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!calcValid}
          onClick={onApply}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          Aplicar monto
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
        >
          Cancelar
        </button>
      </div>
    </div>
  )
}

export const CalculatorPanel = memo(CalculatorPanelComponent)
