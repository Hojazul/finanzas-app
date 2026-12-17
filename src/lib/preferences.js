export const PREF_KEYS = {
  showMethodTag: 'finanzas_show_method_tag',
  showCategoryTag: 'finanzas_show_category_tag',
}

export function readBoolPreference(key, fallback = true) {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return fallback
    return raw !== 'false'
  } catch {
    return fallback
  }
}

export function writeBoolPreference(key, value) {
  try {
    localStorage.setItem(key, value ? 'true' : 'false')
  } catch {
    // Sin acceso a localStorage: el estado vive en memoria.
  }
}
