export const CURRENCIES = ['USDT', 'VES', 'USD_BCV']

/**
 * Idioma del reconocimiento de voz (Web Speech API).
 * `es-419` (español latinoamericano) tiene mejor soporte que `es-VE`;
 * `es-ES` queda como fallback si el navegador rechaza el primero.
 */
export const SPEECH_RECOGNITION_LANG = 'es-419'
export const SPEECH_RECOGNITION_FALLBACK_LANG = 'es-ES'
export const SPEECH_RECOGNITION_LANGS = [
  SPEECH_RECOGNITION_LANG,
  SPEECH_RECOGNITION_FALLBACK_LANG,
]

export const CURRENCY_LABELS = {
  USDT: 'USDT',
  VES: 'Bs.',
  USD_BCV: '$ BCV',
}

export const CURRENCY_OPTIONS = [
  { id: 'USDT', label: 'USDT' },
  { id: 'VES', label: 'Bs. (VES)' },
  { id: 'USD_BCV', label: '$ BCV' },
]

const ACCOUNT_CURRENCY_PRIORITY = { VES: 0, USD_BCV: 1, USDT: 2 }

/**
 * Orden visual de cuentas: primero Bs. (VES), luego $ BCV y al final USDT.
 * No modifica datos ni reglas; solo el orden en selectores/listas.
 */
export function sortAccountsForDisplay(accounts = []) {
  return [...accounts].sort((a, b) => {
    const pa = ACCOUNT_CURRENCY_PRIORITY[a.currency] ?? 9
    const pb = ACCOUNT_CURRENCY_PRIORITY[b.currency] ?? 9
    return pa - pb
  })
}

export const MOVEMENT_TYPES = {
  INCOME: 'income',
  EXPENSE: 'expense',
  TRANSFER: 'transfer',
  EXCHANGE: 'exchange',
  DEBT_BORROW: 'debt_borrow',
  DEBT_LOAN: 'debt_loan',
  DEBT_PAYMENT: 'debt_payment',
  DEBT_COLLECTION: 'debt_collection',
  SAVINGS_DEPOSIT: 'savings_deposit',
  SAVINGS_WITHDRAWAL: 'savings_withdrawal',
  ADJUSTMENT_IN: 'adjustment_in',
  ADJUSTMENT_OUT: 'adjustment_out',
}

export const MOVEMENT_TYPE_LABELS = {
  income: 'Ingreso',
  expense: 'Gasto',
  transfer: 'Entre cuentas',
  exchange: 'Cambio',
  debt_borrow: 'Desembolso de deuda',
  debt_loan: 'Préstamo otorgado',
  debt_payment: 'Abono a deuda',
  debt_collection: 'Cobro de préstamo',
  savings_deposit: 'Aporte a ahorro',
  savings_withdrawal: 'Retiro de ahorro',
  adjustment_in: 'Ajuste positivo',
  adjustment_out: 'Ajuste negativo',
}

export const PAYMENT_METHOD_KINDS = [
  { id: 'binance_pay', label: 'Binance Pay' },
  { id: 'binance_wallet', label: 'Billetera Binance' },
  { id: 'pago_movil', label: 'Pago Móvil' },
  { id: 'bank_transfer', label: 'Transferencia bancaria' },
  { id: 'cash', label: 'Efectivo' },
  { id: 'card', label: 'Tarjeta' },
  { id: 'other', label: 'Otro' },
]

export const PAYMENT_METHOD_KIND_LABELS = Object.fromEntries(
  PAYMENT_METHOD_KINDS.map((k) => [k.id, k.label])
)

export const FEE_TYPES = [
  { id: 'none', label: 'Sin comisión' },
  { id: 'fixed', label: 'Fija' },
  { id: 'percent', label: 'Porcentual' },
]

export const FEE_TYPE_LABELS = Object.fromEntries(FEE_TYPES.map((t) => [t.id, t.label]))

export const PERIOD_LABELS = {
  day: 'Hoy',
  week: '7 días',
  month: 'Mes',
}

export const DEFAULT_PAYMENT_METHODS = [
  {
    name: 'Binance Pay',
    kind: 'binance_pay',
    currency: 'USDT',
    fee_type: 'none',
    fee_value: 0,
    min_fee: 0,
    is_active: true,
    sort_order: 10,
  },
  {
    name: 'Billetera Binance',
    kind: 'binance_wallet',
    currency: 'USDT',
    fee_type: 'fixed',
    fee_value: 0.06,
    min_fee: 0,
    is_active: true,
    sort_order: 20,
  },
  {
    name: 'Pago Móvil',
    kind: 'pago_movil',
    currency: 'VES',
    fee_type: 'percent',
    fee_value: 0.3,
    min_fee: 14,
    is_active: true,
    sort_order: 30,
  },
  {
    name: 'Transferencia bancaria',
    kind: 'bank_transfer',
    currency: 'VES',
    fee_type: 'none',
    fee_value: 0,
    min_fee: 0,
    is_active: true,
    sort_order: 40,
  },
  {
    name: 'Tarjeta',
    kind: 'card',
    currency: null,
    fee_type: 'none',
    fee_value: 0,
    min_fee: 0,
    is_active: true,
    sort_order: 45,
  },
  {
    name: 'Efectivo',
    kind: 'cash',
    currency: null,
    fee_type: 'none',
    fee_value: 0,
    min_fee: 0,
    is_active: true,
    sort_order: 50,
  },
]

export const DEFAULT_CATEGORIES = [
  { name: 'Salario / Trabajo', type: 'income', color: '#10b981' },
  { name: 'Freelance / Extra', type: 'income', color: '#06b6d4' },
  { name: 'Comida y Mercado', type: 'expense', color: '#f59e0b' },
  { name: 'Transporte', type: 'expense', color: '#3b82f6' },
  { name: 'Servicios / Internet', type: 'expense', color: '#8b5cf6' },
  { name: 'Salud', type: 'expense', color: '#ef4444' },
  { name: 'Gustos / Salidas', type: 'expense', color: '#ec4899' },
]

export const SYSTEM_FEE_CATEGORY = {
  name: 'Comisiones y cargos',
  type: 'expense',
  color: '#64748b',
  is_system: true,
}

export const DEFAULT_ACCOUNTS = [
  { name: 'Binance (USDT)', currency: 'USDT' },
  { name: 'Banco / Pago Móvil (Bs.)', currency: 'VES' },
]

export const LOCAL_KEY_V1 = 'finanzas_app_local_data_v1'
export const LOCAL_KEY_V2 = 'finanzas_app_local_data_v2'
export const LOCAL_KEY_V1_BACKUP = 'finanzas_app_local_data_v1_backup'

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export function isDebtGroup(type) {
  return type === 'debt_payment' || type === 'debt_collection' || type === 'debt_borrow' || type === 'debt_loan'
}

export function isSavingsGroup(type) {
  return type === 'savings_deposit' || type === 'savings_withdrawal'
}

export function isAdjustmentGroup(type) {
  return type === 'adjustment_in' || type === 'adjustment_out'
}

export function movementSign(type) {
  if (
    type === 'income' ||
    type === 'debt_collection' ||
    type === 'debt_borrow' ||
    type === 'savings_withdrawal' ||
    type === 'adjustment_in'
  ) {
    return 1
  }
  if (
    type === 'expense' ||
    type === 'debt_payment' ||
    type === 'debt_loan' ||
    type === 'savings_deposit' ||
    type === 'adjustment_out'
  ) {
    return -1
  }
  return 0
}
