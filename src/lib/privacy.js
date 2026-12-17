import { formatCurrency } from './formatters.js'

export const HIDE_AMOUNTS_KEY = 'finanzas_hide_amounts'
export const MASKED_AMOUNT = '••••'

/** Devuelve el formato enmascarado según la moneda, sin exponer el monto. */
export function maskCurrency(currency) {
  if (currency === 'VES') return `Bs. ${MASKED_AMOUNT}`
  if (currency === 'USD_BCV') return `$ ${MASKED_AMOUNT} BCV`
  return `${MASKED_AMOUNT} USDT`
}

/**
 * Formatea un monto respetando el modo privacidad.
 * `signed` conserva el signo (+/-) aunque el monto esté oculto.
 */
export function formatMoney(amount, currency, { hidden = false, signed = false } = {}) {
  const num = Number(amount) || 0
  if (hidden) {
    const sign = signed ? (num > 0 ? '+' : num < 0 ? '-' : '') : ''
    return `${sign}${maskCurrency(currency)}`
  }
  if (signed) {
    return `${num > 0 ? '+' : ''}${formatCurrency(num, currency)}`
  }
  return formatCurrency(num, currency)
}

export function readHideAmounts() {
  try {
    return localStorage.getItem(HIDE_AMOUNTS_KEY) === 'true'
  } catch {
    return false
  }
}

export function writeHideAmounts(hidden) {
  try {
    localStorage.setItem(HIDE_AMOUNTS_KEY, hidden ? 'true' : 'false')
  } catch {
    // Sin acceso a localStorage (modo restringido): el estado vive en memoria.
  }
}
