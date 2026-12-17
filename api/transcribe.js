/**
 * Función serverless de Vercel: transcripción con Deepgram.
 *
 * Recibe el audio grabado en el navegador, lo reenvía a Deepgram y devuelve
 * solo el texto. La clave vive en la variable de entorno `DEEPGRAM_API_KEY`
 * y nunca llega al navegador.
 */

const DEEPGRAM_ENDPOINT = 'https://api.deepgram.com/v1/listen'
const MAX_BYTES = 5 * 1024 * 1024 // 5 MB, muy por encima de 60 s de opus
const MAX_KEYTERMS = 40
// Deepgram Nova-3 para español latinoamericano.
const MODEL = 'nova-3'
const LANGUAGE = 'es-419'

export const config = {
  maxDuration: 60,
}

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_BYTES) {
      const err = new Error('audio-too-large')
      err.code = 'TOO_LARGE'
      throw err
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function sameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return true // peticiones sin Origin (curl, apps) no se bloquean
  const host = req.headers['x-forwarded-host'] || req.headers.host
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

function parseKeyterms(header) {
  if (!header) return []
  try {
    const parsed = JSON.parse(String(header))
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((t) => String(t || '').replace(/\s+/g, ' ').trim())
      .filter((t) => t && t.length <= 40)
      .slice(0, MAX_KEYTERMS)
  } catch {
    return []
  }
}

function buildUrl(keyterms) {
  const params = new URLSearchParams({
    model: MODEL,
    language: LANGUAGE,
    smart_format: 'true',
    punctuate: 'true',
  })
  for (const term of keyterms) params.append('keyterm', term)
  return `${DEEPGRAM_ENDPOINT}?${params.toString()}`
}

async function transcribe(key, audio, contentType, keyterms) {
  const res = await fetch(buildUrl(keyterms), {
    method: 'POST',
    headers: {
      Authorization: `Token ${key}`,
      'Content-Type': contentType,
    },
    body: audio,
  })
  return res
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return send(res, 405, { error: 'Método no permitido.' })
  }
  if (!sameOrigin(req)) {
    return send(res, 403, { error: 'Origen no permitido.' })
  }

  const key = process.env.DEEPGRAM_API_KEY
  if (!key) {
    return send(res, 500, {
      error:
        'El servidor no tiene configurada DEEPGRAM_API_KEY. Añádela en Vercel y vuelve a desplegar.',
    })
  }

  let audio
  try {
    audio = await readBody(req)
  } catch (err) {
    if (err.code === 'TOO_LARGE') {
      return send(res, 413, { error: 'El audio es demasiado largo. Intenta con una frase más corta.' })
    }
    return send(res, 400, { error: 'No se pudo leer el audio enviado.' })
  }
  if (!audio.length) {
    return send(res, 400, { error: 'El audio llegó vacío.' })
  }

  const contentType = req.headers['content-type'] || 'audio/webm'
  const keyterms = parseKeyterms(req.headers['x-keyterms'])

  try {
    let response = await transcribe(key, audio, contentType, keyterms)

    // Algunos modelos/idiomas no soportan keyterms: reintentamos sin ellos.
    if (response.status === 400 && keyterms.length) {
      response = await transcribe(key, audio, contentType, [])
    }

    if (response.status === 401) {
      return send(res, 502, { error: 'La clave de Deepgram no es válida. Revísala en Vercel.' })
    }
    if (response.status === 402 || response.status === 403) {
      return send(res, 502, {
        error: 'Deepgram rechazó la petición (crédito agotado o cuenta sin permisos).',
      })
    }
    if (response.status === 429) {
      return send(res, 429, {
        error: 'Demasiadas peticiones seguidas a Deepgram. Espera unos segundos.',
      })
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      return send(res, 502, {
        error: 'Deepgram no pudo transcribir el audio.',
        detail: detail.slice(0, 300),
      })
    }

    const data = await response.json()
    const alt = data?.results?.channels?.[0]?.alternatives?.[0]
    const transcript = String(alt?.transcript || '').trim()

    if (!transcript) {
      return send(res, 200, {
        transcript: '',
        warning: 'No se reconoció ninguna palabra. Intenta hablar más cerca del micrófono.',
      })
    }

    return send(res, 200, {
      transcript,
      confidence: alt?.confidence ?? null,
      duration: data?.metadata?.duration ?? null,
      language: LANGUAGE,
    })
  } catch (err) {
    return send(res, 502, {
      error: 'No se pudo conectar con el servicio de transcripción.',
      detail: String(err?.message || err).slice(0, 200),
    })
  }
}
