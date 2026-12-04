import { useEffect, useMemo, useState } from 'react'
import { X, Loader2 } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { fmt } from '../utils/calculations.js'
import { parseServiceSheets, buildPlan, applyPlan } from '../utils/serviceImport.mjs'
import { readServiceWorkbook } from '../utils/serviceTemplateFile.js'

const TYPES = ['main', 'addon', 'both']

/**
 * Preview + import for the service menu spreadsheet. Nothing is saved until the owner
 * presses Import; categories worked out from their names can be changed first.
 * existing = { categories, services } as already on the Services page.
 */
export default function ServiceImportModal({ file, existing, onClose, onDone }) {
  const { t } = useLanguage()
  const [parsed, setParsed] = useState(null)
  const [hasNameVi, setHasNameVi] = useState(false)
  const [overrides, setOverrides] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    Promise.all([readServiceWorkbook(file), db.hasNameVi()])
      .then(([sheets, nv]) => { if (alive) { setParsed(parseServiceSheets(sheets)); setHasNameVi(nv) } })
      .catch(() => { if (alive) setError(t.si_readError) })
    return () => { alive = false }
  }, [file]) // eslint-disable-line react-hooks/exhaustive-deps

  const ctx = useMemo(() => ({
    categories: existing.categories, services: existing.services,
    savedOrder: existing.savedOrder ?? [], hasNameVi,
  }), [existing, hasNameVi])
  const plan = useMemo(() => (parsed ? buildPlan(parsed, ctx, { typeOverrides: overrides }) : null), [parsed, ctx, overrides])

  async function run() {
    setBusy(true); setError('')
    try {
      const api = {
        ensureCategories: db.ensureCategories, getCategories: db.getServiceCategories, saveCategory: db.saveCategory,
        addService: db.addService, getServices: db.getServices, setMainCategoryAddons: db.setMainCategoryAddons,
        setCategoryExclusions: db.setCategoryExclusions, updateSettings: db.updateSettings,
      }
      const res = await applyPlan(plan, api, ctx)
      const notes = res.notes.map(c => t[`si_note_${c}`]).filter(Boolean)
      await onDone([
        fill(t.si_done, { n: res.addedServices, c: res.addedCategories }),
        res.failed.length ? fill(t.si_failed, { n: res.failed.length, names: res.failed.map(f => f.name).join(', ') }) : '',
        ...notes,
      ].filter(Boolean).join(' '), res.failed.length > 0)
    } catch (e) {
      setError(e.message || String(e)); setBusy(false)
    }
  }

  const typeLabel = ty => ({ main: t.si_main, addon: t.si_addon, both: t.si_both })[ty]
  const sourceLabel = c => (c.typeSource === 'guessed' ? t.si_guessed : c.typeSource === 'sheet' ? t.si_fromSheet : c.typeSource === 'chosen' ? t.si_chosen : '')
  const reason = s => (s.reason ? t[`si_r_${s.reason}`] : '')

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={busy ? undefined : onClose}>
      <div className="bg-white w-full sm:max-w-3xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-200">
          <div>
            <h2 className="font-bold text-gray-900">{t.si_title}</h2>
            {plan && (
              <p className="text-sm text-gray-600 mt-0.5">
                {fill(t.si_summary, { n: plan.counts.newServices, c: plan.counts.newCategories })}
                {plan.counts.existing > 0 && <> · {fill(t.si_existing, { n: plan.counts.existing })}</>}
                {plan.counts.skipped > 0 && <> · {fill(t.si_skipped, { n: plan.counts.skipped })}</>}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t.si_cancel} className="p-1 text-gray-400 hover:text-gray-600"><X size={20} /></button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {!plan && !error && <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> {t.si_reading}</p>}
          {error && <p className="text-sm text-red-600">{error}</p>}

          {plan && plan.warnings.length > 0 && (
            <ul className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1">
              {plan.warnings.map((w, i) => <li key={i}>{fill(t[`si_w_${w.code}`] ?? w.code, w.args)}</li>)}
            </ul>
          )}

          {plan && plan.categories.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{t.si_categories}</h3>
              <div className="space-y-2">
                {plan.categories.map(c => (
                  <div key={c.name} className={`rounded-lg border px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 ${c.isNew ? 'border-gray-200' : 'border-gray-100 bg-gray-50 text-gray-500'}`}>
                    <span className="font-medium text-gray-900 min-w-[8rem]">{c.name}</span>
                    {c.isNew ? (
                      <select value={c.type} onChange={e => setOverrides(o => ({ ...o, [c.name]: e.target.value }))} disabled={busy}
                        className="border border-gray-300 rounded-lg px-2 py-1 text-sm">
                        {TYPES.map(ty => <option key={ty} value={ty}>{typeLabel(ty)}</option>)}
                      </select>
                    ) : <span className="text-sm">{typeLabel(c.type)}</span>}
                    <span className={`text-[11px] ${c.typeSource === 'guessed' ? 'text-amber-700 font-medium' : 'text-gray-400'}`}>{c.isNew ? sourceLabel(c) : t.si_existingCat}</span>
                    {c.isNew && c.type !== 'addon' && (
                      <span className="text-xs text-gray-500 ml-auto">{t.si_offers}: {c.offers.length ? c.offers.join(', ') : t.si_offersNone}</span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {plan && plan.services.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{t.si_services}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-gray-500">
                    <th className="py-1 pr-3 font-medium">{t.si_colService}</th><th className="py-1 pr-3 font-medium">{t.si_colCategory}</th>
                    <th className="py-1 pr-3 font-medium">{t.si_colPrice}</th><th className="py-1 pr-3 font-medium">{t.si_colLength}</th><th className="py-1 font-medium">{t.si_colStatus}</th>
                  </tr></thead>
                  <tbody>
                    {plan.services.map((s, i) => (
                      <tr key={i} className={`border-t border-gray-100 ${s.status === 'new' ? '' : 'text-gray-400'}`}>
                        <td className="py-1.5 pr-3">{s.name || '—'}{s.nameVi && <span className="block text-[11px] text-gray-400">{s.nameVi}</span>}</td>
                        <td className="py-1.5 pr-3">{s.category || '—'}</td>
                        <td className="py-1.5 pr-3">{s.status === 'skip' && s.reason !== 'duplicateRow' ? '' : (s.price > 0 ? fmt(s.price) : t.si_askPrice)}</td>
                        <td className="py-1.5 pr-3">{s.duration ? `${s.duration} min` : ''}</td>
                        <td className="py-1.5 text-xs">{s.status === 'new' ? <span className="text-green-700 font-medium">{t.si_new}</span> : s.status === 'exists' ? t.si_exists : `${t.si_skip}${reason(s) ? ` — ${reason(s)}` : ''}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {plan && plan.counts.newServices === 0 && !error && <p className="text-sm text-gray-600">{t.si_nothing}</p>}
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-gray-200">
          <button type="button" onClick={onClose} disabled={busy} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2.5 text-sm font-medium hover:bg-gray-50">{t.si_cancel}</button>
          <button type="button" onClick={run} disabled={busy || !plan || plan.counts.newServices === 0}
            className="flex-1 bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700 disabled:opacity-50 flex items-center justify-center gap-2">
            {busy ? <><Loader2 size={15} className="animate-spin" /> {t.si_importing}</> : fill(t.si_import, { n: plan?.counts.newServices ?? 0 })}
          </button>
        </div>
      </div>
    </div>
  )
}
