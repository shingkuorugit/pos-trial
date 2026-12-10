import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

/**
 * A sideways-scrolling row (chips, dates) with no scrollbar: a round ‹ / › button
 * shows at an edge only while there is more to see that way. Swiping still works.
 * `className` = the outer box (e.g. -mx-4 to reach the screen edge),
 * `innerClassName` = the scrolling flex row (gaps, padding).
 */
export default function ScrollRow({ children, className = '', innerClassName = '' }) {
  const ref = useRef(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const left = el.scrollLeft > 4
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
      setEdges(e => (e.left === left && e.right === right ? e : { left, right }))
    }
    const frame = requestAnimationFrame(update)
    el.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    const mo = new MutationObserver(update) // chips added / removed
    mo.observe(el, { childList: true, subtree: true })
    return () => { cancelAnimationFrame(frame); el.removeEventListener('scroll', update); ro.disconnect(); mo.disconnect() }
  }, [])

  const go = dir => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.7, behavior: 'smooth' })
  const arrow = 'absolute top-1/2 -translate-y-1/2 z-[1] w-9 h-9 rounded-full bg-white/95 border border-gray-200 shadow-md flex items-center justify-center text-gray-800 hover:bg-white'

  return (
    <div className={`relative ${className}`}>
      <div ref={ref} className={`flex overflow-x-auto no-scrollbar ${innerClassName}`}>{children}</div>
      {edges.left && (
        <button type="button" onClick={() => go(-1)} className={`${arrow} left-1`} aria-label="Scroll left"><ChevronLeft size={18} /></button>
      )}
      {edges.right && (
        <button type="button" onClick={() => go(1)} className={`${arrow} right-1`} aria-label="Scroll right"><ChevronRight size={18} /></button>
      )}
    </div>
  )
}
