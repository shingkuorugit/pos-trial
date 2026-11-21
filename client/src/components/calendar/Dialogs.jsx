import { useState } from 'react'
import { X, AlertTriangle, Info, Utensils } from 'lucide-react'
import { db } from '../../lib/db.js'
import { formatMinutes, formatDuration, formatDateLabel, salonToUtc, utcToSalon, addDays, shiftsForDate, toMinutes } from '../../utils/schedule.mjs'
import { LUNCH_REASON } from '../../utils/calendar.js'

const SMALL = 'border border-gray-300 rounded-lg px-2 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
const TIMES = Array.from({ length: ((23 * 60 + 45) - 5 * 60) / 15 + 1 }, (_, i) => 5 * 60 + i * 15)

/** infoOnly: a note to acknowledge rather than a yes/no decision — one button, no cancel option. */
export function ConfirmDialog({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel, infoOnly }) {
  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4" onClick={onCancel}>
      <div className="bg-white rounded-xl w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-3 mb-4">
          <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${infoOnly ? 'bg-gray-100' : 'bg-amber-100'}`}>
            {infoOnly ? <Info size={18} className="text-gray-500" /> : <AlertTriangle size={18} className="text-amber-600" />}
          </div>
          <div>
            <h3 className="font-semibold text-gray-900">{title}</h3>
            <p className="text-sm text-gray-600 mt-1">{message}</p>
          </div>
        </div>
        <div className="flex gap-2">
          {!infoOnly && (
            <button onClick={onCancel} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{cancelLabel}</button>
          )}
          <button onClick={onConfirm} autoFocus className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700">{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}

/**
 * Create or edit a blocked time (lunch break, training, …). Blocked time can't be
 * booked online. New blocks can repeat on future dates.
 * block: existing row, or null. defaults: { techId, date, startMin }
 * lunch: open as a lunch break (reason "Lunch", default length lunchMin).
 */
export function BlockTimeModal({ t, block, defaults, techs, isManager, myTechId, lunch = false, lunchMin = 30, onClose, onSaved }) {
  const init = block
    ? { techId: block.tech_id, date: utcToSalon(block.start_at).date, start: utcToSalon(block.start_at).minutes, end: utcToSalon(block.end_at).minutes || 1440 - 15, reason: block.reason ?? '' }
    : {
        techId: defaults.techId ?? myTechId ?? '', date: defaults.date, start: defaults.startMin,
        end: Math.min(defaults.startMin + (lunch ? lunchMin : 60), 23 * 60 + 45), reason: lunch ? LUNCH_REASON : '',
      }
  const [form, setForm] = useState(init)
  const [repeat, setRepeat] = useState('none') // none | daily | weekly
  const [until, setUntil] = useState(() => addDays(init.date, 27))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null) // { added, skipped }

  const techList = isManager ? techs : techs.filter(x => x.id === myTechId)
  const isLunch = form.reason.trim().toLowerCase() === LUNCH_REASON.toLowerCase()
  const length = form.end - form.start
  const setLength = m => setForm(f => ({ ...f, end: Math.min(Math.max(f.start + m, f.start + 5), 23 * 60 + 55) }))
  const weekday = formatDateLabel(form.date, { weekday: 'long' })

  /** Dates this block goes on: the chosen date, plus repeats where the tech works then and isn't already blocked. */
  async function plannedDates() {
    if (block || repeat === 'none') return { dates: [form.date], skipped: 0 }
    const last = until > addDays(form.date, 182) ? addDays(form.date, 182) : until
    const candidates = []
    for (let x = form.date; x <= last; x = addDays(x, repeat === 'weekly' ? 7 : 1)) candidates.push(x)
    const [shiftData, existing] = await Promise.all([
      db.getShiftData(form.date, last),
      db.getBlockedTimes(form.techId, salonToUtc(form.date, 0).toISOString(), salonToUtc(addDays(last, 1), 0).toISOString()),
    ])
    const dates = []
    for (const x of candidates) {
      const working = shiftsForDate(shiftData, form.techId, x).shifts
        .some(s => form.start >= toMinutes(s.start) && form.end <= toMinutes(s.end))
      const s = salonToUtc(x, form.start).getTime()
      const e = salonToUtc(x, form.end).getTime()
      const clash = existing.some(b => Date.parse(b.start_at) < e && s < Date.parse(b.end_at))
      if ((working && !clash) || (x === form.date && !clash)) dates.push(x)
    }
    return { dates, skipped: candidates.length - dates.length }
  }

  async function save(e) {
    e.preventDefault()
    if (form.end <= form.start) { setError(t.cal_errBlockTimes); return }
    if (!form.techId) return
    setSaving(true); setError('')
    try {
      if (block) {
        await db.saveBlockedTime({
          id: block.id, techId: form.techId, reason: form.reason.trim(),
          startAt: salonToUtc(form.date, form.start).toISOString(), endAt: salonToUtc(form.date, form.end).toISOString(),
        })
        onSaved()
        return
      }
      const { dates, skipped } = await plannedDates()
      if (dates.length) {
        await db.addBlockedTimes(dates.map(x => ({
          techId: form.techId, reason: form.reason.trim(),
          startAt: salonToUtc(x, form.start).toISOString(), endAt: salonToUtc(x, form.end).toISOString(),
        })))
      }
      if (repeat === 'none') { onSaved(); return }
      setDone({ added: dates.length, skipped })
      setSaving(false)
    } catch (err) {
      setError(err.message); setSaving(false)
    }
  }

  async function remove() {
    setSaving(true)
    try { await db.deleteBlockedTime(block.id); onSaved() } catch (err) { setError(err.message); setSaving(false) }
  }

  if (done) {
    return (
      <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onSaved}>
        <div className="bg-white rounded-xl w-full max-w-sm p-5 text-center" onClick={e => e.stopPropagation()}>
          <p className="font-semibold text-gray-900">{t.cal_blocksAdded.replace('{n}', done.added)}</p>
          {done.skipped > 0 && <p className="text-sm text-gray-500 mt-1">{t.cal_blocksSkipped.replace('{n}', done.skipped)}</p>}
          <button onClick={onSaved} className="mt-4 w-full bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700">OK</button>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <form onSubmit={save} className="bg-white rounded-xl w-full max-w-sm p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-gray-900 flex items-center gap-2">
            {isLunch && <Utensils size={16} className="text-amber-600" />}
            {block ? (isLunch ? t.cal_lunch : t.cal_editBlock) : (isLunch ? t.cal_addLunch : t.cal_blockTime)}
          </h3>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <label className="text-xs font-medium text-gray-600">{t.cal_tech}
          <select required value={form.techId} onChange={e => setForm(f => ({ ...f, techId: e.target.value }))} className={`${SMALL} w-full mt-1`}>
            <option value="" disabled>—</option>
            {techList.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">{t.cal_date}
          <input type="date" required value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} className={`${SMALL} w-full mt-1`} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-medium text-gray-600">{t.cal_start}
            <select value={form.start} onChange={e => { const v = +e.target.value; setForm(f => ({ ...f, start: v, end: Math.min(v + (f.end - f.start), 23 * 60 + 55) })) }} className={`${SMALL} w-full mt-1`}>
              {!TIMES.includes(form.start) && <option value={form.start}>{formatMinutes(form.start)}</option>}
              {TIMES.map(m => <option key={m} value={m}>{formatMinutes(m)}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-gray-600">{t.cal_end}
            <select value={form.end} onChange={e => setForm(f => ({ ...f, end: +e.target.value }))} className={`${SMALL} w-full mt-1`}>
              {!TIMES.includes(form.end) && <option value={form.end}>{formatMinutes(form.end)}</option>}
              {TIMES.map(m => <option key={m} value={m}>{formatMinutes(m)}</option>)}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-xs font-medium text-gray-600">{t.cal_length}</span>
          <button type="button" onClick={() => setLength(length - 15)} disabled={length <= 15}
            className="border border-gray-300 rounded-lg px-2 py-0.5 text-sm hover:bg-gray-50 disabled:opacity-40">−15</button>
          <span className="font-semibold text-gray-900 min-w-[4.5rem] text-center">{formatDuration(Math.max(length, 0))}</span>
          <button type="button" onClick={() => setLength(length + 15)}
            className="border border-gray-300 rounded-lg px-2 py-0.5 text-sm hover:bg-gray-50">+15</button>
        </div>
        <label className="text-xs font-medium text-gray-600">{t.cal_reason}
          <input value={form.reason} placeholder={t.cal_blockReasonPh} onChange={e => setForm(f => ({ ...f, reason: e.target.value }))} className={`${SMALL} w-full mt-1`} />
        </label>
        {!block && (
          <div className="rounded-lg bg-gray-50 p-3 flex flex-col gap-2">
            <label className="text-xs font-medium text-gray-600">{t.cal_repeat}
              <select value={repeat} onChange={e => setRepeat(e.target.value)} className={`${SMALL} w-full mt-1`}>
                <option value="none">{t.cal_repeatNone}</option>
                <option value="daily">{t.cal_repeatDaily}</option>
                <option value="weekly">{t.cal_repeatWeekly.replace('{day}', weekday)}</option>
              </select>
            </label>
            {repeat !== 'none' && (
              <>
                <label className="text-xs font-medium text-gray-600">{t.cal_until}
                  <input type="date" required value={until} min={form.date} max={addDays(form.date, 182)} onChange={e => setUntil(e.target.value)} className={`${SMALL} w-full mt-1`} />
                </label>
                <p className="text-[11px] text-gray-500">{t.cal_repeatHint}</p>
              </>
            )}
          </div>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2 mt-1">
          {block && (
            <button type="button" onClick={remove} disabled={saving} className="border border-red-300 text-red-700 rounded-lg px-3 py-2 text-sm hover:bg-red-50 disabled:opacity-50">{t.cal_delete}</button>
          )}
          <div className="flex-1" />
          <button type="button" onClick={onClose} className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">{t.cal_cancel}</button>
          <button type="submit" disabled={saving} className="bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
            {saving ? t.cal_saving : t.cal_save}
          </button>
        </div>
      </form>
    </div>
  )
}
