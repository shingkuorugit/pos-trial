import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Globe, Heart, Clock, Ban, AlertCircle, AlertTriangle, Utensils } from 'lucide-react'
import { formatMinutes, salonNowMinutes } from '../../utils/schedule.mjs'
import { STATUS_STYLE, BLOCK_STYLE, CLEANUP_HATCH, layoutLanes, formatRange, needsPrice } from '../../utils/calendar.js'

import { textSizes, hourPx as hourPxFor, linesFor } from '../../utils/calendarView.mjs'

const SNAP = 15
const LONG_PRESS_MS = 350

/**
 * columns: [{ key, date, techId, title, subtitle, color, shifts:[{start,end}] (minutes), muted }]
 * events:  [{ key, colKey, start, end, kind: 'appt'|'block', appt?, item?, block?, draggable, label, sublabel }]
 */
export default function CalendarGrid({
  columns, events, startMin, endMin, today, scrollToMin, priceTbdLabel = 'Price TBD', newLabel = 'NEW', newTitle = 'New client: first visit', anyLabel = 'ANY', anyTitle = 'Any professional: can be moved to another tech',
  onSlotClick, onEventClick, onEventDrop, onHeaderClick, isSolo, textSize = 'sm', rowSize = 'normal',
}) {
  const HOUR_PX = hourPxFor(rowSize)
  const PX_PER_MIN = HOUR_PX / 60
  const sz = textSizes(textSize)
  const scrollRef = useRef(null)
  const colRefs = useRef([])
  const dragRef = useRef(null)
  const ghostRef = useRef(null)
  const [ghost, setGhost] = useState(null)
  const [hoverAppt, setHoverAppt] = useState(null)
  const [nowMin, setNowMin] = useState(() => salonNowMinutes())

  const height = (endMin - startMin) * PX_PER_MIN

  // Tick the "now" line every minute
  useEffect(() => {
    const id = setInterval(() => setNowMin(salonNowMinutes()), 60000)
    return () => clearInterval(id)
  }, [])

  // Scroll to the requested time when the day/view changes
  useLayoutEffect(() => {
    if (!scrollRef.current || scrollToMin == null) return
    scrollRef.current.scrollTop = Math.max(0, (scrollToMin - startMin) * PX_PER_MIN - 48)
  }, [scrollToMin, startMin, HOUR_PX]) // eslint-disable-line react-hooks/exhaustive-deps

  // While dragging with touch, stop the page from scrolling
  useEffect(() => {
    const block = e => { if (dragRef.current?.active) e.preventDefault() }
    document.addEventListener('touchmove', block, { passive: false })
    return () => document.removeEventListener('touchmove', block)
  }, [])

  function setGhostBoth(g) { ghostRef.current = g; setGhost(g) }

  function handleColumnClick(e, col) {
    if (e.target !== e.currentTarget && !e.target.dataset.slot) return
    const rect = e.currentTarget.getBoundingClientRect()
    const mins = startMin + Math.floor((e.clientY - rect.top) / PX_PER_MIN / SNAP) * SNAP
    onSlotClick?.(col, Math.min(Math.max(mins, startMin), endMin - SNAP), { x: e.clientX, y: e.clientY })
  }

  // The services that move together with a dragged one (same visit, same guest): the drag preview covers all of them.
  function visitSpan(ev) {
    // A split visit moves one service at a time: the preview is just that service
    if (ev.kind !== 'appt' || isSolo?.(ev)) return { lo: 0, hi: ev.end - ev.start }
    const same = events.filter(o => o.kind === 'appt' && o.appt.id === ev.appt.id && (o.item?.guest_index ?? 0) === (ev.item?.guest_index ?? 0))
    const from = Math.min(ev.start, ...same.map(o => o.start))
    const to = Math.max(ev.end, ...same.map(o => o.end))
    return { lo: from - ev.start, hi: to - ev.start }
  }

  function onEventPointerDown(e, ev) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.stopPropagation()
    const st = {
      ev, x0: e.clientX, y0: e.clientY, pointerType: e.pointerType,
      active: false, cancelled: false, timer: null,
    }
    dragRef.current = st

    if (ev.draggable && e.pointerType !== 'mouse') {
      st.timer = setTimeout(() => {
        if (dragRef.current === st && !st.cancelled) {
          st.active = true
          navigator.vibrate?.(15)
          setGhostBoth({ colKey: ev.colKey, start: ev.start, end: ev.end, ev, ...visitSpan(ev) })
        }
      }, LONG_PRESS_MS)
    }

    function move(me) {
      const dx = me.clientX - st.x0
      const dy = me.clientY - st.y0
      if (!st.active) {
        if (Math.hypot(dx, dy) < 6) return
        if (st.pointerType !== 'mouse' || !ev.draggable) { st.cancelled = true; clearTimeout(st.timer); return }
        st.active = true
      }
      const idx = colRefs.current.findIndex(el => {
        if (!el) return false
        const r = el.getBoundingClientRect()
        return me.clientX >= r.left && me.clientX < r.right
      })
      const dur = ev.end - ev.start
      const { lo, hi } = visitSpan(ev)
      const delta = Math.round(dy / PX_PER_MIN / SNAP) * SNAP
      const start = Math.min(Math.max(ev.start + delta, startMin - lo), endMin - hi)
      setGhostBoth({ colKey: idx >= 0 ? columns[idx].key : ev.colKey, start, end: start + dur, ev, lo, hi })
    }

    function up() {
      cleanup()
      const g = ghostRef.current
      setGhostBoth(null)
      if (st.active && g && (g.colKey !== ev.colKey || g.start !== ev.start)) {
        const col = columns.find(c => c.key === g.colKey)
        onEventDrop?.(ev, col, g.start)
      } else if (!st.cancelled) {
        onEventClick?.(ev)
      }
    }

    function cancel() {
      cleanup()
      setGhostBoth(null)
    }

    function cleanup() {
      clearTimeout(st.timer)
      dragRef.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  const hours = []
  for (let m = Math.ceil(startMin / 60) * 60; m < endMin; m += 60) hours.push(m)

  const gridLines = {
    backgroundImage:
      `linear-gradient(to bottom, #d1d5db 1px, transparent 1px),` +
      `linear-gradient(to bottom, #f3f4f6 1px, transparent 1px)`,
    backgroundSize: `100% ${HOUR_PX}px, 100% ${HOUR_PX / 4}px`,
    backgroundPositionY: `${((60 - (startMin % 60)) % 60) * PX_PER_MIN}px, ${((15 - (startMin % 15)) % 15) * PX_PER_MIN}px`,
  }

  return (
    <div
      ref={scrollRef}
      className="overflow-auto bg-white border border-gray-200 rounded-xl select-none"
      style={{ maxHeight: 'calc(100vh - 210px)', minHeight: 360, WebkitTouchCallout: 'none' }}
    >
      <div
        className="grid"
        style={{ gridTemplateColumns: `${sz.timeCol}px repeat(${columns.length}, minmax(${columns.length > 4 ? sz.colMinMany : sz.colMin}px, 1fr))` }}
      >
        {/* ── Header row ── */}
        <div className="sticky top-0 left-0 z-30 bg-white border-b border-gray-200" />
        {columns.map(col => (
          <button
            key={col.key}
            type="button"
            onClick={() => onHeaderClick?.(col)}
            className={`sticky top-0 z-20 bg-white border-b border-l border-gray-200 px-2 py-2 flex items-center gap-2 min-w-0 text-left ${onHeaderClick ? 'hover:bg-gray-50' : 'cursor-default'}`}
          >
            {col.color && (
              <span className="rounded-full shrink-0 flex items-center justify-center font-bold text-gray-800" style={{ background: col.color, width: sz.avatar, height: sz.avatar, fontSize: sz.sub }}>
                {col.initial}
              </span>
            )}
            <span className="min-w-0">
              <span style={{ fontSize: sz.head }} className={`block font-semibold truncate ${col.date === today && !col.color ? 'text-pink-700' : 'text-gray-900'}`}>{col.title}</span>
              {col.subtitle && <span style={{ fontSize: sz.sub }} className="block text-gray-500 truncate">{col.subtitle}</span>}
            </span>
          </button>
        ))}

        {/* ── Time gutter ── */}
        <div className="sticky left-0 z-10 bg-white" style={{ height }}>
          {hours.map(m => (
            <span key={m} className="absolute right-1.5 -translate-y-1/2 text-gray-500 whitespace-nowrap"
              style={{ top: (m - startMin) * PX_PER_MIN, fontSize: sz.gutter }}>
              {m === startMin ? '' : formatMinutes(m)}
            </span>
          ))}
        </div>

        {/* ── Columns ── */}
        {columns.map((col, ci) => {
          const colEvents = events.filter(ev => ev.colKey === col.key)
          const lanes = layoutLanes(colEvents.map(ev => ({ key: ev.key, start: ev.start, end: ev.end })))
          const showNow = col.date === today && nowMin >= startMin && nowMin <= endMin
          return (
            <div
              key={col.key}
              ref={el => { colRefs.current[ci] = el }}
              className="relative border-l border-gray-200 cursor-pointer"
              style={{ height, background: '#eef0f3' }}
              onClick={e => handleColumnClick(e, col)}
            >
              {/* Working hours shading */}
              {col.shifts.map((s, i) => (
                <div key={i} data-slot="1" className="absolute inset-x-0 bg-white"
                  style={{ top: (Math.max(s.start, startMin) - startMin) * PX_PER_MIN, height: (Math.min(s.end, endMin) - Math.max(s.start, startMin)) * PX_PER_MIN }} />
              ))}
              {col.muted && (
                <div data-slot="1" style={{ fontSize: sz.sub }} className="absolute inset-x-0 top-2 text-center font-medium text-gray-400 uppercase tracking-wide">{col.muted}</div>
              )}
              <div className="absolute inset-0 pointer-events-none" style={gridLines} />

              {showNow && (
                <div className="absolute inset-x-0 z-10 pointer-events-none" style={{ top: (nowMin - startMin) * PX_PER_MIN }}>
                  <div className="h-0.5 bg-red-500" />
                  {ci === 0 && <div className="absolute -left-1 -top-[3px] w-2 h-2 rounded-full bg-red-500" />}
                </div>
              )}

              {/* Cleanup strips (drawn under the appointments) */}
              {colEvents.filter(ev => ev.cleanupAfter > 0 && ev.end < endMin).map(ev => {
                const { lane, lanes: n } = lanes.get(ev.key) ?? { lane: 0, lanes: 1 }
                return (
                  <div key={`c:${ev.key}`} className="absolute rounded-b-md pointer-events-none"
                    title={`Cleanup ${ev.cleanupAfter} min`}
                    style={{
                      top: (ev.end - startMin) * PX_PER_MIN - 2,
                      height: Math.min(ev.cleanupAfter, endMin - ev.end) * PX_PER_MIN + 2,
                      left: `calc(${(lane * 100) / n}% + 2px)`, width: `calc(${100 / n}% - 4px)`,
                      backgroundImage: CLEANUP_HATCH, backgroundColor: 'rgba(241,245,249,0.9)',
                    }} />
                )
              })}

              {colEvents.map(ev => {
                const { lane, lanes: n } = lanes.get(ev.key) ?? { lane: 0, lanes: 1 }
                const dragging = ghost?.ev.key === ev.key
                return (
                  <EventBlock
                    key={ev.key}
                    ev={ev}
                    top={(ev.start - startMin) * PX_PER_MIN}
                    height={Math.max((ev.end - ev.start) * PX_PER_MIN - 2, sz.line + 5)}
                    sz={sz}
                    left={`calc(${(lane * 100) / n}% + 2px)`}
                    width={`calc(${100 / n}% - 4px)`}
                    faded={dragging}
                    linked={!!hoverAppt && ev.kind === 'appt' && ev.appt.id === hoverAppt}
                    onHover={on => ev.kind === 'appt' && setHoverAppt(on ? ev.appt.id : null)}
                    onPointerDown={e => onEventPointerDown(e, ev)}
                    priceTbdLabel={priceTbdLabel}
                    newLabel={newLabel}
                    newTitle={newTitle}
                    anyLabel={anyLabel}
                    anyTitle={anyTitle}
                  />
                )
              })}

              {ghost && ghost.colKey === col.key && (
                <div
                  className="absolute z-20 rounded-md border-2 border-dashed border-pink-500 bg-pink-100/70 pointer-events-none px-1.5 py-0.5 font-semibold text-pink-800"
                  style={{ top: (ghost.start + (ghost.lo ?? 0) - startMin) * PX_PER_MIN, height: Math.max(((ghost.hi ?? ghost.end - ghost.start) - (ghost.lo ?? 0)) * PX_PER_MIN - 2, sz.line + 5), left: 2, right: 2, fontSize: sz.event }}
                >
                  {formatMinutes(ghost.start + (ghost.lo ?? 0))} – {formatMinutes(ghost.start + (ghost.hi ?? ghost.end - ghost.start))}
                  {isSolo?.(ghost.ev) && ghost.ev.item?.service_name ? ` · ${ghost.ev.item.service_name}` : ''}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function EventBlock({ sz, ev, top, height, left, width, faded, linked, onHover, onPointerDown, priceTbdLabel, newLabel, newTitle, anyLabel, anyTitle }) {
  const isBlock = ev.kind === 'block'
  const status = isBlock ? null : ev.appt.status
  const strip = isBlock ? BLOCK_STYLE.border : (STATUS_STYLE[status] ?? STATUS_STYLE.booked).border
  const bg = isBlock ? BLOCK_STYLE.bg : (ev.color ?? STATUS_STYLE.booked.bg)
  const dim = status === 'completed' || status === 'no_show'
  const tbd = !isBlock && needsPrice(ev.appt, ev.item)
  const range = formatRange(ev.start, ev.end)
  // How many text lines fit (13px each + 4px padding): 30-min bookings get 2 lines
  const lines = linesFor(height, sz.line)
  const badge = { fontSize: sz.badge }
  const ico = Math.round(sz.event * 1.1)

  const icons = (
    <>
      {tbd && <AlertCircle size={ico} className="shrink-0 text-white fill-red-600" aria-label={priceTbdLabel} />}
      {!isBlock && ev.newClient && <span style={badge} className="shrink-0 font-bold leading-none px-1 py-0.5 rounded bg-white/90 text-pink-700" title={newTitle}>{newLabel}</span>}
      {!isBlock && ev.item?.flexible && ['booked', 'pending'].includes(status) && <span style={badge} className="shrink-0 font-bold leading-none px-1 py-0.5 rounded bg-white/90 text-indigo-700" title={anyTitle}>{anyLabel}</span>}
      {!isBlock && ev.hoursProblem && <AlertTriangle size={ico} className="shrink-0 text-white fill-red-600" aria-label="No staff on duty for this booking" />}
      {!isBlock && ev.techInactive && <AlertTriangle size={ico} className="shrink-0 text-white fill-amber-600" aria-label="Staff inactive — reassign this appointment" />}
      {!isBlock && ev.appt.source === 'online' && <Globe size={ico} className="shrink-0" />}
      {!isBlock && ev.item?.tech_requested && <Heart size={ico} className="shrink-0 fill-current" />}
      {!isBlock && status === 'pending' && <Clock size={ico} className="shrink-0" />}
      {isBlock && (ev.lunch ? <Utensils size={ico} className="shrink-0 text-amber-700" /> : <Ban size={ico} className="shrink-0" />)}
    </>
  )
  const time = <span className="opacity-80 whitespace-nowrap">{range}</span>
  const name = <span className="font-semibold truncate">{ev.label}</span>
  const service = ev.sublabel ? <span className="truncate opacity-90">{ev.sublabel}</span> : null

  return (
    <div
      onPointerDown={onPointerDown}
      onClick={e => e.stopPropagation()}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      className={`absolute z-10 rounded-md overflow-hidden px-1.5 py-0.5 shadow-sm transition ${
        ev.draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      } ${faded ? 'opacity-40' : dim ? 'opacity-60' : ''} ${linked ? 'ring-2 ring-gray-800/60 z-[11]' : ''} ${
        ev.hoursProblem ? 'outline-2 outline-red-600 -outline-offset-2' : status === 'pending' ? 'outline-2 outline-dashed outline-amber-500 -outline-offset-2' : ''
      } ${status === 'no_show' ? 'line-through' : ''}`}
      style={{
        top, height, left, width, fontSize: sz.event, lineHeight: `${sz.line}px`,
        background: isBlock
          ? `repeating-linear-gradient(45deg, ${bg}, ${bg} 6px, #f3f4f6 6px, #f3f4f6 12px)`
          : bg,
        borderLeft: `4px solid ${strip}`,
        color: '#1f2937',
        touchAction: 'manipulation',
      }}
      title={`${range} ${ev.label}${ev.sublabel ? ' · ' + ev.sublabel : ''}${tbd ? ` · ⚠ ${priceTbdLabel}` : ''}${ev.techInactive ? ' · ⚠ Staff inactive — reassign this appointment' : ''}${ev.hoursProblem ? ' · ⚠ No staff on duty for this booking — move it' : ''}${ev.newClient ? ' · ' + newTitle : ''}`}
    >
      {lines === 3 && (
        <>
          <div className="flex items-center gap-1">{icons}{time}</div>
          <div className="flex">{name}</div>
          {service && <div className="flex">{service}</div>}
        </>
      )}
      {lines === 2 && (
        <>
          <div className="flex items-center gap-1 min-w-0">{icons}{time}{name}</div>
          {service && <div className="flex">{service}</div>}
        </>
      )}
      {lines === 1 && (
        <div className="flex items-center gap-1 min-w-0">{icons}{time}{name}{service && <span className="opacity-60">·</span>}{service}</div>
      )}
    </div>
  )
}
