import { useEffect, useState } from 'react'
import { X, Loader2 } from 'lucide-react'
import { db } from '../lib/db.js'
import { STARTER_MENU } from '../utils/starterMenu.mjs'
import { buildTemplateSheets, SERVICE_HEADERS, parseServiceSheets, buildPlan, applyPlan } from '../utils/serviceImport.mjs'

// "Start from a menu": a generic list of services + descriptions the owner edits.
// Starts blank — nothing is created for a row until it has a price. Rows left
// without a price are skipped, and services already on file (same name) are
// never duplicated.
export default function StarterMenuModal({ existingNames = [], existing = { categories: [], services: [] }, onClose, onDone }) {
  const [rows, setRows] = useState(() => STARTER_MENU.map(r => ({ ...r, price: '' })))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [hasNameVi, setHasNameVi] = useState(false)
  useEffect(() => { db.hasNameVi().then(setHasNameVi) }, [])

  const taken = new Set(existingNames.map(n => n.trim().toLowerCase()))
  const isTaken = r => taken.has(r.name.trim().toLowerCase())
  const priced = rows.filter(r => r.price !== '' && r.name.trim() && !isTaken(r))
  const categories = [...new Set(rows.map(r => r.category))]

  function patch(i, p) { setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...p } : r))) }

  async function submit(e) {
    e.preventDefault()
    if (!priced.length) { setError('Enter a price for at least one service.'); return }
    setSaving(true); setError('')
    try {
      // Same path as the spreadsheet import: categories (Add Ons = add-on category), add-on offers,
      // lengths, Vietnamese names and pick-one groups all come along.
      const sheets = {
        services: [SERVICE_HEADERS, ...priced.map(r => [r.name.trim(), r.category, parseFloat(r.price) || 0, r.duration ?? 30,
          r.description.trim(), (r.name_vi ?? '').trim(), r.group ?? '', 'yes', 'yes', ''])],
        categories: buildTemplateSheets().categories,
      }
      const ctx = { categories: existing.categories, services: existing.services, savedOrder: existing.savedOrder ?? [], hasNameVi }
      const res = await applyPlan(buildPlan(parseServiceSheets(sheets), ctx), {
        ensureCategories: db.ensureCategories, getCategories: db.getServiceCategories, saveCategory: db.saveCategory,
        addService: db.addService, getServices: db.getServices, setMainCategoryAddons: db.setMainCategoryAddons,
        setCategoryExclusions: db.setCategoryExclusions, updateSettings: db.updateSettings,
      }, ctx)
      if (res.failed.length) throw new Error(`Could not save: ${res.failed.map(f => f.name).join(', ')}.`)
      await onDone(res.addedServices)
    } catch (err) {
      setError(err.message || 'Something went wrong. Services saved before the error are on your list; try again for the rest.')
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={onClose}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()}
        className="bg-white w-full sm:max-w-3xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-200">
          <div>
            <h2 className="font-bold text-gray-900">Start from a menu</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              Type a price for each service you offer. Rows with no price are skipped. You can edit any name or description first.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-gray-400 hover:text-gray-600"><X size={20} /></button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-6">
          {categories.map(cat => (
            <section key={cat}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{cat}</h3>
              <div className="space-y-3">
                {rows.map((r, i) => r.category !== cat ? null : (
                  <div key={i} className={`rounded-lg border p-3 ${isTaken(r) ? 'border-gray-100 bg-gray-50 opacity-60' : 'border-gray-200'}`}>
                    <div className="flex gap-2">
                      <input value={r.name} onChange={e => patch(i, { name: e.target.value })} disabled={saving}
                        className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-pink-500" />
                      <div className="relative w-28 shrink-0">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">$</span>
                        <input type="number" step="0.01" min="0" inputMode="decimal" placeholder="Price"
                          value={r.price} onChange={e => patch(i, { price: e.target.value })} disabled={saving || isTaken(r)}
                          className="w-full border border-gray-300 rounded-lg pl-6 pr-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
                      </div>
                    </div>
                    {hasNameVi && (
                      <input value={r.name_vi ?? ''} onChange={e => patch(i, { name_vi: e.target.value })} disabled={saving} placeholder="Tên tiếng Việt"
                        className="mt-2 w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-pink-500" />
                    )}
                    <textarea rows={2} maxLength={300} value={r.description} onChange={e => patch(i, { description: e.target.value })} disabled={saving}
                      className="mt-2 w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-600 focus:outline-none focus:ring-2 focus:ring-pink-500" />
                    {isTaken(r) && <p className="text-[11px] text-gray-500 mt-1">You already have a service with this name.</p>}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="px-5 py-4 border-t border-gray-200">
          {error && <p className="text-sm text-red-600 mb-2">{error}</p>}
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-500 flex-1">{priced.length} service{priced.length !== 1 ? 's' : ''} will be created</span>
            <button type="button" onClick={onClose} disabled={saving}
              className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">Cancel</button>
            <button type="submit" disabled={saving || !priced.length}
              className="flex items-center gap-2 bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
              {saving && <Loader2 size={15} className="animate-spin" />} Create services
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
