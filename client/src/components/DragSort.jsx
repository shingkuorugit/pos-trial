import { useEffect, useState } from 'react'
import { GripVertical, ChevronUp, ChevronDown } from 'lucide-react'

/**
 * Drag-to-reorder for a simple list (HTML5 drag & drop, works with mouse and
 * on iPad), with up/down arrows as the accessible alternative. Only a row
 * grabbed by its grip handle is draggable, so text and inputs in the row keep
 * working normally.
 *
 *   const sort = useDragSort(list.length, (from, to) => save(moveItem(list, from, to)))
 *   <div {...sort.rowProps(i)} className={sort.rowClass(i)}>
 *     <DragHandle {...sort.handleProps(i)} />
 *     <OrderArrows onUp={sort.up(i)} onDown={sort.down(i)} />
 */
export function useDragSort(count, onMove) {
  const [dragFrom, setDragFrom] = useState(null)
  const [overIdx, setOverIdx] = useState(null)
  const [armed, setArmed] = useState(null)

  // Releasing the grip without dragging disarms it.
  useEffect(() => {
    if (armed == null || dragFrom != null) return
    const off = () => setArmed(null)
    window.addEventListener('mouseup', off)
    window.addEventListener('touchend', off)
    return () => { window.removeEventListener('mouseup', off); window.removeEventListener('touchend', off) }
  }, [armed, dragFrom])

  const end = () => { setDragFrom(null); setOverIdx(null); setArmed(null) }
  const move = (from, to) => { if (to >= 0 && to < count && from !== to) onMove(from, to) }

  return {
    rowProps: i => ({
      draggable: armed === i,
      onDragStart: e => { if (armed !== i) return; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); setDragFrom(i) },
      onDragEnd: end,
      onDragOver: e => { if (dragFrom != null) { e.preventDefault(); setOverIdx(i) } },
      onDrop: e => { if (dragFrom != null) { e.preventDefault(); move(dragFrom, i) } end() },
    }),
    /** Extra classes for a row: dimmed while dragged, outlined as the drop target. */
    rowClass: i => (dragFrom === i ? 'opacity-40' : dragFrom != null && overIdx === i ? 'ring-2 ring-pink-300 ring-inset' : ''),
    handleProps: i => ({ onMouseDown: () => setArmed(i), onTouchStart: () => setArmed(i) }),
    up: i => (i > 0 ? () => move(i, i - 1) : null),
    down: i => (i < count - 1 ? () => move(i, i + 1) : null),
  }
}

/** Move item at index `from` to index `to` (returns a new array). */
export function moveItem(list, from, to) {
  const next = [...list]
  const [x] = next.splice(from, 1)
  next.splice(to, 0, x)
  return next
}

export function DragHandle({ title = 'Drag to reorder', ...props }) {
  return (
    <span {...props} title={title} aria-hidden
      className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-600 p-0.5 touch-none shrink-0">
      <GripVertical size={16} />
    </span>
  )
}

export function OrderArrows({ onUp, onDown, upLabel = 'Move up', downLabel = 'Move down' }) {
  const cls = 'p-0.5 rounded text-gray-400 hover:text-pink-600 hover:bg-white disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-gray-400'
  return (
    <span className="flex flex-col shrink-0">
      <button type="button" disabled={!onUp} onClick={onUp ?? undefined} className={cls} aria-label={upLabel}><ChevronUp size={14} /></button>
      <button type="button" disabled={!onDown} onClick={onDown ?? undefined} className={cls} aria-label={downLabel}><ChevronDown size={14} /></button>
    </span>
  )
}
