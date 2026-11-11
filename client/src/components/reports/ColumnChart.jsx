import { useState } from 'react'
import { Table2, BarChart3 } from 'lucide-react'

const BAR = '#db2777' // single series → one hue (validated vs white surface)
const PLOT_H = 168

function niceMax(v) {
  if (v <= 4) return 4
  const pow = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow
  return 10 * pow
}

/**
 * Single-series column chart with hover tooltip and a table view.
 * data: [{ key, label, value, detail? }]
 */
export default function ColumnChart({ title, subtitle, data, unit = 'bookings' }) {
  const [hover, setHover] = useState(null)
  const [asTable, setAsTable] = useState(false)
  const max = Math.max(0, ...data.map(d => d.value))
  const top = niceMax(max)
  const ticks = [top, top / 2, 0]
  const peak = data.findIndex(d => d.value === max && max > 0)

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="font-semibold text-gray-900">{title}</h3>
          {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={() => setAsTable(v => !v)}
          className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 border border-gray-200 rounded-lg px-2 py-1"
        >
          {asTable ? <><BarChart3 size={13} /> Chart</> : <><Table2 size={13} /> Table</>}
        </button>
      </div>

      {asTable ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-gray-500 border-b border-gray-100">
              <th className="text-left font-medium py-1.5"> </th>
              <th className="text-right font-medium py-1.5 capitalize">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {data.map(d => (
              <tr key={d.key} className="border-b border-gray-50 last:border-0">
                <td className="py-1.5 text-gray-700">{d.detail ?? d.label}</td>
                <td className="py-1.5 text-right font-medium text-gray-900 tabular-nums">{d.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : max === 0 ? (
        <p className="text-sm text-gray-400 text-center py-12">No bookings in this period</p>
      ) : (
        <div className="flex gap-2">
          {/* Y axis */}
          <div className="relative w-6 shrink-0 text-[11px] text-gray-400 tabular-nums" style={{ height: PLOT_H }}>
            {ticks.map(t => (
              <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: PLOT_H - (t / top) * PLOT_H }}>
                {Number.isInteger(t) ? t : t.toFixed(1)}
              </span>
            ))}
          </div>

          <div className="flex-1 min-w-0">
            {/* Plot */}
            <div className="relative" style={{ height: PLOT_H }}>
              {ticks.map(t => (
                <div key={t} className="absolute inset-x-0 border-t border-gray-100" style={{ top: PLOT_H - (t / top) * PLOT_H }} />
              ))}
              <div className="absolute inset-0 flex items-end">
                {data.map((d, i) => {
                  const h = (d.value / top) * PLOT_H
                  const active = hover === i
                  return (
                    <button
                      key={d.key}
                      type="button"
                      className="relative flex-1 h-full flex items-end justify-center focus:outline-none group"
                      onMouseEnter={() => setHover(i)}
                      onMouseLeave={() => setHover(null)}
                      onFocus={() => setHover(i)}
                      onBlur={() => setHover(null)}
                      aria-label={`${d.detail ?? d.label}: ${d.value} ${unit}`}
                    >
                      {active && <span className="absolute inset-x-0.5 inset-y-0 bg-gray-50 rounded" />}
                      {i === peak && !active && (
                        <span className="absolute text-[11px] font-semibold text-gray-700 tabular-nums" style={{ bottom: h + 4 }}>{d.value}</span>
                      )}
                      {d.value > 0 && (
                        <span
                          className="relative rounded-t"
                          style={{ height: Math.max(h, 2), width: 'min(24px, calc(100% - 4px))', background: BAR, opacity: hover == null || active ? 1 : 0.55 }}
                        />
                      )}
                      {active && (
                        <span
                          className="absolute z-10 left-1/2 -translate-x-1/2 whitespace-nowrap bg-gray-900 text-white text-xs rounded-lg px-2.5 py-1.5 shadow-lg pointer-events-none"
                          style={{ bottom: h + 8 }}
                        >
                          <span className="block text-gray-300">{d.detail ?? d.label}</span>
                          <span className="font-semibold tabular-nums">{d.value} {unit}</span>
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
            {/* X labels */}
            <div className="flex mt-1.5">
              {data.map(d => (
                <span key={d.key} className="flex-1 text-center text-[11px] text-gray-500 truncate">{d.label}</span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
