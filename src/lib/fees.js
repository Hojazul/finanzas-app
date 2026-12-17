import { PAYMENT_METHOD_KIND_LABELS, FEE_TYPE_LABELS } from './ledger/constants.js'

export function round4(value) {
  const num = Number(value) || 0
  return Number(num.toFixed(4))
}

export function isMethodCompatible(method, currency) {
  if (!method || method.is_active === false) return false
  if (!method.currency) return true
  return method.currency === currency
}

export function compatibleMethods(paymentMethods = [], currency) {
  return paymentMethods
    .filter((m) => isMethodCompatible(m, currency))
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
}

export function getDefaultMethod(paymentMethods = [], currency) {
  const list = compatibleMethods(paymentMethods, currency)
  if (!list.length) return null
  return list.find((m) => m.kind === 'binance_pay') || list[0]
}

/**
 * Calcula la comisión de un método.
 * percent: fee_value son puntos porcentuales (0.30 = 0.30 %), con mínimo min_fee.
 * fixed: fee_value fijo (con min_fee como piso si existiera).
 */
export function calcFee(method, baseAmount, currency) {
  if (!method || method.fee_type === 'none') return 0
  if (method.currency && currency && method.currency !== currency) return 0
  const base = Math.max(0, Number(baseAmount) || 0)
  const min = Math.max(0, Number(method.min_fee) || 0)
  const value = Math.max(0, Number(method.fee_value) || 0)
  if (method.fee_type === 'fixed') return round4(Math.max(min, value))
  if (method.fee_type === 'percent') return round4(Math.max(min, (base * value) / 100))
  return 0
}

export function describeMethodFee(method) {
  if (!method) return 'Sin método'
  if (method.fee_type === 'none') return 'Sin comisión'
  if (method.fee_type === 'fixed') {
    return `${FEE_TYPE_LABELS.fixed}: ${method.fee_value} ${method.currency || ''}`.trim()
  }
  const min = Number(method.min_fee) > 0 ? ` · mín. ${method.min_fee}` : ''
  return `${Number(method.fee_value)} %${min}`
}

export function methodKindLabel(kind) {
  return PAYMENT_METHOD_KIND_LABELS[kind] || kind || 'Otro'
}

export const DEFAULT_EXCHANGE_FEE_USDT = 0.06

/** Comisión por defecto de un cambio según la moneda de origen. */
export function getExchangeDefaultFee(currency) {
  return currency === 'USDT' ? DEFAULT_EXCHANGE_FEE_USDT : 0
}

/**
 * Método por defecto para cambios desde Bs. (P2P):
 * Transferencia bancaria si existe (sin comisión), luego el primer método compatible.
 */
export function getDefaultExchangeMethod(paymentMethods = [], currency = 'VES') {
  const list = compatibleMethods(paymentMethods, currency)
  if (list.length === 0) return null
  const bankTransfer = list.find((m) => m.kind === 'bank_transfer')
  if (bankTransfer) return bankTransfer
  return list[0]
}

const normalizeText = (value) =>
  String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

function pickAccountByCurrency(accounts, currency, keywords = []) {
  const candidates = accounts.filter((a) => a.currency === currency)
  if (candidates.length === 0) return null
  if (keywords.length > 0) {
    const preferred = candidates.find((a) => {
      const name = normalizeText(a.name)
      return keywords.some((keyword) => name.includes(keyword))
    })
    if (preferred) return preferred
  }
  return candidates[0]
}

/**
 * Cuentas por defecto para un cambio:
 * - USDT → Bs.: Binance (o primera USDT) → cuenta con "venezuela"/"bdv" (o primera VES).
 * - Bs. → USDT: invierte el criterio anterior.
 */
export function getExchangeDefaultAccounts(accounts = [], direction = 'USDT_VES') {
  const active = accounts.filter((a) => !a.archived_at)
  const usdt = pickAccountByCurrency(active, 'USDT', ['binance'])
  const ves = pickAccountByCurrency(active, 'VES', ['venezuela', 'bdv'])
  if (direction === 'VES_USDT') {
    return { originId: ves?.id || '', targetId: usdt?.id || '' }
  }
  return { originId: usdt?.id || '', targetId: ves?.id || '' }
}
