import { useState } from 'react'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { useWalkinOn } from '../hooks/useWalkin.js'
import { WALKIN_VERSION, WALKIN_CHANGELOG, BUILD_SHA, BUILD_TIME } from '../walkinVersion.js'

/**
 * Small version tag in the header, under the signed-in email (next to Sign out). Tap it to open
 * the build time / commit and the "what has been updated so far" list. Only shown while the
 * big-button checkout is switched on (the version belongs to that feature).
 */
export default function WalkinVersion() {
  const { t, lang } = useLanguage()
  const [open, setOpen] = useState(false)
  const on = useWalkinOn()
  if (!on) return null
  return (
    <div className="relative hidden md:block leading-none">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="block text-[10px] text-gray-400 hover:text-gray-600 hover:underline">
        {fill(t.wk_verTitle, { v: WALKIN_VERSION })}
      </button>
      {open && (
        <>
          <button type="button" aria-label={t.wk_back} onClick={() => setOpen(false)} className="fixed inset-0 z-40 cursor-default" />
          <div className="absolute right-0 top-full z-50 mt-2 w-[26rem] max-w-[90vw] max-h-[70vh] overflow-y-auto rounded-xl border border-gray-200 bg-white p-4 text-left text-sm text-gray-600 shadow-xl">
            <p className="mb-1 font-semibold text-gray-800">{fill(t.wk_verTitle, { v: WALKIN_VERSION })}</p>
            <p className="mb-3 text-xs text-gray-400">
              {BUILD_TIME && fill(t.wk_verBuilt, { date: new Date(BUILD_TIME).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) })}
              {BUILD_SHA && <> · <span className="font-mono">{BUILD_SHA}</span></>}
            </p>
            <p className="mb-3 font-semibold text-gray-800">{t.wk_verWhatsNew}</p>
            {WALKIN_CHANGELOG.map(e => (
              <div key={e.version} className="mb-3 last:mb-0">
                <p className="font-semibold text-gray-800">{e.version}{e.version === WALKIN_VERSION && <span className="ml-2 rounded-full bg-pink-100 px-2 py-0.5 text-[11px] font-semibold text-pink-700">{t.wk_verCurrent}</span>}</p>
                <ul className="ml-4 list-disc">{e.notes.map((n, i) => <li key={i}>{lang === 'vi' ? n.vi : n.en}</li>)}</ul>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
