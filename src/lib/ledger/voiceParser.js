import { parseAmount, todayISO } from '../formatters.js'
import { getDebtStatesMap, getGoalStatesMap } from './selectors.js'

const NUMBER_WORDS = {
  cero: 0,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veintiun: 21,
  veintiuno: 21,
  veintiuna: 21,
  veintidos: 22,
  veintitres: 23,
  veinticuatro: 24,
  veinticinco: 25,
  veintiseis: 26,
  veintisiete: 27,
  veintiocho: 28,
  veintinueve: 29,
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
  cien: 100,
  ciento: 100,
  doscientos: 200,
  doscientas: 200,
  trescientos: 300,
  trescientas: 300,
  cuatrocientos: 400,
  cuatrocientas: 400,
  quinientos: 500,
  quinientas: 500,
  seiscientos: 600,
  seiscientas: 600,
  setecientos: 700,
  setecientas: 700,
  ochocientos: 800,
  ochocientas: 800,
  novecientos: 900,
  novecientas: 900,
  mil: 1000,
  millon: 1000000,
  millones: 1000000,
}

export function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function evaluateNumberWords(words) {
  let total = 0
  let current = 0
  let used = false
  for (const w of words) {
    if (!(w in NUMBER_WORDS)) continue
    used = true
    const n = NUMBER_WORDS[w]
    if (n === 1000) {
      current = current === 0 ? 1 : current
      total += current * 1000
      current = 0
    } else if (n === 1000000) {
      current = current === 0 ? 1 : current
      total += current * 1000000
      current = 0
    } else {
      current += n
    }
  }
  return used ? total + current : null
}

// Artículos que también significan "1". Solo cuentan como número cuando
// acompañan a una moneda ("un dólar"); en "un gasto de 1000" son texto.
const NUMBER_ARTICLES = new Set(['un', 'uno', 'una'])
const CURRENCY_WORDS = new Set([
  'dolar', 'dolares', 'usd', 'usdt', 'tether',
  'bolivar', 'bolivares', 'bolo', 'bolos', 'bs', 'ves',
  'bcv', 'euro', 'euros',
])

function isCurrencyWord(token) {
  return CURRENCY_WORDS.has(String(token || '').replace(/[.,;:!?]+$/g, ''))
}

function isNumberishToken(token) {
  return /^\d+(?:[.,]\d+)?$/.test(token) || token in NUMBER_WORDS
}

function replaceNumberWords(text) {
  const tokens = text.split(/\s+/).filter(Boolean)
  const out = []
  let i = 0
  while (i < tokens.length) {
    const token = tokens[i]

    // "un dólar", "una bolívar": el artículo sí es un monto.
    // "un gasto de 1000": es texto y no debe crear un candidato falso.
    if (NUMBER_ARTICLES.has(token)) {
      const next = tokens[i + 1] || ''
      if (isCurrencyWord(next)) {
        out.push('1')
        i += 1
        continue
      }
      out.push(token)
      i += 1
      continue
    }

    if (!(token in NUMBER_WORDS)) {
      out.push(token)
      i += 1
      continue
    }

    const seq = [token]
    let j = i + 1
    while (j < tokens.length) {
      const next = tokens[j]
      if (next in NUMBER_WORDS) {
        seq.push(next)
        j += 1
        continue
      }
      if (
        (next === 'y' || next === 'con') &&
        j + 1 < tokens.length &&
        (tokens[j + 1] in NUMBER_WORDS || /^\d+(?:[.,]\d+)?$/.test(tokens[j + 1]))
      ) {
        seq.push(next)
        j += 1
        continue
      }
      break
    }

    // "cincuenta con treinta" -> 50.30
    const conIdx = seq.indexOf('con')
    if (conIdx > 0) {
      const left = evaluateNumberWords(seq.slice(0, conIdx))
      const rightWords = seq.slice(conIdx + 1)
      const rightNum = /^\d+(?:[.,]\d+)?$/.test(rightWords[0] || '')
        ? parseAmount(rightWords[0])
        : evaluateNumberWords(rightWords)
      if (left != null && Number.isFinite(rightNum)) {
        const decimalStr = String(rightNum)
        const decimals = /^\d+$/.test(decimalStr) ? 10 ** decimalStr.length : 10
        const val = left + rightNum / decimals
        out.push(String(val).replace('.', ','))
      } else {
        out.push(...seq)
      }
    } else {
      const filtered = seq.filter((t) => t !== 'y')
      const val = evaluateNumberWords(filtered)
      if (val != null) out.push(String(val))
      else out.push(...seq)
    }
    i = j
  }
  return out.join(' ')
}

function extractNumbers(text) {
  const matches = []
  const re = /\d+(?:[.,]\d+)?/g
  let m
  while ((m = re.exec(text)) !== null) {
    matches.push({ raw: m[0], value: parseAmount(m[0]), index: m.index, end: m.index + m[0].length })
  }
  return matches
}

function wordAround(text, index, token) {
  const strip = (w) => String(w || '').replace(/^[.,;:!?¿¡"']+|[.,;:!?¿¡"']+$/g, '')
  const before = text.slice(Math.max(0, index - 30), index).split(/\s+/)
  const after = text.slice(index + token.length, index + token.length + 30).split(/\s+/)
  return {
    prevWord: strip(before[before.length - 1]),
    nextWord: strip(after.filter(Boolean)[0]),
    nextWord2: strip(after.filter(Boolean)[1]),
    prevWord2: strip(before[before.length - 2]),
  }
}

function currencyNearNumber(text, num) {
  const around = wordAround(text, num.index, num.raw)
  const check = (w, next) => {
    if (!w) return null
    if (['usdt', 'tether', 'ti'].includes(w)) return 'USDT'
    if (['bs', 'bolivar', 'bolivares', 'bolo', 'bolos', 'ves'].includes(w)) return 'VES'
    if (w === 'bcv') return 'USD_BCV'
    if (['dolar', 'dolares', 'usd'].includes(w)) {
      if (next === 'bcv' || next === 'oficial') return 'USD_BCV'
      return 'USD'
    }
    return null
  }
  // Distancia 1 = pegada al número; 2 = un token más lejos.
  if (check(around.nextWord, around.nextWord2)) return { currency: check(around.nextWord, around.nextWord2), distance: 1 }
  if (check(around.prevWord, around.prevWord2)) return { currency: check(around.prevWord, around.prevWord2), distance: 1 }
  if (check(around.nextWord2, around.nextWord)) return { currency: check(around.nextWord2, around.nextWord), distance: 2 }
  if (check(around.prevWord2, around.prevWord)) return { currency: check(around.prevWord2, around.prevWord), distance: 2 }
  return null
}

function detectCurrency(text) {
  if (/\b(usdt|tether|ti)\b/.test(text)) return { currency: 'USDT', ambiguous: false }
  if (/\b(bs|bolivares?|bolos?|ves)\b/.test(text)) return { currency: 'VES', ambiguous: false }
  if (/\bbc v\b/.test(text) || /\bbc v\b/.test(text) || /dolar(es)?\s+(bcv|oficial)/.test(text)) {
    return { currency: 'USD_BCV', ambiguous: false }
  }
  if (/\bbc v\b/.test(text.replace(/\s+/g, ' ')) || /dolar(es)?\s+(bcv|oficial)/.test(text)) {
    return { currency: 'USD_BCV', ambiguous: false }
  }
  if (/\bbc v\b|dolares?\s+bcv|\bbcv\b/.test(text)) return { currency: 'USD_BCV', ambiguous: false }
  if (/\b(dolares?|usd)\b/.test(text)) return { currency: null, ambiguous: true }
  return { currency: null, ambiguous: false }
}

function hasWord(text, words) {
  return words.some((w) => new RegExp(`\\b${w}\\b`, 'i').test(text))
}

/**
 * Corrige confusiones típicas del reconocedor de voz (ya normalizado:
 * minúsculas y sin tildes) antes de parsear montos y entidades.
 */
const SPEECH_CONFUSIONS = [
  // "BCV" dicho con letras o mal transcrito.
  [/\bb\s+c\s+v\b/g, 'bcv'],
  [/\bbe\s+ce\s+uve\b/g, 'bcv'],
  [/\bbe\s+ce\s+ve\b/g, 'bcv'],
  [/\bbese\b/g, 'bcv'],
  [/\bu\s+(?:ese|es)\s+de\b/g, 'usdt'],
  [/\busd\s+t\b/g, 'usdt'],
  [/\bt\s+usdt\b/g, 'usdt'],
  [/\btether\b/g, 'usdt'],
  [/\bbolos?\b/g, 'bolivares'],
  [/\bves\b/g, 'bolivares'],
  [/\bpagomovil\b/g, 'pago movil'],
  [/\bpago\s+movi\b/g, 'pago movil'],
  [/\bbinan(?:ce)?\b/g, 'binance'],
  [/\bviletera\b/g, 'billetera'],
  // "5$" o "30 $ BCV" dictados o escritos con el signo.
  [/\$\s*bcv\b/g, 'dolares bcv'],
  [/\$/g, ' dolares '],
]

export function normalizeSpeechText(text) {
  let out = normalizeText(text)
  for (const [pattern, replacement] of SPEECH_CONFUSIONS) {
    out = out.replace(pattern, replacement)
  }
  return out.replace(/\s+/g, ' ').trim()
}

// ---------------------------------------------------------------------------
// Varios movimientos en una frase
// ---------------------------------------------------------------------------

// Verbos que abren una operación nueva. Ya llegan normalizados (minúsculas,
// sin tildes), igual que el texto que se analiza.
const ACTION_VERBS = new Set([
  'gaste',
  'gastar',
  'gasto',
  'compre',
  'comprar',
  'compra',
  'pague',
  'pagar',
  'pago',
  'abone',
  'abonar',
  'abono',
  'cambie',
  'cambiar',
  'cambio',
  'convierti',
  'converti',
  'convertir',
  'recibi',
  'recibir',
  'recibo',
  'ingrese',
  'ingresar',
  'aporte',
  'aportar',
  'transferi',
  'transferir',
  'vendi',
  'vender',
  'cobre',
  'cobrar',
  'saque',
  'sacar',
  'retire',
  'retirar',
  'ahorre',
  'ahorrar',
  'guarde',
  'guardar',
  'preste',
  'prestar',
  'pedi',
  'pedir',
])

// Conectores que siempre abren un segmento nuevo.
const STRONG_CONNECTORS = new Set([
  'tambien',
  'ademas',
  'aparte',
  'luego',
  'despues',
  'primero',
  'segundo',
  'tercero',
  'cuarto',
  'quinto',
  'finalmente',
])

// Conectores que solo abren segmento delante de "a" (otra a Celina…).
const ORDINAL_CONNECTORS = new Set(['otra', 'otro'])

// Frases compuestas donde el verbo funciona como sustantivo propio:
// "pago movil" es un método de pago, no una operación.
const COMPOUND_VERB_PHRASES = [
  ['pago', 'movil'],
  ['pago', 'pay'],
]

// Artículos y preposiciones que convierten un verbo en sustantivo:
// "el pago móvil", "con una compra", "de un abono".
const NOMINAL_MARKERS = new Set([
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'al',
  'del',
  'mi',
  'mis',
])

const MAX_SEGMENTS = 8

function hasLetter(token) {
  return /[a-z]/i.test(token)
}

/**
 * Corta por puntuación (coma, punto, punto y coma) solo cuando va seguida de
 * espacio. Así "1089,32" o "1089.32" quedan intactos.
 */
function splitClauses(text) {
  return text
    .split(/[.;,]+(?=\s)/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
}

/**
 * Divide una cláusula en operaciones usando verbos de acción y conectores.
 * Los números ya vienen convertidos a dígitos, así que "cincuenta y tres" no
 * se parte.
 */
function splitClauseByVerbs(clause) {
  const tokens = clause.split(/\s+/).filter(Boolean)
  const out = []
  let current = []

  const flush = () => {
    if (!current.length) return
    // Conectores sueltos al final del trozo no aportan; se descartan.
    while (
      current.length &&
      (STRONG_CONNECTORS.has(current[current.length - 1]) ||
        current[current.length - 1] === 'y' ||
        current[current.length - 1] === 'e')
    ) {
      current.pop()
    }
    if (current.length) out.push(current.join(' '))
    current = []
  }

  const isNumberToken = (t) => isNumberishToken(t) || /^\d/.test(t)

  // "pago movil" / "pago pay": es el método de pago, no un verbo.
  const isCompoundVerb = (idx) =>
    COMPOUND_VERB_PHRASES.some(([first, second]) =>
      tokens[idx] === first && tokens[idx + 1] === second
    )

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    const next = tokens[i + 1]
    const prev = tokens[i - 1]

    if (isCompoundVerb(i)) {
      current.push(token, next)
      i += 1
      continue
    }

    if (STRONG_CONNECTORS.has(token)) {
      // "un yogur y también 5$": no dejar la "y" pegada al trozo anterior.
      const last = current[current.length - 1]
      if (last === 'y' || last === 'e') current.pop()
      flush()
      continue
    }

    if ((token === 'y' || token === 'e') && ACTION_VERBS.has(next)) {
      flush()
      continue
    }

    if (ORDINAL_CONNECTORS.has(token) && (next === 'a' || ACTION_VERBS.has(next))) {
      flush()
      current = [token]
      continue
    }

    if (
      ACTION_VERBS.has(token) &&
      current.length > 0 &&
      // "por un yogur", "por gasto hormiga": el "verbo" es parte de la nota.
      !['por', 'para', 'de', 'con', 'en', 'del'].includes(prev) &&
      // "el pago móvil", "una compra de comida", "un abono a Maritza":
      // el verbo es sustantivo, no abre una operación nueva.
      !NOMINAL_MARKERS.has(prev) &&
      // "5 y 10 dólares" es un solo movimiento: no cortar pegado a un número.
      !isNumberToken(prev)
    ) {
      // "gasté 5 y el martes gasté 7": la fecha que precede al verbo pertenece
      // al movimiento nuevo, no al anterior.
      let cut = current.length
      while (cut > 0) {
        const t = current[cut - 1]
        const clean = cleanNoteWord(t)
        if (TEMPORAL_WORDS.has(clean) || (TEMPORAL_FILLERS.has(clean) && clean !== 'y')) {
          cut -= 1
          continue
        }
        break
      }
      const carriesTemporal =
        cut < current.length && cut > 0 && (current[cut - 1] === 'y' || current[cut - 1] === 'e')
      const carried = carriesTemporal ? current.slice(cut) : []
      if (carriesTemporal) current = current.slice(0, cut - 1)

      flush()
      current = [...carried, token]
      continue
    }

    current.push(token)
  }

  flush()
  return out
}

/** Fusiona trozos demasiado cortos (restos de conectores) con el anterior. */
function mergeShortPieces(pieces) {
  const out = []
  for (const piece of pieces) {
    const useful = piece.split(/\s+/).filter((t) => hasLetter(t)).length
    if (useful < 1 && out.length) {
      out[out.length - 1] = `${out[out.length - 1]} ${piece}`.trim()
      continue
    }
    out.push(piece)
  }
  return out
}

const WEEKDAYS = new Set([
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
])

const MONTH_NAMES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'setiembre',
  'octubre',
  'noviembre',
  'diciembre',
]

const TEMPORAL_WORDS = new Set([
  'ayer',
  'hoy',
  'anteayer',
  'manana',
  'hace',
  'dia',
  'dias',
  'pasado',
  'anterior',
  ...WEEKDAYS,
  ...MONTH_NAMES,
])

const TEMPORAL_FILLERS = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'y', 'a', 'en'])

/**
 * ¿El trozo es solo una fecha ("ayer", "el lunes", "el 12 de diciembre")?
 * Sirve para no convertirlo en una tarjeta vacía: se fusiona con la operación
 * vecina para que la fecha se aplique al movimiento correcto.
 */
function isTemporalFragment(piece) {
  const tokens = piece.split(/\s+/).filter(Boolean)
  if (!tokens.length) return true
  if (tokens.some((t) => ACTION_VERBS.has(t))) return false

  const leftover = tokens.filter((token) => {
    const clean = cleanNoteWord(token)
    if (!clean) return false
    if (TEMPORAL_WORDS.has(clean)) return false
    if (TEMPORAL_FILLERS.has(clean)) return false
    // "12/12", "12-12-2026", "12"
    if (/^[\d/-]+$/.test(clean)) return false
    return true
  })
  return leftover.length === 0
}

/**
 * Une los trozos que solo aportan fecha con la operación siguiente (fecha al
 * inicio) o con la anterior (fecha al final).
 */
function mergeTemporalPieces(pieces) {
  const out = [...pieces]
  for (let i = 0; i < out.length; i += 1) {
    if (!isTemporalFragment(out[i])) continue
    if (i + 1 < out.length) {
      out[i + 1] = `${out[i]} ${out[i + 1]}`.trim()
      out[i] = ''
    } else if (i > 0) {
      out[i - 1] = `${out[i - 1]} ${out[i]}`.trim()
      out[i] = ''
    }
  }
  return out.filter(Boolean)
}

function clampSegments(pieces) {
  if (pieces.length <= MAX_SEGMENTS) {
    return { pieces, overflow: 0 }
  }
  const kept = pieces.slice(0, MAX_SEGMENTS - 1)
  const rest = pieces.slice(MAX_SEGMENTS - 1).join(', ')
  return { pieces: [...kept, rest], overflow: pieces.length - MAX_SEGMENTS + 1 }
}

const NOTE_STOPWORDS = new Set([
  'un',
  'una',
  'unos',
  'unas',
  'el',
  'la',
  'los',
  'las',
  'mi',
  'mis',
  'de',
  'del',
  'en',
])

function cleanNoteWord(word) {
  return String(word || '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim()
}

/**
 * Nota corta del segmento, para no perder el contexto que se dictó:
 * "5$ a Vivian por un yogur" → "Vivian · yogur".
 *
 * La persona y el motivo se buscan por separado, así el orden no importa:
 * "5$ en un yogur a Vivian" y "5$ a Vivian por un yogur" dan la misma nota.
 */
function extractSegmentNote(piece, draft, data = {}) {
  const tokens = piece.split(/\s+/).filter(Boolean)
  const parts = []

  const isStopToken = (token) => {
    if (!token) return true
    if (STRONG_CONNECTORS.has(token)) return true
    if (TEMPORAL_WORDS.has(token)) return true
    // El método de pago se dicta con "con": no es parte del motivo.
    if (token === 'con') return true
    // "a" introduce a la persona, que se extrae por separado.
    if (token === 'a') return true
    return false
  }

  // Persona/lugar tras "a" cuando no corresponde a una deuda, apartado ni cuenta.
  const hasEntity = Boolean(draft.debt_id || draft.savings_goal_id)
  if (!hasEntity) {
    const known = new Set()
    for (const item of [
      ...(data.accounts || []),
      ...(data.debts || []),
      ...(data.savings_goals || []),
    ]) {
      for (const raw of [item?.name, item?.creditor, item?.description]) {
        const norm = normalizeText(raw)
        if (norm) known.add(norm)
      }
    }
    const aIdx = tokens.indexOf('a')
    if (aIdx >= 0 && aIdx + 1 < tokens.length) {
      const next = tokens[aIdx + 1]
      // "de Binance a Banco…", "a Binance Pay": no es una persona.
      const isAccountWord = known.has(normalizeText(next)) || normalizeText(next) === 'banco'
      if (!isAccountWord) {
        const candidate = cleanNoteWord(next)
        const normalizedCandidate = normalizeText(candidate)
        if (
          candidate &&
          candidate.length >= 3 &&
          !/^\d/.test(candidate) &&
          !known.has(normalizedCandidate) &&
          !['la', 'el', 'los', 'las', 'mi', 'mis', 'una', 'un'].includes(normalizedCandidate)
        ) {
          parts.push(candidate)
        }
      }
    }
  }

  // Motivo: "en un yogur", "por un yogur", "para el almuerzo".
  const reasonIdx = tokens.findIndex((t) => t === 'por' || t === 'para' || t === 'en')
  if (reasonIdx >= 0) {
    const reason = []
    for (let i = reasonIdx + 1; i < tokens.length; i += 1) {
      const raw = tokens[i]
      // "por gasto hormiga": un verbo puede ser sustantivo al inicio del
      // motivo, pero no en medio ("... por la compra" ya quedó cubierto).
      if (ACTION_VERBS.has(raw) && reason.length > 0) break
      if (isStopToken(raw)) break
      const clean = cleanNoteWord(raw)
      // Artículos y preposiciones internas ("en el almuerzo") sí forman parte
      // del motivo, pero un número suelto ("en 1 yogur") no aporta.
      if (!clean) continue
      if (/^\d+$/.test(clean)) continue
      reason.push(clean)
    }
    let text = reason
      .filter(Boolean)
      // "en un yogur" → "yogur": el artículo inicial no aporta al motivo.
      .filter((t, i) => !(i === 0 && ['un', 'una', 'uno'].includes(t)))
      // "en transporte el lunes": el artículo que precede a la fecha sobra.
      .filter((t, i, arr) => !(i === arr.length - 1 && NOTE_STOPWORDS.has(t)))
      .join(' ')
      .trim()
    // Si el motivo coincide o empieza con la categoría ya detectada no
    // aporta nada: "en comida por un yogur" → "por un yogur" → "yogur".
    const matchedCategory = (data.categories || []).find(
      (c) => c.id === draft.category_id
    )
    if (text && matchedCategory) {
      const catWords = normalizeText(matchedCategory.name).split(/\s+/).filter(Boolean)
      let words = text.split(/\s+/).filter(Boolean)
      while (words.length && (catWords.includes(words[0]) || ['de', 'del', 'en', 'por', 'para'].includes(words[0]))) {
        words = words.slice(1)
      }
      text = words.join(' ').trim()
    }
    if (text) parts.push(text)
  }

  const note = stripNoteConnectors(parts.filter(Boolean).join(' · '))
    .replace(/\s+/g, ' ')
    .trim()
  return note.slice(0, 80)
}

/**
 * Interpreta varias operaciones dictadas en una sola frase.
 *
 * Devuelve los segmentos en el orden dictado (para revisarlos y editarlos) y
 * `order`, el orden recomendado de guardado: los cambios van primero para que
 * los gastos que dependen de ellos encuentren saldo.
 */
export function parseVoiceCommands(rawText, data = {}) {
  const original = String(rawText || '').trim()
  if (!original) {
    return { transcript: original, normalized: '', segments: [], order: [], warnings: [] }
  }

  const normalized = normalizeSpeechText(original)
  const numbered = replaceNumberWords(normalized)

  const pieces = []
  for (const clause of splitClauses(numbered)) {
    pieces.push(...splitClauseByVerbs(clause))
  }
  const merged = mergeTemporalPieces(mergeShortPieces(pieces))
  const { pieces: limited, overflow } = clampSegments(merged)

  const warnings = []
  if (overflow > 0) {
    warnings.push(
      `La frase traía ${limited.length + overflow - 1} operaciones; agrupé las últimas. Divide el dictado en tandas para mayor precisión.`
    )
  }

  const segments = limited.map((piece, index) => {
    const parsed = parseVoiceCommand(piece, data)
    const note = parsed.draft.note || extractSegmentNote(piece, parsed.draft, data)
    return {
      index,
      transcript: piece,
      draft: { ...parsed.draft, note },
      missing: parsed.missing,
      warnings: parsed.warnings,
      dependsOn: [],
      inheritedType: false,
    }
  })

  // Tipo heredado: "… a Vivian por un yogur y otra a Celina por gasto hormiga"
  // La segunda parte no repite el verbo, así que toma el tipo anterior.
  for (let i = 1; i < segments.length; i += 1) {
    const seg = segments[i]
    const unsure = seg.warnings.some((w) => w.includes('No identifiqué'))
    if (!unsure) continue
    segments[i] = {
      ...seg,
      draft: { ...seg.draft, type: segments[i - 1].draft.type },
      warnings: seg.warnings.filter((w) => !w.includes('No identifiqué')),
      inheritedType: true,
    }
  }

  // Dependencias informativas: un segmento sin cuenta propia que comparte
  // moneda con el destino de un cambio anterior.
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]
    if (seg.draft.account_id) continue
    const currency = seg.draft.currency
    if (!currency) continue
    const deps = []
    for (let j = 0; j < i; j += 1) {
      const prev = segments[j]
      if (prev.draft.type !== 'exchange') continue
      const target = (data.accounts || []).find((a) => a.id === prev.draft.target_account_id)
      if (target && target.currency === currency) deps.push(j)
    }
    if (deps.length) segments[i] = { ...seg, dependsOn: deps }
  }

  const exchanges = segments.filter((s) => s.draft.type === 'exchange').map((s) => s.index)
  const rest = segments.filter((s) => s.draft.type !== 'exchange').map((s) => s.index)
  const order = [...exchanges, ...rest]

  return {
    transcript: original,
    normalized,
    segments,
    order,
    warnings,
    needsReview: segments.some(
      (s) => s.missing.length > 0 || s.warnings.length > 0 || s.draft.confidence < 0.6
    ),
  }
}

/** Artículos iniciales que no aportan al motivo ("un yogur" → "yogur"). */
const NOTE_ARTICLE_RE = /^(?:un|una|unos|unas|el|la|los|las)\s+/i

/** Quita conectores iniciales del motivo ("por un yogur", "de comida"). */
function stripNoteConnectors(text) {
  let out = String(text || '').trim()
  let changed = true
  while (changed) {
    changed = false
    const withoutConnector = out.replace(/^(?:por|para|de|del|en|con)\s+/i, '')
    if (withoutConnector !== out) {
      out = withoutConnector
      changed = true
    }
    const withoutArticle = out.replace(NOTE_ARTICLE_RE, '')
    if (withoutArticle !== out) {
      out = withoutArticle
      changed = true
    }
  }
  return out.trim()
}

/**
 * Cuentas nombradas en la frase, en el orden en que se dijeron. Sirve para
 * que "de Binance a Banco de Venezuela" no dependa del orden del catálogo.
 */
function matchRouteAccounts(text, accounts) {
  const found = []
  for (const account of accounts || []) {
    const norm = normalizeText(account.name)
    if (!norm) continue
    let index = text.indexOf(norm)
    if (index < 0) {
      // Nombre parcial: se acepta una palabra suelta de 4+ letras.
      const word = norm.split(/\s+/).find((w) => w.length >= 4 && text.split(/\s+/).includes(w))
      if (word) index = text.indexOf(word)
    }
    if (index >= 0) found.push({ account, index })
  }
  return [...new Map(found.sort((a, b) => a.index - b.index).map((x) => [x.account.id, x])).values()].map(
    (x) => x.account
  )
}

function findByName(text, items, fields = ['name']) {  if (!items?.length) return null
  const textTokens = text.split(/\s+/).filter(Boolean)
  let best = null
  let bestScore = 0
  for (const item of items) {
    let score = 0
    for (const field of fields) {
      const norm = normalizeText(item[field])
      if (!norm) continue
      if (text.includes(norm)) {
        score = Math.max(score, 100 + norm.length)
        continue
      }
      const words = norm.split(/\s+/).filter((w) => w.length >= 3)
      for (const w of words) {
        if (textTokens.includes(w)) score = Math.max(score, 10 + w.length)
      }
    }
    if (score > bestScore) {
      bestScore = score
      best = item
    }
  }
  return best
}

function findMethod(text, methods) {
  const aliasRules = [
    { kind: 'binance_pay', words: ['binance pay', 'binancepay', 'pay'] },
    { kind: 'binance_wallet', words: ['billetera binance', 'billetera', 'wallet'] },
    { kind: 'pago_movil', words: ['pago movil', 'pago-movil'] },
    { kind: 'bank_transfer', words: ['transferencia', 'banco'] },
    { kind: 'cash', words: ['efectivo'] },
    { kind: 'card', words: ['tarjeta'] },
  ]
  for (const rule of aliasRules) {
    if (rule.words.some((w) => text.includes(w))) {
      const found = (methods || []).find((m) => m.kind === rule.kind && m.is_active !== false)
      if (found) return found
    }
  }
  return findByName(text, (methods || []).filter((m) => m.is_active !== false), ['name'])
}

const MONTHS = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
}

function isoDate(y, m, d) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/**
 * Fecha dicha en voz. Si la fecha resultante queda en el futuro se usa el año
 * anterior, porque un gasto/ingreso no se registra en el futuro.
 */
function dateFromText(text) {
  const today = todayISO()
  const base = new Date(today + 'T00:00:00')
  const shift = (days) => {
    const d = new Date(base)
    d.setDate(d.getDate() + days)
    return isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate())
  }

  if (/\banteayer\b/.test(text) || /\bantes de ayer\b/.test(text)) return shift(-2)
  if (/\bayer\b/.test(text)) return shift(-1)
  if (/\bmanana\b/.test(text)) return shift(1)
  const hace = text.match(/\bhace\s+(\d+)\s+dias?\b/)
  if (hace) return shift(-Number(hace[1]))

  // "el lunes", "el viernes pasado": día más reciente (incluye hoy si coincide).
  const weekdayMatch = text.match(
    new RegExp(`\\b(${[...WEEKDAYS].join('|')})\\b(?:\\s+(?:pasado|anterior))?`)
  )
  if (weekdayMatch) {
    const target = [...WEEKDAYS].indexOf(weekdayMatch[1])
    if (target >= 0) {
      // getDay(): 0 = domingo; se reordena a 0 = lunes.
      const todayDow = (base.getDay() + 6) % 7
      const diff = (todayDow - target + 7) % 7
      return shift(-diff)
    }
  }

  // "12 de diciembre" / "12 de diciembre de 2025"
  const mesNum = new RegExp(
    `\\b(\\d{1,2})\\s+de\\s+(${Object.keys(MONTHS).join('|')})(?:\\s+(?:de|del)\\s+(\\d{4}))?`
  ).exec(text)
  if (mesNum) {
    const day = Number(mesNum[1])
    const month = MONTHS[mesNum[2]]
    const yearExplicit = mesNum[3] ? Number(mesNum[3]) : null
    if (day >= 1 && day <= 31 && month) {
      if (yearExplicit) return isoDate(yearExplicit, month, day)
      const year = base.getFullYear()
      const candidate = isoDate(year, month, day)
      return candidate > today ? isoDate(year - 1, month, day) : candidate
    }
  }

  // "12/12/2026", "12-12-2026", "12/12"
  const numeric = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/.exec(text)
  if (numeric) {
    const day = Number(numeric[1])
    const month = Number(numeric[2])
    let year = numeric[3] ? Number(numeric[3]) : base.getFullYear()
    if (year < 100) year += 2000
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      if (!numeric[3]) {
        const candidate = isoDate(year, month, day)
        return candidate > today ? isoDate(year - 1, month, day) : candidate
      }
      return isoDate(year, month, day)
    }
  }

  return today
}

export function parseVoiceCommand(rawText, data = {}) {
  const original = String(rawText || '').trim()
  const normalized = normalizeSpeechText(original)
  const text = replaceNumberWords(normalized)
  const accounts = (data.accounts || []).filter((a) => !a.archived_at)
  const categories = data.categories || []
  // Solo deudas y metas con saldo pendiente: una deuda saldada o una meta
  // completada no debe capturar un dictado nuevo.
  const debtStates = getDebtStatesMap(data.debts || [], data.movements || [])
  const goalStates = getGoalStatesMap(
    data.savings_goals || [],
    data.movements || [],
    data.movement_legs || []
  )
  const debts = (data.debts || []).filter(
    (d) => !d.archived_at && (debtStates.get(d.id)?.remaining || 0) > 0.005
  )
  const goals = (data.savings_goals || []).filter(
    (g) => !g.archived_at && !goalStates.get(g.id)?.completed
  )
  const methods = data.payment_methods || []

  const warnings = []
  const missing = []
  const draft = {
    type: 'expense',
    amount: null,
    currency: null,
    account_id: null,
    target_account_id: null,
    category_id: null,
    debt_id: null,
    savings_goal_id: null,
    method_id: null,
    fee_amount: null,
    fee_currency: null,
    rate_used: null,
    date: dateFromText(text),
    note: '',
    replenish: false,
  }

  // --- Montos, tasa y comisión ---
  const numbers = extractNumbers(text)
  let rateUsed = null
  let feeAmount = null

  if (hasWord(text, ['cambie', 'cambio', 'convierti', 'converti'])) {
    const rateMatch = text.match(/\ba\s+(\d+(?:[.,]\d+)?)/)
    if (rateMatch) {
      rateUsed = parseAmount(rateMatch[1])
      draft.rate_used = rateUsed
    }
  }

  const feeMatch = text.match(/\bcomision(?:\s+de)?\s+(\d+(?:[.,]\d+)?)/)
  if (feeMatch) {
    feeAmount = parseAmount(feeMatch[1])
    draft.fee_amount = feeAmount
  } else if (/\bsin comision\b/.test(text)) {
    draft.fee_amount = 0
  }

  // Excluir números que son comisión o tasa
  const excludedRanges = []
  if (feeMatch) {
    const idx = text.indexOf(feeMatch[1], feeMatch.index)
    excludedRanges.push([idx, idx + feeMatch[1].length])
  }
  if (rateUsed != null) {
    const rateMatch = text.match(/\ba\s+(\d+(?:[.,]\d+)?)/)
    if (rateMatch) {
      const idx = text.indexOf(rateMatch[1], rateMatch.index)
      excludedRanges.push([idx, idx + rateMatch[1].length])
    }
  }
  const inExcluded = (num) =>
    excludedRanges.some(([start, end]) => num.index >= start && num.index < end)

  const detected = detectCurrency(text)
  const amountCandidates = numbers.filter((n) => !inExcluded(n) && Number.isFinite(n.value))
  let selected = null
  let nearCurrency = null
  // Gana el número con la moneda más pegada; si empatan, el primero.
  let bestDistance = Infinity
  for (const cand of amountCandidates) {
    const near = currencyNearNumber(text, cand)
    if (near && near.distance < bestDistance) {
      selected = cand
      nearCurrency = near.currency
      bestDistance = near.distance
    }
  }
  if (!selected && amountCandidates.length) {
    // Preferir el primero que no sea la tasa de cambio (suele ir después de "a")
    selected = amountCandidates[0]
  }
  if (selected) {
    draft.amount = selected.value
    if (nearCurrency === 'USD') {
      if (detected.currency) {
        draft.currency = detected.currency
      } else if (/\b(binance|usdt|tether)\b/.test(text)) {
        warnings.push('La moneda "dólares" es ambigua: elige USDT o $ BCV en el borrador.')
      } else {
        // Por defecto, "dólares" sin más es $ BCV (tasa oficial).
        draft.currency = 'USD_BCV'
      }
    } else if (nearCurrency) {
      draft.currency = nearCurrency
    }
  }

  if (!draft.currency) {
    if (detected.currency) draft.currency = detected.currency
    else if (detected.ambiguous) {
      if (/\b(binance|usdt|tether)\b/.test(text)) {
        warnings.push('No quedó claro si son USDT o $ BCV; revisa la moneda.')
      } else {
        draft.currency = 'USD_BCV'
      }
    }
  }
  if (!draft.amount) missing.push('monto')
  if (!draft.currency) missing.push('moneda')

  // --- Entidades ---
  const matchedAccount = findByName(text, accounts, ['name'])
  const matchedGoal = findByName(text, goals, ['name'])
  const matchedDebt = findByName(text, debts, ['creditor', 'description'])

  // Si lo nombrado existe pero ya no tiene saldo, se avisa en vez de dejarlo
  // como "no reconocí cuál".
  const settledDebt = findByName(
    text,
    (data.debts || []).filter((d) => !d.archived_at),
    ['creditor', 'description']
  )
  const completedGoal = findByName(
    text,
    (data.savings_goals || []).filter((g) => !g.archived_at),
    ['name']
  )
  if (!matchedDebt && settledDebt) {
    warnings.push('Esa deuda ya está saldada y no admite más abonos.')
    missing.push('deuda')
  }
  if (!matchedGoal && completedGoal) {
    warnings.push('Ese apartado ya alcanzó su meta; no se toma como aporte.')
    missing.push('apartado')
  }
  const matchedMethod = findMethod(text, methods)

  if (matchedMethod) draft.method_id = matchedMethod.id
  if (matchedAccount) draft.account_id = matchedAccount.id
  if (matchedGoal) draft.savings_goal_id = matchedGoal.id
  if (matchedDebt) draft.debt_id = matchedDebt.id

  /**
   * Dólares BCV no es una cuenta: es una tasa. Siempre se paga desde una
   * cuenta en bolívares. Devuelve la cuenta de esa moneda si hay exactamente
   * una; si hay varias, el usuario debe elegir.
   */
  const accountsByCurrency = (currency) =>
    accounts.filter((a) => a.currency === currency)

  // Moneda en la que el usuario dictó el monto (antes de convertirlo a la
  // moneda de la cuenta). Puede ser distinta de `draft.currency`.
  draft.amount_currency = draft.currency

  // --- Tipo de movimiento ---
  // Se incluyen formas conjugadas y el infinitivo ("abonar", "aportar"...)
  // porque al dictar es muy común usar el infinitivo.
  const incomeWords = [
    'recibi',
    'recibir',
    'recibo',
    'ingreso',
    'ingrese',
    'gane',
    'ganar',
    'salario',
  ]
  const expenseWords = [
    'gaste',
    'gastar',
    'gasto',
    'compre',
    'comprar',
    'compra',
    'pague',
    'pagar',
    'pago',
  ]
  const transferWords = [
    'transfiera',
    'transferi',
    'transferir',
    'transferencia',
    'pase',
    'pasar',
    'envie',
    'enviar',
    'entre cuentas',
    'entre mis cuentas',
  ]
  const exchangeWords = [
    'cambie',
    'cambiar',
    'cambio',
    'convierti',
    'convertir',
    'converti',
  ]
  const depositWords = [
    'aporte',
    'aportar',
    'ahorre',
    'ahorrar',
    'guarde',
    'guardar',
    'guarda',
    // "abonar a la meta": si hay apartado reconocido se trata como aporte;
    // si hay deuda en contexto, la rama de deuda tiene prioridad.
    'abonar',
    'abone',
    'abono',
    'depositar',
    'deposite',
  ]
  const withdrawWords = ['retire', 'retirar', 'retiro', 'saque', 'sacar']
  const debtWords = [
    'abone',
    'abonar',
    'abono',
    'deuda',
    'cancele',
    'cancelar',
    'cuota',
  ]
  // "me pagaron" es ambiguo: es ingreso si no hay deuda en contexto y es
  // abono/cobro cuando el comando se refiere a una deuda existente.
  const collectWords = ['cobre', 'cobro', 'me pago', 'me pagaron']
  const ambiguousPayWords = ['me pagaron', 'me pago']
  // "Aporté a la meta Laptop": si menciona meta/ahorro/apartado, es ahorro
  // aunque no coincida el nombre exacto con un apartado existente.
  const savingsIntentWords = ['meta', 'ahorro', 'apartado', 'apartar', 'ahorre']

  const isExchange = hasWord(text, exchangeWords)
  const isTransfer = hasWord(text, transferWords)
  const isDeposit =
    hasWord(text, depositWords) || hasWord(text, savingsIntentWords)
  const isWithdraw = hasWord(text, withdrawWords) && Boolean(matchedGoal)
  const isAmbiguousPay = hasWord(text, ambiguousPayWords)
  const debtReference =
    Boolean(matchedDebt) &&
    (hasWord(text, debtWords) ||
      hasWord(text, collectWords) ||
      hasWord(text, expenseWords) ||
      /\bde\s+/.test(text))
  const hasDebtKeyword =
    hasWord(text, ['deuda']) || hasWord(text, ['abone', 'abono', 'cancele'])

  if (isWithdraw) {
    draft.type = 'savings_withdrawal'
  } else if (debtReference || (matchedDebt && hasDebtKeyword)) {
    // La deuda manda: "abonar a la deuda de Juan" no es un ahorro aunque
    // use el verbo "abonar".
    const isCollection =
      matchedDebt.direction === 'receivable' ||
      (hasWord(text, collectWords) &&
        !hasWord(text, ['pague', 'pago', 'abone', 'abono']))
    draft.type = isCollection ? 'debt_collection' : 'debt_payment'
  } else if (
    hasDebtKeyword &&
    !matchedGoal &&
    hasWord(text, ['abone', 'abonar', 'abono', 'cancele', 'cancelar', 'cuota'])
  ) {
    // Menciona una deuda con verbo de pago pero no se encontró: pedir que la
    // elija. "me pagaron de la deuda..." sigue siendo ambiguo y no entra aquí.
    draft.type = 'debt_payment'
    missing.push('deuda')
    warnings.push('Mencionaste una deuda, pero no reconocí cuál. Elígela abajo.')
  } else if ((isDeposit && matchedGoal) || (hasWord(text, savingsIntentWords) && matchedGoal)) {
    draft.type = 'savings_deposit'
  } else if (isDeposit && !matchedDebt) {
    // Hay intención de aportar a una meta, pero no se reconoció cuál.
    draft.type = 'savings_deposit'
    missing.push('apartado')
    if (!completedGoal) {
      warnings.push('Parece un aporte a un apartado, pero no reconocí cuál. Elígelo abajo.')
    }
  } else if (isExchange) {
    draft.type = 'exchange'
  } else if (isTransfer) {
    draft.type = 'transfer'
  } else if (isAmbiguousPay) {
    // Sin deuda en contexto, "me pagaron" es un ingreso.
    draft.type = 'income'
  } else if (hasWord(text, incomeWords)) {
    draft.type = 'income'
  } else if (hasWord(text, expenseWords)) {
    draft.type = 'expense'
  } else {
    draft.type = 'expense'
    warnings.push('No identifiqué claramente el tipo de movimiento; revisa el borrador.')
  }

  // Cuentas origen/destino
  if (draft.type === 'exchange' || draft.type === 'transfer') {
    const matchedAccounts = matchRouteAccounts(text, accounts)
    if (matchedAccounts.length >= 2) {
      draft.account_id = matchedAccounts[0].id
      draft.target_account_id = matchedAccounts[1].id
    } else if (matchedAccounts.length === 1) {
      draft.account_id = matchedAccounts[0].id
    }
  } else if (!draft.account_id && draft.currency) {    // Deducción de cuenta por la moneda dicha:
    // - USDT  -> la cuenta en USDT.
    // - Bs.   -> la cuenta en bolívares.
    // - $ BCV -> es una TASA, no una cuenta: se paga desde bolívares.
    let targetCurrency = draft.currency
    if (draft.currency === 'USD_BCV') {
      const vesAccounts = accountsByCurrency('VES')
      targetCurrency = vesAccounts.length ? 'VES' : 'USD_BCV'
    }
    const candidates = accountsByCurrency(targetCurrency)
    if (candidates.length === 1) {
      draft.account_id = candidates[0].id
    } else if (candidates.length > 1) {
      warnings.push(
        `Dijiste ${draft.currency === 'USD_BCV' ? '$ BCV' : draft.currency} y hay varias cuentas en esa moneda: elige cuál.`
      )
    }
  }

  // Comisiones por defecto alineadas al plan de finanzas:
  // - Entre cuentas: sin comisión (0).
  // - Cambio: 0,06 USDT solo si se vende USDT (origen USDT, destino VES/BCV).
  if (feeAmount == null) {
    if (draft.type === 'transfer') {
      draft.fee_amount = 0
      draft.fee_currency = null
    } else if (draft.type === 'exchange' && draft.currency === 'USDT') {
      const targetAccount = accounts.find((a) => a.id === draft.target_account_id)
      const targetCurrency = targetAccount?.currency
      const sellsUsdt = !targetCurrency || targetCurrency !== 'USDT'
      if (sellsUsdt) {
        draft.fee_amount = 0.06
        draft.fee_currency = 'USDT'
      }
    }
  }

  // Categoría (solo ingreso/gasto)
  if (draft.type === 'income' || draft.type === 'expense') {
    const cat = findByName(
      text,
      categories.filter((c) => c.type === draft.type && !c.is_system),
      ['name']
    )
    if (cat) draft.category_id = cat.id
  }

  // Validaciones / faltantes
  if (draft.type === 'debt_payment' || draft.type === 'debt_collection') {
    if (!draft.debt_id) missing.push('deuda')
  }
  if (draft.type === 'savings_deposit' || draft.type === 'savings_withdrawal') {
    if (!draft.savings_goal_id) missing.push('apartado')
  }
  if (!draft.account_id && accounts.length > 0) missing.push('cuenta')

  // El motivo dictado también se guarda en un solo movimiento: antes la nota
  // solo se calculaba al partir una frase en varias operaciones.
  if (!draft.note) {
    draft.note = extractSegmentNote(text, draft, data)
  }

  const uniqueMissing = [...new Set(missing)]

  // Confianza simple
  let confidence = 0.3
  if (draft.amount) confidence += 0.25
  if (draft.currency) confidence += 0.2
  if (draft.account_id) confidence += 0.1
  if (draft.category_id || draft.debt_id || draft.savings_goal_id) confidence += 0.1
  if (!warnings.length) confidence += 0.05
  draft.confidence = Math.min(1, Number(confidence.toFixed(2)))

  return {
    transcript: original,
    normalized,
    draft,
    missing: uniqueMissing,
    warnings,
  }
}
