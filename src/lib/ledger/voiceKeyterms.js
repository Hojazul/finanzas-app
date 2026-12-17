/**
 * Vocabulario que se envía al servicio de transcripción (Deepgram `keyterm`)
 * para que priorice los términos del dominio y los nombres reales del usuario.
 *
 * Es una función pura para poder probarla con `node:test`.
 */

const BASE_TERMS = [
  'USDT',
  'Binance Pay',
  'Billetera Binance',
  'Pago Móvil',
  'Transferencia bancaria',
  'BCV',
  'bolívares',
  'dólares',
  'ahorro',
  'aporte',
  'comisión',
  'deuda',
  'cuota',
  'préstamo',
  'cambio',
  'entre cuentas',
]

const MAX_TERMS = 40
const MAX_LENGTH = 40

export function buildKeyterms(data = {}) {
  const names = [
    ...(data.accounts || []).map((a) => a?.name),
    ...(data.savings_goals || []).map((g) => g?.name),
    ...(data.debts || []).map((d) => d?.creditor),
    ...(data.payment_methods || []).map((m) => m?.name),
  ]

  const seen = new Set()
  const out = []
  for (const raw of [...BASE_TERMS, ...names]) {
    const term = String(raw || '').replace(/\s+/g, ' ').trim()
    if (!term || term.length > MAX_LENGTH) continue
    const key = term.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(term)
    if (out.length >= MAX_TERMS) break
  }
  return out
}
