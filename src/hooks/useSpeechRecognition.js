import { useCallback, useEffect, useRef, useState } from 'react'

const ERROR_MESSAGES = {
  'not-allowed': 'No hay permiso para usar el micrófono. Actívalo en el navegador e intenta de nuevo.',
  'service-not-allowed': 'El servicio de voz no está permitido en este navegador.',
  'no-speech': 'No se escuchó nada. Intenta hablar de nuevo más cerca del micrófono.',
  network: 'Error de red al transcribir la voz. Revisa tu conexión o escribe el texto.',
  'audio-capture': 'No se encontró un micrófono disponible u ocupado.',
  'language-not-supported': 'El idioma de reconocimiento no está disponible en este navegador.',
  aborted: '',
}

function getSpeechCtor() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim()

/**
 * Sesión de reconocimiento de voz.
 *
 * Estados: `idle` → `starting` → `listening` → (`idle` | `error`).
 * Cada escucha tiene un id de sesión: los eventos tardíos de una sesión
 * cancelada/limpiada se ignoran. `stop()` pide el resultado final; `abort()`
 * solo se usa al limpiar o desmontar.
 */
export function useSpeechRecognition({ lang = 'es-VE' } = {}) {
  const [supported] = useState(() => Boolean(getSpeechCtor()))
  const [status, setStatus] = useState('idle')
  const [transcript, setTranscript] = useState('')
  const [interim, setInterim] = useState('')
  const [alternatives, setAlternatives] = useState([])
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState('')

  const recognitionRef = useRef(null)
  const sessionRef = useRef(0)
  const finalTextRef = useRef('')
  const interimRef = useRef('')
  const langRef = useRef(lang)

  useEffect(() => {
    langRef.current = lang
  }, [lang])

  useEffect(() => {
    return () => {
      sessionRef.current += 1
      try {
        recognitionRef.current?.abort()
      } catch {
        // ignore
      }
      recognitionRef.current = null
    }
  }, [])

  const stop = useCallback(() => {
    try {
      recognitionRef.current?.stop()
    } catch {
      // ignore
    }
  }, [])

  const reset = useCallback(() => {
    sessionRef.current += 1
    try {
      recognitionRef.current?.abort()
    } catch {
      // ignore
    }
    recognitionRef.current = null
    finalTextRef.current = ''
    interimRef.current = ''
    setStatus('idle')
    setTranscript('')
    setInterim('')
    setAlternatives([])
    setError('')
    setErrorCode('')
  }, [])

  const start = useCallback(({ append = false } = {}) => {
    // Protección de doble inicio: una sola instancia activa a la vez.
    if (recognitionRef.current) return false

    const Ctor = getSpeechCtor()
    if (!Ctor) {
      setStatus('error')
      setErrorCode('unsupported')
      setError(
        'Este navegador no soporta reconocimiento de voz. Escribe el comando en el campo de texto.'
      )
      return false
    }

    sessionRef.current += 1
    const session = sessionRef.current
    const base = append ? finalTextRef.current : ''
    finalTextRef.current = base ? `${normalize(base)} ` : ''
    interimRef.current = ''
    if (!append) setTranscript('')
    setInterim('')
    setAlternatives([])
    setError('')
    setErrorCode('')
    setStatus('starting')

    const isActive = () => sessionRef.current === session

    let rec
    try {
      rec = new Ctor()
    } catch (err) {
      setStatus('error')
      setErrorCode('init')
      setError(err?.message || 'No se pudo iniciar el micrófono')
      return false
    }

    rec.lang = langRef.current
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 3

    rec.onstart = () => {
      if (!isActive()) return
      setStatus('listening')
      setError('')
      setErrorCode('')
    }

    rec.onresult = (event) => {
      if (!isActive()) return
      let interimText = ''
      let lastAlternatives = []

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i]
        if (result.isFinal) {
          finalTextRef.current += result[0]?.transcript || ''
          lastAlternatives = Array.from({ length: result.length }, (_, idx) =>
            normalize(result[idx]?.transcript)
          ).filter(Boolean)
        } else {
          interimText += result[0]?.transcript || ''
        }
      }

      interimRef.current = interimText
      setTranscript(normalize(finalTextRef.current))
      setInterim(normalize(interimText))
      // La principal ya vive en `transcript`; aquí solo las alternativas.
      setAlternatives(
        lastAlternatives.length > 1 ? lastAlternatives.slice(1) : []
      )
    }

    rec.onerror = (event) => {
      if (!isActive()) return
      const code = event?.error || 'unknown'
      setErrorCode(code)
      setError(ERROR_MESSAGES[code] ?? `Error de voz: ${code}`)
      // El texto ya transcrito se conserva siempre.
      setStatus(code === 'aborted' ? 'idle' : 'error')
    }

    rec.onend = () => {
      if (!isActive()) return
      recognitionRef.current = null

      // Si terminó con texto parcial sin confirmar, lo conservamos editable.
      if (interimRef.current) {
        finalTextRef.current = normalize(
          `${finalTextRef.current} ${interimRef.current}`
        )
        setTranscript(finalTextRef.current)
      }
      interimRef.current = ''
      setInterim('')
      setStatus((prev) => (prev === 'error' ? 'error' : 'idle'))
    }

    recognitionRef.current = rec
    try {
      rec.start()
    } catch (err) {
      recognitionRef.current = null
      sessionRef.current += 1
      setStatus('error')
      setErrorCode('start')
      setError(err?.message || 'No se pudo iniciar el micrófono')
      return false
    }
    return true
  }, [])

  return {
    supported,
    status,
    starting: status === 'starting',
    listening: status === 'listening',
    transcript,
    interim,
    alternatives,
    error,
    errorCode,
    start,
    stop,
    reset,
    clear: reset,
  }
}
