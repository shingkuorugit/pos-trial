import { useEffect, useState } from 'react'
import { Tag } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500'

/** "Add an online promo" block of the promotion email: what it takes off, which categories, and the two rules. */
export default function PromoBuilder({ on, setOn, promo, setPromo }) {
  const { t } = useLanguage()
  const [cats, setCats] = useState([])
  useEffect(() => {
    db.getServices().then(list => setCats([...new Set((list ?? []).filter(s => s.is_active !== false).map(s => s.category).filter(Boolean))].sort((a, b) => a.localeCompare(b))))
  }, [])
  const set = patch => setPromo(p => ({ ...p, ...patch }))
  const toggleCat = c => set({ categories: promo.categories.includes(c) ? promo.categories.filter(x => x !== c) : [...promo.categories, c] })

  return (
    <div className="rounded-xl border border-gray-200 p-4">
      <label className="flex items-center gap-2 text-sm font-semibold text-gray-800">
        <input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} className="w-4 h-4 accent-pink-600" />
        <Tag size={14} /> {t.pr_title}
      </label>
      <p className="text-xs text-gray-500 mt-1">{t.pr_hint}</p>
      {on && (
        <div className="mt-4 space-y-4">
          <label className="block text-sm">
            <span className="block font-medium text-gray-700 mb-1">{t.pr_name}</span>
            <input value={promo.name} maxLength={80} onChange={e => set({ name: e.target.value })} placeholder={t.pr_namePh} className={`${INPUT} w-full`} />
          </label>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex rounded-lg border border-gray-300 overflow-hidden text-sm">
              {[['percent', t.pr_percent], ['amount', t.pr_amount]].map(([v, label]) => (
                <button key={v} type="button" onClick={() => set({ type: v })}
                  className={`px-3 py-2 ${promo.type === v ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>{label}</button>
              ))}
            </div>
            <label className="text-sm">
              <span className="block font-medium text-gray-700 mb-1">{t.pr_value}</span>
              <input type="number" min="0" step="0.01" value={promo.value} onChange={e => set({ value: e.target.value })} onFocus={e => e.target.select()} className={`w-28 ${INPUT}`} />
            </label>
            <label className="text-sm">
              <span className="block font-medium text-gray-700 mb-1">{t.pr_days}</span>
              <input type="number" min="1" max="365" value={promo.days} onChange={e => set({ days: e.target.value })} className={`w-24 ${INPUT}`} />
            </label>
          </div>
          <div>
            <p className="text-sm font-medium text-gray-700">{t.pr_cats}</p>
            <p className="text-xs text-gray-500 mb-2">{t.pr_catsAll}</p>
            <div className="flex flex-wrap gap-2">
              {cats.map(c => (
                <label key={c} className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm cursor-pointer ${promo.categories.includes(c) ? 'border-pink-500 bg-pink-50 text-pink-800' : 'border-gray-200 text-gray-600'}`}>
                  <input type="checkbox" checked={promo.categories.includes(c)} onChange={() => toggleCat(c)} className="w-4 h-4 accent-pink-600" /> {c}
                </label>
              ))}
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={promo.stack} onChange={e => set({ stack: e.target.checked })} className="w-4 h-4 mt-0.5 accent-pink-600" /> {t.pr_stack}
          </label>
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={promo.desk} onChange={e => set({ desk: e.target.checked })} className="w-4 h-4 mt-0.5 accent-pink-600" /> {t.pr_desk}
          </label>
          <p className="text-xs text-gray-500">{t.pr_btnNote}</p>
        </div>
      )}
    </div>
  )
}
