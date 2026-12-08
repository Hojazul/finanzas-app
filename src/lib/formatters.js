export function formatUSDT(amount) {
  const num = Number(amount) || 0
  return `${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USDT`
}

export function formatVES(amount) {
  const num = Number(amount) || 0
  return `Bs. ${num.toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatBCV(amount) {
  const num = Number(amount) || 0
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} BCV`
}

export function formatCurrency(amount, currency) {
  if (currency === 'VES') return formatVES(amount)
  if (currency === 'USD_BCV') return formatBCV(amount)
  return formatUSDT(amount)
}

export function toVES(amount, currency, paraleloRate, bcvRate) {
  const num = Number(amount) || 0
  if (currency === 'VES') return num
  if (currency === 'USD_BCV') return num * (Number(bcvRate) || Number(paraleloRate) || 1)
  return num * (Number(paraleloRate) || 1)
}

export function toUSDT(amount, currency, paraleloRate, bcvRate) {
  const num = Number(amount) || 0
  if (currency === 'USDT') return num
  const pRate = Number(paraleloRate) || 1
  if (currency === 'USD_BCV') {
    const bRate = Number(bcvRate) || pRate
    return pRate > 0 ? (num * bRate) / pRate : 0
  }
  return pRate > 0 ? num / pRate : 0
}

export function convertCurrency(amount, fromCurrency, toCurrency, paraleloRate, bcvRate) {
  if (fromCurrency === toCurrency) return Number(amount) || 0
  const ves = toVES(amount, fromCurrency, paraleloRate, bcvRate)
  if (toCurrency === 'VES') return ves
  if (toCurrency === 'USD_BCV') {
    const bRate = Number(bcvRate) || Number(paraleloRate) || 1
    return bRate > 0 ? ves / bRate : 0
  }
  const pRate = Number(paraleloRate) || 1
  return pRate > 0 ? ves / pRate : 0
}

export function todayISO() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function daysUntil(dateStr) {
  if (!dateStr) return null
  const today = new Date(todayISO() + 'T00:00:00')
  const target = new Date(dateStr + 'T00:00:00')
  return Math.round((target - today) / (1000 * 60 * 60 * 24))
}

export function exportToCSV(filename, rows) {
  if (!rows.length) return
  const headers = Object.keys(rows[0])
  const csvContent = [
    headers.join(','),
    ...rows.map((row) =>
      headers
        .map((h) => {
          const val = String(row[h] ?? '').replace(/"/g, '""')
          return `"${val}"`
        })
        .join(',')
    ),
  ].join('\n')

  const blob = new Blob(['\uFEFF' + csvContent], {
    type: 'text/csv;charset=utf-8;',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
