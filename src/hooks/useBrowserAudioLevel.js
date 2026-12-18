import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Nivel de audio 0..1 del micrófono para el visualizador (Fase 4).
 *
 * Solo se usa en el modo "voz del navegador": la Web Speech API no expone el
 * stream, así que se abre un segundo `getUserMedia` mientras se graba. Si el
 * navegador no permite el acceso, `available` queda en `false` y el panel
 * degrada a un visualizador sin onda (nunca se finge nivel).
 *
 * El nivel **no** vive en estado de React: escribir el valor en una variable
 * CSS por `ref` evita re-renderizar el panel 60 veces por segundo. Devuelve la
 * `ref` que el visualizador debe poner en un elemento padre.
 */
export function useBrowserAudioLevel(active) {
  const [available, setAvailable] = useState(false)
  const ctxRef = useRef(null)
  const streamRef = useRef(null)
  const rafRef = useRef(null)
  const hostRef = useRef(null)

  const cleanup = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    streamRef.current?.getTracks?.().forEach((t) => t.stop())
    streamRef.current = null
    if (ctxRef.current) {
      ctxRef.current.close?.().catch?.(() => {})
      ctxRef.current = null
    }
    if (hostRef.current) {
      hostRef.current.style.setProperty('--audio-level', '0')
    }
    setAvailable(false)
  }, [])

  useEffect(() => {
    if (!active) {
      cleanup()
      return undefined
    }

    let cancelled = false
    const Ctor =
      typeof window !== 'undefined'
        ? window.AudioContext || window.webkitAudioContext
        : null
    const media =
      typeof navigator !== 'undefined' ? navigator?.mediaDevices?.getUserMedia : null

    if (!Ctor || !media) {
      setAvailable(false)
      return undefined
    }

    media
      .call(navigator.mediaDevices, { audio: true })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks?.().forEach((t) => t.stop())
          return
        }
        try {
          const audio = new Ctor()
          const source = audio.createMediaStreamSource(stream)
          const analyser = audio.createAnalyser()
          analyser.fftSize = 512
          analyser.smoothingTimeConstant = 0.8
          source.connect(analyser)
          ctxRef.current = audio
          streamRef.current = stream
          setAvailable(true)

          const buffer = new Uint8Array(analyser.fftSize)
          let smooth = 0
          const tick = () => {
            analyser.getByteTimeDomainData(buffer)
            let sum = 0
            for (let i = 0; i < buffer.length; i += 1) {
              const v = (buffer[i] - 128) / 128
              sum += v * v
            }
            const rms = Math.sqrt(sum / buffer.length)
            const target = Math.min(1, rms * 3.2)
            smooth += (target - smooth) * 0.25
            // Escritura directa al estilo: cero renders por fotograma.
            if (hostRef.current) {
              hostRef.current.style.setProperty('--audio-level', smooth.toFixed(3))
            }
            rafRef.current = requestAnimationFrame(tick)
          }
          rafRef.current = requestAnimationFrame(tick)
        } catch {
          setAvailable(false)
        }
      })
      .catch(() => {
        if (!cancelled) setAvailable(false)
      })

    return () => {
      cancelled = true
      cleanup()
    }
  }, [active, cleanup])

  return { hostRef, available }
}
