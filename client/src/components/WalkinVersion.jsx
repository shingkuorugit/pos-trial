import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { useWalkinOn } from '../hooks/useWalkin.js'
import { WALKIN_VERSION, WALKIN_CHANGELOG, BUILD_SHA, BUILD_TIME } from '../walkinVersion.js'

/** Bottom of Admin → Settings: walk-in version, build time/commit, and a "what's been updated" list. */
export default function WalkinVersion() {
  const { t, lang } = useLanguage()
  const [open, setOpen] = useState(false)
  const on = useWalkinOn()
  if (!on) return null   // only shown while the big-button checkout is switched on
  return (
    <div className="mt-10 mb-24 text-center text-xs text-gray-400">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-lg px-3 py-2 hover:bg-gray-100 hover:text-gray-600">
        {fill(t.wk_verTitle, { v: WALKIN_VERSION })}
        {BUILD_TIME && <> · {fill(t.wk_verBuilt, { date: new Date(BUILD_TIME).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) })}</>}
        {BUILD_SHA && <> · <span className="font-mono">{BUILD_SHA}</span></>}
        <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div className="mx-auto mt-2 max-w-xl rounded-xl border border-gray-200 bg-white p-4 text-left text-sm text-gray-600">
          <p className="mb-3 font-semibold text-gray-800">{t.wk_verWhatsNew}</p>
          {WALKIN_CHANGELOG.map(e => (
            <div key={e.version} className="mb-3 last:mb-0">
              <p className="font-semibold text-gray-800">{e.version}{e.version === WALKIN_VERSION && <span className="ml-2 rounded-full bg-pink-100 px-2 py-0.5 text-[11px] font-semibold text-pink-700">{t.wk_verCurrent}</span>}</p>
              <ul className="ml-4 list-disc">{e.notes.map((n, i) => <li key={i}>{lang === 'vi' ? n.vi : n.en}</li>)}</ul>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
