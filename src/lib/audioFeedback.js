/**
 * Sonidos de interfaz generados en runtime con Web Audio.
 *
 * Sin archivos ni dependencias: se sintetizan tonos cortos. El `AudioContext`
 * debe crearse/desbloquearse dentro del gesto del usuario (iOS/Safari), por eso
 * `primeAudio()` se llama en el handler del toque. Si el navegador bloquea o
 * falla, todo se ignora en silencio.
 */

let ctx = null

function getContext() {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || window.webkitAudioContext
  if (!Ctor) return null
  if (!ctx) {
    try {
      ctx = new Ctor()
    } catch {
      return null
    }
  }
  return ctx
}

/** Crea/desbloquea el contexto dentro de un gesto del usuario. */
export function primeAudio() {
  const audio = getContext()
  if (!audio) return
  if (audio.state === 'suspended') {
    audio.resume().catch(() => {})
  }
}

function tone({ from, to = from, duration = 0.08, delay = 0, peak = 0.08 }) {
  const audio = getContext()
  if (!audio || audio.state !== 'running') return
  try {
    const now = audio.currentTime + delay
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(from, now)
    if (to !== from) osc.frequency.linearRampToValueAtTime(to, now + duration)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(peak, now + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain)
    gain.connect(audio.destination)
    osc.start(now)
    osc.stop(now + duration + 0.02)
  } catch {
    // ignore
  }
}

/** Beep corto al empezar a grabar. */
export function playStart() {
  tone({ from: 880, duration: 0.09 })
}

/** Dos tonos ascendentes al aceptar. */
export function playAccept() {
  tone({ from: 660, duration: 0.07 })
  tone({ from: 990, duration: 0.07, delay: 0.075 })
}

/** Tono descendente suave al cancelar. */
export function playCancel() {
  tone({ from: 440, to: 300, duration: 0.1 })
}

/** Vibración opcional (solo Android/Chrome). */
export function vibrate(ms) {
  try {
    navigator?.vibrate?.(ms)
  } catch {
    // ignore
  }
}
