import { useState } from 'react'
import { X } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'

/** Pick which (active) techs can do one service. onSave(ids) writes immediately. */
export default function ServiceTechsModal({ service, techs, selected, onClose, onSave }) {
  const { t } = useLanguage()
  const [ids, setIds] = useState(new Set(selected))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function toggle(id) {
    setIds(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  async function save() {
    setSaving(true); setError('')
    try { await onSave([...ids]) }
    catch (err) { setError(err.message || t.ad_saveFailed); setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-1">
          <h3 className="font-semibold text-gray-900">{fill(t.as_whoCan, { x: service.name })}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <p className="text-xs text-gray-500 mb-4">{t.as_whoCanH}</p>
        <div className="flex justify-end gap-3 text-xs mb-2">
          <button className="text-pink-600 hover:underline" onClick={() => setIds(new Set(techs.map(x => x.id)))}>{t.ad_selectAll}</button>
          <button className="text-gray-500 hover:underline" onClick={() => setIds(new Set())}>{t.ad_clear}</button>
        </div>
        <div className="flex flex-col gap-1 max-h-72 overflow-y-auto mb-4">
          {techs.map(x => (
            <label key={x.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 cursor-pointer text-sm">
              <input type="checkbox" checked={ids.has(x.id)} onChange={() => toggle(x.id)} className="rounded" />
              {x.name}
            </label>
          ))}
        </div>
        {error && <p className="text-xs text-red-600 mb-2">{error}</p>}
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.ad_cancel}</button>
          <button onClick={save} disabled={saving} className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
            {saving ? t.ad_saving : t.ad_save}
          </button>
        </div>
      </div>
    </div>
  )
}
