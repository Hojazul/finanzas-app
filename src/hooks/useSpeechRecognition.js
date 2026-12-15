import { useCallback, useEffect, useRef, useState } from 'react'

function getSpeechCtor() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

export function useSpeechRecognition({ lang = 'es-VE', onFinal } = {}) {
  const [supported] = useState(() => Boolean(getSpeechCtor()))
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [error, setError] = useState('')
  const recognitionRef = useRef(null)
  const onFinalRef = useRef(onFinal)
  const finalTextRef = useRef('')

  useEffect(() => {
    onFinalRef.current = onFinal
  }, [onFinal])

  const stop = useCallback(() => {
    try {
      recognitionRef.current?.stop()
    } catch {
      // ignore
    }
    setListening(false)
  }, [])

  const reset = useCallback(() => {
    stop()
    setTranscript('')
    setError('')
    finalTextRef.current = ''
  }, [stop])

  const start = useCallback(() => {
    setError('')
    const Ctor = getSpeechCtor()
    if (!Ctor) {
      setError('Este navegador no soporta reconocimiento de voz. Escribe el comando en el campo de texto.')
      return
    }
    if (listening) return
    try {
      const rec = new Ctor()
      rec.lang = lang
      rec.interimResults = true
      rec.continuous = false
      rec.maxAlternatives = 1
      finalTextRef.current = ''
      setTranscript('')

      rec.onstart = () => {
        setListening(true)
        setError('')
      }
      rec.onresult = (event) => {
        let interim = ''
        let finalText = finalTextRef.current
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i]
          if (result.isFinal) {
            finalText += result[0].transcript
          } else {
            interim += result[0].transcript
          }
        }
        finalTextRef.current = finalText
        setTranscript((finalText + interim).trim())
        if (finalText && event.results[event.results.length - 1]?.isFinal) {
          const cleaned = finalText.trim()
          if (cleaned && onFinalRef.current) onFinalRef.current(cleaned)
        }
      }
      rec.onerror = (event) => {
        const code = event?.error || 'unknown'
        const messages = {
          'not-allowed': 'No hay permiso para usar el micrófono. Actívalo en el navegador e intenta de nuevo.',
          'service-not-allowed': 'El servicio de voz no está permitido en este navegador.',
          'no-speech': 'No se escuchó nada. Intenta hablar de nuevo más cerca del micrófono.',
          network: 'Error de red al transcribir la voz. Revisa tu conexión o escribe el texto.',
          'audio-capture': 'No se encontró un micrófono disponible.',
          aborted: '',
        }
        setError(messages[code] ?? `Error de voz: ${code}`)
      }
      rec.onend = () => {
        setListening(false)
        recognitionRef.current = null
      }

      recognitionRef.current = rec
      rec.start()
    } catch (err) {
      setError(err?.message || 'No se pudo iniciar el micrófono')
    }
  }, [lang, listening])

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort()
      } catch {
        // ignore
      }
    }
  }, [])

  return { supported, listening, transcript, error, start, stop, reset }
}
