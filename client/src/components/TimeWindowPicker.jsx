import { formatMinutes } from '../utils/schedule.mjs'
import { windowError } from '../utils/timeWindow.mjs'

const STEPS = []
for (let m = 5 * 60; m <= 23 * 60; m += 15) STEPS.push(m)


export default function TimeWindowPicker({ value, onChange, labels, small = false }) {
  const chip = on => `${small ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm'} rounded-full border ${on ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-200 text-gray-700'}`
  const sel = 'border border-gray-300 rounded-xl px-2.5 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => onChange({ ...value, any: true })} className={chip(value.any)}>{labels.any}</button>
        <button type="button" onClick={() => onChange({ ...value, any: false })} className={chip(!value.any)}>{labels.between}</button>
      </div>
      {!value.any && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
          <select aria-label={labels.from} value={value.start} onChange={e => onChange({ ...value, start: Number(e.target.value) })} className={sel}>
            {STEPS.map(m => <option key={m} value={m}>{formatMinutes(m)}</option>)}
          </select>
          <span>{labels.to}</span>
          <select aria-label={labels.to} value={value.end} onChange={e => onChange({ ...value, end: Number(e.target.value) })} className={sel}>
            {STEPS.map(m => <option key={m} value={m}>{formatMinutes(m)}</option>)}
          </select>
          {windowError(value) && <span className="text-red-600 text-xs w-full">{labels.bad}</span>}
        </div>
      )}
    </div>
  )
}
