const NUMBER_LOCALE = 'es-VE'

export function formatNumber(amount, decimals = 2) {
  const num = Number(amount) || 0
  return num.toLocaleString(NUMBER_LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

export function formatUSDT(amount) {
  return `${formatNumber(amount)} USDT`
}

export function formatVES(amount) {
  return `Bs. ${formatNumber(amount)}`
}

export function formatBCV(amount) {
  return `$ ${formatNumber(amount)} BCV`
}

export function formatCurrency(amount, currency) {
  if (currency === 'VES') return formatVES(amount)
  if (currency === 'USD_BCV') return formatBCV(amount)
  return formatUSDT(amount)
}

/**
 * Interpreta montos escritos por el usuario aceptando coma o punto.
 * Convención prioritaria: punto = miles, coma = decimales (1.234,56).
 * También tolera formato inglés (1,234.56) y decimales con punto (12.50).
 */
export function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN
  if (value === null || value === undefined) return NaN

  let raw = String(value).trim().replace(/\s+/g, '')
  if (!raw) return NaN

  const negative = raw.startsWith('-')
  raw = raw.replace(/[^\d.,]/g, '')
  if (!raw) return NaN

  const dots = (raw.match(/\./g) || []).length
  const commas = (raw.match(/,/g) || []).length
  let normalized

  if (dots > 0 && commas > 0) {
    // El último separador que aparece es el decimal; el otro es de miles.
    const lastDot = raw.lastIndexOf('.')
    const lastComma = raw.lastIndexOf(',')
    if (lastComma > lastDot) {
      normalized = raw.replace(/\./g, '').replace(/,/g, '.')
    } else {
      normalized = raw.replace(/,/g, '')
    }
  } else if (commas > 0) {
    normalized = commas === 1 ? raw.replace(',', '.') : raw.replace(/,/g, '')
  } else if (dots > 0) {
    if (dots === 1) {
      const [left, right] = raw.split('.')
      // 1.500 -> miles (mil quinientos); 0.500 -> decimal.
      if (left.length >= 1 && left.length <= 3 && left !== '0' && right.length === 3) {
        normalized = left + right
      } else {
        normalized = raw
      }
    } else {
      normalized = raw.replace(/\./g, '')
    }
  } else {
    normalized = raw
  }

  if (!/^\d+(\.\d+)?$/.test(normalized)) return NaN
  const num = Number(normalized)
  if (!Number.isFinite(num)) return NaN
  return negative ? -num : num
}

/** Convierte un número a texto editable con coma decimal (sin separador de miles). */
export function formatInputNumber(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return ''
  return String(num).replace('.', ',')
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

export function daysUntil(dateStr, today = todayISO()) {
  if (!dateStr) return null
  const base = new Date(today + 'T00:00:00')
  const target = new Date(dateStr + 'T00:00:00')
  return Math.round((target - base) / (1000 * 60 * 60 * 24))
}

const SHORT_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
]

/** Devuelve un encabezado de fecha corto: Hoy, Ayer o "15 dic". */
export function formatShortDate(dateStr, today = todayISO()) {
  if (!dateStr) return ''
  if (dateStr === today) return 'Hoy'

  const todayParts = String(today).split('-').map(Number)
  if (todayParts.length === 3 && todayParts.every(Number.isFinite)) {
    const y = new Date(Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2]))
    y.setUTCDate(y.getUTCDate() - 1)
    const yesterday = `${y.getUTCFullYear()}-${String(y.getUTCMonth() + 1).padStart(2, '0')}-${String(y.getUTCDate()).padStart(2, '0')}`
    if (dateStr === yesterday) return 'Ayer'
  }

  const [, month, day] = String(dateStr).split('-').map(Number)
  if (!month || !day || !SHORT_MONTHS[month - 1]) return dateStr
  return `${day} ${SHORT_MONTHS[month - 1]}`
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
