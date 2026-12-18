import { useRef, useState } from 'react'

// Umbral de velocidad (px/ms): un flick corto abre la tarjeta aunque no llegue
// a la mitad del recorrido.
const VELOCITY_THRESHOLD = 0.11
// Resistencia al arrastrar más allá del ancho de las acciones.
const EDGE_FRICTION = 0.2

/**
 * Gesto de deslizar hacia la derecha sobre una tarjeta para revelar acciones.
 * Devuelve el estado y los handlers necesarios sin imponer estilos.
 */
export function useSwipeActions(actionWidth = 180) {
  const [openId, setOpenId] = useState(null)
  const [drag, setDrag] = useState(null)
  const startRef = useRef({
    id: null,
    x: 0,
    y: 0,
    base: 0,
    offset: 0,
    horizontal: false,
    moved: false,
    lastX: 0,
    lastT: 0,
    velocity: 0,
  })
  const suppressClickRef = useRef(false)

  const close = () => {
    setOpenId(null)
    setDrag(null)
  }

  const handleTouchStart = (e, id) => {
    const touch = e.touches?.[0]
    if (!touch) return
    const base = openId === id ? actionWidth : 0
    startRef.current = {
      id,
      x: touch.clientX,
      y: touch.clientY,
      base,
      offset: base,
      horizontal: false,
      moved: false,
      lastX: touch.clientX,
      lastT: e.timeStamp || Date.now(),
      velocity: 0,
    }
    suppressClickRef.current = false
    if (openId && openId !== id) setOpenId(null)
  }

  const handleTouchMove = (e, id) => {
    const start = startRef.current
    if (start.id !== id) return
    // Multi-touch: se ignora cualquier dedo extra una vez iniciado el gesto.
    if (e.touches && e.touches.length > 1) return
    const touch = e.touches?.[0]
    if (!touch) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (!start.horizontal) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      if (Math.abs(dx) > Math.abs(dy)) {
        start.horizontal = true
      } else {
        start.id = null
        return
      }
    }
    start.moved = true

    const now = e.timeStamp || Date.now()
    const dt = Math.max(1, now - start.lastT)
    if (now !== start.lastT) {
      start.velocity = (touch.clientX - start.lastX) / dt
      start.lastX = touch.clientX
      start.lastT = now
    }

    // Sin fricción dentro del rango; con resistencia al pasarse del ancho.
    const raw = start.base + dx
    let nextOffset
    if (raw > actionWidth) {
      nextOffset = actionWidth + (raw - actionWidth) * EDGE_FRICTION
    } else if (raw < 0) {
      nextOffset = raw * EDGE_FRICTION
    } else {
      nextOffset = raw
    }
    start.offset = nextOffset
    setDrag({ id, offset: nextOffset })
  }

  const handleTouchEnd = (e, id) => {
    const start = startRef.current
    if (start.id !== id) return
    if (start.moved) {
      // Abre si pasó de la mitad o si el gesto fue un flick hacia la derecha
      // (velocidad positiva); un arrastre apenas perceptible cierra.
      const flick = start.velocity > VELOCITY_THRESHOLD
      const passedHalf = start.offset > actionWidth / 2
      setOpenId(flick || passedHalf ? id : null)
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 350)
    }
    // Si quedó fuera de rango (rebote), el estado final lo devuelve al límite.
    setDrag(null)
    start.id = null
    start.velocity = 0
  }

  const getOffset = (id) => {
    if (drag?.id === id) return drag.offset
    return openId === id ? actionWidth : 0
  }

  const isDragging = (id) => drag?.id === id
  const isOpen = (id) => openId === id

  const getCardHandlers = (id) => ({
    onTouchStart: (e) => handleTouchStart(e, id),
    onTouchMove: (e) => handleTouchMove(e, id),
    onTouchEnd: (e) => handleTouchEnd(e, id),
    onTouchCancel: (e) => handleTouchEnd(e, id),
  })

  const handleCardClick = (e, id, onTap) => {
    if (suppressClickRef.current) return
    if (e.target.closest('button, input, select, textarea, a, label')) return
    if (openId === id) {
      setOpenId(null)
      return
    }
    onTap?.()
  }

  return {
    actionWidth,
    openId,
    close,
    getOffset,
    isDragging,
    isOpen,
    getCardHandlers,
    handleCardClick,
  }
}
