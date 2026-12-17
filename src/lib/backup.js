/**
 * Respaldo de datos: exportar e importar la copia completa en JSON.
 */

export function buildBackupFile(data, userEmail) {
  return {
    app: 'finanzas-app',
    format: 1,
    exported_at: new Date().toISOString(),
    account: userEmail || null,
    data: {
      accounts: data?.accounts || [],
      categories: data?.categories || [],
      payment_methods: data?.payment_methods || [],
      movements: data?.movements || [],
      movement_legs: data?.movement_legs || [],
      debts: data?.debts || [],
      savings_goals: data?.savings_goals || [],
    },
  }
}

export function downloadJSON(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Valida el JSON importado. Devuelve `{ ok, error, data }`.
 * Solo acepta el formato propio para no meter basura en la base.
 */
export function parseBackupFile(text) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'El archivo no es un JSON válido.' }
  }
  if (!parsed || parsed.app !== 'finanzas-app' || !parsed.data) {
    return { ok: false, error: 'El archivo no parece ser una copia de Finanzas App.' }
  }
  const required = ['accounts', 'categories', 'payment_methods', 'movements']
  for (const key of required) {
    if (!Array.isArray(parsed.data[key])) {
      return { ok: false, error: `La copia no trae la sección "${key}".` }
    }
  }
  return {
    ok: true,
    data: {
      accounts: parsed.data.accounts,
      categories: parsed.data.categories,
      payment_methods: parsed.data.payment_methods,
      movements: parsed.data.movements,
      movement_legs: Array.isArray(parsed.data.movement_legs)
        ? parsed.data.movement_legs
        : [],
      debts: Array.isArray(parsed.data.debts) ? parsed.data.debts : [],
      savings_goals: Array.isArray(parsed.data.savings_goals)
        ? parsed.data.savings_goals
        : [],
    },
    exportedAt: parsed.exported_at || null,
    count: {
      movements: parsed.data.movements.length,
      accounts: parsed.data.accounts.length,
    },
  }
}

export function backupFilename() {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `finanzas-respaldo-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate()
  )}.json`
}
