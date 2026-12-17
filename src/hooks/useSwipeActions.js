import { useRef, useState } from 'react'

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
    }
    suppressClickRef.current = false
    if (openId && openId !== id) setOpenId(null)
  }

  const handleTouchMove = (e, id) => {
    const start = startRef.current
    if (start.id !== id) return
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
    const nextOffset = Math.min(actionWidth, Math.max(0, start.base + dx))
    start.offset = nextOffset
    setDrag({ id, offset: nextOffset })
  }

  const handleTouchEnd = (e, id) => {
    const start = startRef.current
    if (start.id !== id) return
    if (start.moved) {
      setOpenId(start.offset > actionWidth / 2 ? id : null)
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 350)
    }
    setDrag(null)
    start.id = null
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
