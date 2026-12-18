import { useCallback, useEffect, useRef, useState } from 'react'
import {
  SPEECH_RECOGNITION_LANGS,
  SPEECH_RECOGNITION_LANG,
} from '../lib/ledger/constants.js'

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

// Mínimo entre pintados del texto provisional (Fase 4). El reconocimiento
// emite resultados parciales varias veces por segundo; pintarlos todos
// re-renderiza el panel sin que el ojo note diferencia.
const INTERIM_PAINT_MS = 100

/**
 * Sesión de reconocimiento de voz.
 *
 * Estados: `idle` → `starting` → `listening` → (`idle` | `error`).
 * Cada escucha tiene un id de sesión: los eventos tardíos de una sesión
 * cancelada/limpiada se ignoran. `stop()` pide el resultado final; `abort()`
 * solo se usa al limpiar o desmontar.
 *
 * Idioma: usa `SPEECH_RECOGNITION_LANG` (`es-419`) y, si el navegador responde
 * `language-not-supported`, reintenta una vez con el fallback (`es-ES`).
 */
export function useSpeechRecognition({ lang = SPEECH_RECOGNITION_LANG } = {}) {
  const [supported] = useState(() => Boolean(getSpeechCtor()))
  const [secureContext] = useState(() => {
    if (typeof window === 'undefined') return true
    // localhost y https cuentan como contexto seguro; file:// no.
    return window.isSecureContext !== false
  })
  const [status, setStatus] = useState('idle')
  const [transcript, setTranscript] = useState('')
  const [interim, setInterim] = useState('')
  const [alternatives, setAlternatives] = useState([])
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState('')
  const [activeLang, setActiveLang] = useState(lang)

  const recognitionRef = useRef(null)
  const sessionRef = useRef(0)
  const finalTextRef = useRef('')
  const interimRef = useRef('')
  const lastInterimPaintRef = useRef(0)
  const langRef = useRef(lang)
  const langIndexRef = useRef(0)
  const startRef = useRef(null)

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
    langIndexRef.current = 0
    setStatus('idle')
    setTranscript('')
    setInterim('')
    setAlternatives([])
    setError('')
    setErrorCode('')
  }, [])

  const start = useCallback(
    ({ append = false, baseText, lang: langOverride, onLangFallback } = {}) => {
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
      if (!secureContext) {
        setStatus('error')
        setErrorCode('insecure-context')
        setError(
          'El micrófono requiere una conexión segura (HTTPS o localhost). Abre la app por HTTPS o escribe el comando.'
        )
        return false
      }

      sessionRef.current += 1
      const session = sessionRef.current
      if (!onLangFallback) langIndexRef.current = 0
      const sessionLang =
        langOverride !== undefined ? langOverride : langRef.current

      // El texto previo puede venir del campo editable (el usuario pudo
      // editarlo o venir de una sesión anterior), no solo del hook.
      const base = append
        ? normalize(baseText !== undefined ? baseText : finalTextRef.current)
        : ''
      finalTextRef.current = base ? `${base} ` : ''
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

      rec.lang = sessionLang
      rec.interimResults = true
      // `continuous` es mejor esfuerzo: en móvil el navegador puede cortar
      // igual; el flujo no depende de que lo respete.
      rec.continuous = true
      rec.maxAlternatives = 3

      rec.onstart = () => {
        if (!isActive()) return
        setActiveLang(rec.lang)
        setStatus('listening')
        setError('')
        setErrorCode('')
      }

      rec.onresult = (event) => {
        if (!isActive()) return
        let interimText = ''
        let lastAlternatives = []
        let sawFinal = false

        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i]
          if (result.isFinal) {
            finalTextRef.current += result[0]?.transcript || ''
            lastAlternatives = Array.from({ length: result.length }, (_, idx) =>
              normalize(result[idx]?.transcript)
            ).filter(Boolean)
            sawFinal = true
          } else {
            interimText += result[0]?.transcript || ''
          }
        }

        interimRef.current = interimText
        // Fase 4: el texto provisional llega muchas veces por segundo y cada
        // actualización re-renderiza el panel. Se limita a ~8 cambios/s
        // (100 ms); el resultado final se pinta siempre al instante.
        const nowMs =
          typeof performance !== 'undefined' ? performance.now() : Date.now()
        const canPaintInterim =
          sawFinal || nowMs - lastInterimPaintRef.current >= INTERIM_PAINT_MS
        if (sawFinal) setTranscript(normalize(finalTextRef.current))
        if (canPaintInterim) {
          lastInterimPaintRef.current = nowMs
          setInterim(normalize(interimText))
        }
        // La principal ya vive en `transcript`; aquí solo las alternativas.
        // Se mantienen hasta el siguiente resultado final: el panel las
        // ofrece como sugerencias solo si la interpretación principal falla.
        if (sawFinal) {
          setAlternatives(
            lastAlternatives.length > 1 ? lastAlternatives.slice(1) : []
          )
        }
      }

      rec.onerror = (event) => {
        if (!isActive()) return
        const code = event?.error || 'unknown'

        // Fallback de idioma: `es-419` → `es-ES`. Solo se reintenta si aún
        // no hay texto, para no duplicar lo ya dictado.
        if (
          code === 'language-not-supported' &&
          langIndexRef.current + 1 < SPEECH_RECOGNITION_LANGS.length &&
          !finalTextRef.current.trim()
        ) {
          langIndexRef.current += 1
          const nextLang = SPEECH_RECOGNITION_LANGS[langIndexRef.current]
          recognitionRef.current = null
          try {
            rec.abort()
          } catch {
            // ignore
          }
          startRef.current?.({
            append: false,
            lang: nextLang,
            onLangFallback: true,
          })
          return
        }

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
    },
    [secureContext]
  )

  useEffect(() => {
    startRef.current = start
  }, [start])

  return {
    supported,
    secureContext,
    status,
    starting: status === 'starting',
    listening: status === 'listening',
    transcript,
    interim,
    alternatives,
    error,
    errorCode,
    lang: activeLang,
    start,
    stop,
    reset,
    clear: reset,
  }
}
