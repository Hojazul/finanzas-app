import { useCallback, useEffect, useRef, useState } from 'react'
import { now, recordSample } from '../lib/perf'

const MAX_MS = 60_000 // límite de grabación: 60 segundos

function pickMimeType() {
  if (typeof window === 'undefined' || !window.MediaRecorder) return ''
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ]
  return candidates.find((t) => window.MediaRecorder.isTypeSupported?.(t)) || ''
}

export function cloudSpeechSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    Boolean(navigator?.mediaDevices?.getUserMedia)
  )
}

/**
 * Grabación con MediaRecorder + transcripción en la nube.
 *
 * Flujo: `start()` → grabación (máx. 60 s) → `stop()` sube el audio a
 * `/api/transcribe` y deja el texto en `transcript`. La clave del servicio
 * vive solo en el servidor.
 */
export function useCloudRecorder() {
  const [supported] = useState(() => cloudSpeechSupported())
  const [status, setStatus] = useState('idle') // idle | recording | uploading | error
  const [seconds, setSeconds] = useState(0)
  const [transcript, setTranscript] = useState('')
  const [error, setError] = useState('')
  const [availableLevel, setAvailableLevel] = useState(false)

  const recorderRef = useRef(null)
  const streamRef = useRef(null)
  const chunksRef = useRef([])
  const timerRef = useRef(null)
  const sessionRef = useRef(0)
  const keytermsRef = useRef([])
  const audioCtxRef = useRef(null)
  const analyserRef = useRef(null)
  const rafRef = useRef(null)
  const hostRef = useRef(null)
  const recordStartedAtRef = useRef(0)
  const uploadStartedAtRef = useRef(0)

  const stopLevel = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    analyserRef.current = null
    if (audioCtxRef.current) {
      audioCtxRef.current.close?.().catch?.(() => {})
      audioCtxRef.current = null
    }
    if (hostRef.current) {
      hostRef.current.style.setProperty('--audio-level', '0')
    }
  }, [])

  /**
   * Nivel de audio 0..1 suavizado, para el visualizador del panel.
   *
   * Fase 4: el nivel se escribe en `--audio-level` sobre la `ref` del
   * visualizador en vez de en estado de React. Antes cada fotograma
   * re-renderizaba el panel entero (~60 renders/s mientras se grababa).
   */
  const startLevel = useCallback((stream) => {
    stopLevel()
    const Ctor = window.AudioContext || window.webkitAudioContext
    if (!Ctor) return
    try {
      const audio = new Ctor()
      const source = audio.createMediaStreamSource(stream)
      const analyser = audio.createAnalyser()
      analyser.fftSize = 512
      analyser.smoothingTimeConstant = 0.8
      source.connect(analyser)
      audioCtxRef.current = audio
      analyserRef.current = analyser
      setAvailableLevel(true)
      const buffer = new Uint8Array(analyser.fftSize)
      let smooth = 0
      const tick = () => {
        const node = analyserRef.current
        if (!node) return
        node.getByteTimeDomainData(buffer)
        let sum = 0
        for (let i = 0; i < buffer.length; i += 1) {
          const v = (buffer[i] - 128) / 128
          sum += v * v
        }
        // RMS → escala perceptual razonable para la UI.
        const rms = Math.sqrt(sum / buffer.length)
        const target = Math.min(1, rms * 3.2)
        smooth += (target - smooth) * 0.25
        if (hostRef.current) {
          hostRef.current.style.setProperty('--audio-level', smooth.toFixed(3))
        }
        rafRef.current = requestAnimationFrame(tick)
      }
      rafRef.current = requestAnimationFrame(tick)
    } catch {
      stopLevel()
    }
  }, [stopLevel])

  const cleanup = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    stopLevel()
    setAvailableLevel(false)
    streamRef.current?.getTracks?.().forEach((t) => t.stop())
    streamRef.current = null
    recorderRef.current = null
  }, [stopLevel])

  useEffect(() => {
    return () => {
      sessionRef.current += 1
      try {
        recorderRef.current?.state === 'recording' && recorderRef.current.stop()
      } catch {
        // ignore
      }
      cleanup()
    }
  }, [cleanup])

  const reset = useCallback(() => {
    sessionRef.current += 1
    cleanup()
    chunksRef.current = []
    setStatus('idle')
    setSeconds(0)
    setTranscript('')
    setError('')
  }, [cleanup])

  const upload = useCallback(async (blob, keyterms = []) => {
    setStatus('uploading')
    uploadStartedAtRef.current = now()
    try {
      const headers = { 'Content-Type': blob.type || 'audio/webm' }
      // Vocabulario del usuario para que Deepgram priorice esos términos.
      if (keyterms.length) headers['X-Keyterms'] = JSON.stringify(keyterms)
      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers,
        body: blob,
      })

      let data = null
      try {
        data = await res.json()
      } catch {
        // respuesta no JSON
      }

      if (!res.ok) {
        setStatus('error')
        setError(
          data?.error ||
            'No se pudo transcribir el audio. Revisa tu conexión e intenta de nuevo.'
        )
        return false
      }

      const text = String(data?.transcript || '').trim()
      if (!text) {
        setStatus('idle')
        setError(
          data?.warning ||
            'No se reconoció nada. Habla más cerca del micrófono e intenta otra vez.'
        )
        return false
      }

      setTranscript(text)
      setError('')
      setStatus('idle')
      if (uploadStartedAtRef.current) {
        recordSample('voice.transcribe', now() - uploadStartedAtRef.current)
        uploadStartedAtRef.current = 0
      }
      return true
    } catch {
      setStatus('error')
      setError(
        'Sin conexión con el servicio de voz. Prueba el micrófono del navegador o escribe el comando.'
      )
      return false
    }
  }, [])

  const stop = useCallback(() => {
    const rec = recorderRef.current
    stopLevel()
    if (!rec || rec.state === 'inactive') return
    recordSample('voice.record', now() - (recordStartedAtRef.current || now()))
    try {
      rec.stop()
    } catch {
      // ignore
    }
  }, [stopLevel])

  const start = useCallback(async (options = {}) => {
    if (recorderRef.current) return false
    keytermsRef.current = Array.isArray(options.keyterms) ? options.keyterms : []
    if (!supported) {
      setStatus('error')
      setError('Este navegador no puede grabar audio.')
      return false
    }

    setError('')
    setTranscript('')
    setSeconds(0)
    chunksRef.current = []

    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      setStatus('error')
      const name = err?.name
      setError(
        name === 'NotAllowedError'
          ? 'No hay permiso para usar el micrófono. Actívalo en el navegador.'
          : name === 'NotFoundError'
          ? 'No se encontró un micrófono disponible.'
          : 'No se pudo acceder al micrófono.'
      )
      return false
    }

    streamRef.current = stream
    const mimeType = pickMimeType()
    let rec
    try {
      rec = mimeType
        ? new window.MediaRecorder(stream, { mimeType })
        : new window.MediaRecorder(stream)
    } catch {
      cleanup()
      setStatus('error')
      setError('No se pudo iniciar la grabación en este navegador.')
      return false
    }

    const session = (sessionRef.current += 1)
    recordStartedAtRef.current = now()

    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data)
    }
    rec.onstop = () => {
      if (sessionRef.current !== session) return
      const type = rec.mimeType || mimeType || 'audio/webm'
      const blob = new Blob(chunksRef.current, { type })
      chunksRef.current = []
      cleanup()
      if (blob.size === 0) {
        setStatus('idle')
        setError('No se grabó audio. Intenta de nuevo.')
        return
      }
      upload(blob, keytermsRef.current)
    }
    rec.onerror = () => {
      if (sessionRef.current !== session) return
      cleanup()
      setStatus('error')
      setError('La grabación falló. Intenta de nuevo.')
    }

    recorderRef.current = rec
    rec.start()
    setStatus('recording')
    startLevel(stream)

    let elapsed = 0
    timerRef.current = setInterval(() => {
      elapsed += 1
      setSeconds(elapsed)
      if (elapsed >= MAX_MS / 1000) stop()
    }, 1000)

    return true
  }, [cleanup, supported, upload, stop])

  return {
    supported,
    status,
    recording: status === 'recording',
    uploading: status === 'uploading',
    busy: status === 'recording' || status === 'uploading',
    seconds,
    maxSeconds: MAX_MS / 1000,
    hostRef,
    levelAvailable: availableLevel,
    transcript,
    error,
    start,
    stop,
    reset,
  }
}
