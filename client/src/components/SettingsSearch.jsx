import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext'
import { searchSettings } from '../utils/settingsIndex.mjs'

/** Owner: type anything ("tax", "hst", "pins", "reset credits") and jump to the page + tab where that setting lives. */
export default function SettingsSearch({ walkinOn, onPicked }) {
  const { t, lang } = useLanguage()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const results = useMemo(() => searchSettings(q, { lang, walkinOn }).slice(0, 8), [q, lang, walkinOn])

  function go(r) {
    setQ('')
    navigate(r.link)
    onPicked?.()
  }

  return (
    <div className="relative px-1 pb-1">
      <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" style={{ marginTop: '-2px' }} />
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t.nav_setSearch} aria-label={t.nav_setSearch} autoComplete="off"
        onKeyDown={e => { if (e.key === 'Enter' && results[0]) go(results[0]); if (e.key === 'Escape') setQ('') }}
        className="w-full rounded-lg border border-gray-200 bg-gray-50 pl-8 pr-7 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 focus:bg-white" />
      {q && <button type="button" onClick={() => setQ('')} aria-label="Clear" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600" style={{ marginTop: '-2px' }}><X size={14} /></button>}
      {q.trim() && (
        <div className="absolute left-1 top-full mt-1 z-50 w-72 max-w-[85vw] rounded-xl border border-gray-200 bg-white shadow-lg py-1 max-h-80 overflow-y-auto">
          {results.length === 0
            ? <p className="px-3 py-2 text-sm text-gray-500">{t.nav_setSearchNone}</p>
            : results.map(r => (
              <button key={r.id} type="button" onClick={() => go(r)} className="w-full text-left px-3 py-2 hover:bg-pink-50">
                <span className="block text-sm font-medium text-gray-900">{r.label}</span>
                <span className="block text-xs text-gray-500">{r.page}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
