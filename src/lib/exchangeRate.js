const RATE_CACHE_KEY = 'finanzas_exchange_rate_cache'

/**
 * Obtiene automáticamente las tasas de cambio en Venezuela (Paralelo y BCV)
 * desde ve.dolarapi.com, con respaldo en caché local.
 */
export async function fetchAutoRates() {
  try {
    const res = await fetch('https://ve.dolarapi.com/v1/dolares')
    if (!res.ok) throw new Error('Error consultando tasa')
    const data = await res.json()

    const paraleloItem = data.find((d) => d.fuente === 'paralelo')
    const oficialItem = data.find((d) => d.fuente === 'oficial')

    const rates = {
      paralelo: Number(paraleloItem?.promedio) || 0,
      bcv: Number(oficialItem?.promedio) || 0,
      updatedAt: new Date().toISOString(),
    }

    if (rates.paralelo > 0 || rates.bcv > 0) {
      localStorage.setItem(RATE_CACHE_KEY, JSON.stringify(rates))
      return rates
    }
    throw new Error('Tasas inválidas')
  } catch {
    const cached = localStorage.getItem(RATE_CACHE_KEY)
    if (cached) {
      return JSON.parse(cached)
    }
    return {
      paralelo: 50,
      bcv: 45,
      updatedAt: null,
      isFallback: true,
    }
  }
}
