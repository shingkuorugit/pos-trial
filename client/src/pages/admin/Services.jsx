import { useState, useEffect, useRef } from 'react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { fmt } from '../../utils/calculations.js'
import { Plus, Edit2, ToggleLeft, ToggleRight, Download, Upload, Trash2, Loader2 } from 'lucide-react'
import { quickPricesOf } from '../../utils/fairDay.js'
import { isAddonCategory } from '../../utils/serviceOrder.mjs'
import { fill } from '../../utils/adminTranslations.js'
import * as XLSX from 'xlsx'
import { SetupReviewBanner } from '../../components/SetupReview.jsx'

const EMPTY = { name: '', category: '', price: '', is_active: true, is_addon: false, exclusive_group: '' }

/** "5, 10, 15" → [5, 10, 15] (positive, unique, sorted) */
function parseQuick(text) {
  return [...new Set(String(text).split(/[\s,;$]+/).map(Number).filter(n => n > 0).map(n => Math.round(n * 100) / 100))].sort((a, b) => a - b)
}

export default function Services() {
  const { t } = useLanguage()
  const [services, setServices] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [showForm, setShowForm] = useState(false)
  const [importStatus, setImportStatus] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [quickText, setQuickText] = useState('')
  const [quickError, setQuickError] = useState('')
  const [addons, setAddons] = useState([])       // all main→add-on links
  const [addonSel, setAddonSel] = useState(new Set()) // selected add-on ids while editing a main
  const [drafts, setDrafts] = useState({})       // serviceId → pending edit, saved all at once
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const fileInputRef = useRef(null)

  useEffect(() => {
    Promise.all([db.getServices(), db.getServiceAddons()]).then(([data, links]) => {
      setServices(data)
      setAddons(links)
      setLoading(false)
    })
  }, [])

  async function refresh() {
    const [data, links] = await Promise.all([db.getServices(), db.getServiceAddons()])
    setServices(data)
    setAddons(links)
  }

  function startAdd() { setEditing(null); setForm(EMPTY); setShowForm(true) }
  function startEdit(svc) {
    const d = drafts[svc.id]
    setEditing(svc.id)
    setForm({
      name: d?.name ?? svc.name, category: d?.category ?? svc.category,
      price: String(d ? d.price : svc.price), is_active: d ? d.is_active : svc.is_active,
      is_addon: d ? d.is_addon : (svc.is_addon ?? false),
      exclusive_group: (d ? d.exclusive_group : svc.exclusive_group) ?? '',
    })
    setQuickText((d ? d.quick : quickPricesOf(svc)).join(', '))
    setAddonSel(new Set(d?.addonIds ?? addons.filter(a => a.main_service_id === svc.id).map(a => a.addon_service_id)))
    setQuickError('')
    setShowForm(false) // edit is inline, not the top form
  }
  function cancel() { setShowForm(false); setEditing(null); setForm(EMPTY) }

  // A full snapshot of a service's current (draft-or-saved) editable state.
  function snapshotFor(id) {
    if (drafts[id]) return drafts[id]
    const svc = services.find(s => s.id === id)
    return {
      name: svc.name, category: svc.category, price: Number(svc.price) || 0,
      is_active: svc.is_active, is_addon: !!svc.is_addon || isAddonCategory(svc.category),
      exclusive_group: svc.exclusive_group ?? null, quick: quickPricesOf(svc),
      addonIds: addons.filter(a => a.main_service_id === id).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map(a => a.addon_service_id),
    }
  }

  // Edit form → stash into drafts (saved later with "Save all changes").
  function applyEdit(e) {
    e.preventDefault()
    const isAddon = form.is_addon || isAddonCategory(form.category)
    const price = parseFloat(form.price) || 0
    setDrafts(d => ({
      ...d,
      [editing]: {
        name: form.name.trim(), category: form.category.trim(), price,
        is_active: form.is_active, is_addon: isAddon,
        exclusive_group: isAddon ? null : (form.exclusive_group.trim() || null),
        quick: price > 0 ? [] : parseQuick(quickText),
        addonIds: isAddon ? [] : addonServices.filter(a => addonSel.has(a.id)).map(a => a.id),
      },
    }))
    cancel()
  }

  // Adding a brand-new service writes immediately (not batched).
  async function handleAddNew(e) {
    e.preventDefault()
    const isAddon = form.is_addon || isAddonCategory(form.category)
    await db.addService({
      name: form.name.trim(), category: form.category.trim(), price: parseFloat(form.price) || 0,
      is_active: form.is_active, is_addon: isAddon,
      exclusive_group: isAddon ? null : (form.exclusive_group.trim() || null),
    })
    cancel()
    await refresh()
  }

  function toggleActive(svc) {
    const snap = snapshotFor(svc.id)
    setDrafts(d => ({ ...d, [svc.id]: { ...snap, is_active: !snap.is_active } }))
  }

  async function saveAll() {
    setSaving(true); setSaveError('')
    try {
      for (const [id, d] of Object.entries(drafts)) {
        await db.updateService(id, {
          name: d.name, category: d.category, price: d.price,
          is_active: d.is_active, is_addon: d.is_addon, exclusive_group: d.exclusive_group,
        })
        const svc = services.find(s => s.id === id)
        if ((d.quick ?? []).join(',') !== quickPricesOf(svc).join(',')) {
          const err = await db.setQuickPrices(id, d.quick ?? [])
          if (err) { setSaveError(t.qp_saveError); setSaving(false); await refresh(); return }
        }
        if (!d.is_addon) {
          const current = addons.filter(a => a.main_service_id === id)
            .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map(a => a.addon_service_id)
          if ((d.addonIds ?? []).join(',') !== current.join(',')) {
            try { await db.setServiceAddons(id, d.addonIds ?? []) } catch (err) { setSaveError(err.message) }
          }
        }
      }
      setDrafts({})
      await refresh()
    } finally {
      setSaving(false)
    }
  }

  function discardAll() { setDrafts({}); cancel() }

  async function handleDelete(id) {
    await db.deleteService(id)
    setConfirmDelete(null)
    setDrafts(d => { const n = { ...d }; delete n[id]; return n })
    await refresh()
  }

  function downloadTemplate() {
    const ws_data = [
      ['Service Import Template — fill in rows below and upload'],
      [],
      ['Name', 'Category', 'Price', 'Active (yes/no)'],
      ['Gel Manicure', 'Manicure', 45, 'yes'],
      ['Regular Manicure', 'Manicure', 25, 'yes'],
      ['Gel Pedicure', 'Pedicure', 55, 'yes'],
    ]
    const ws = XLSX.utils.aoa_to_sheet(ws_data)
    ws['!cols'] = [{ wch: 28 }, { wch: 18 }, { wch: 10 }, { wch: 16 }]
    ws['A1'].s = { font: { bold: true } }
    ;['A3','B3','C3','D3'].forEach(c => { if (ws[c]) ws[c].s = { font: { bold: true } } })
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Services')
    XLSX.writeFile(wb, 'service_import_template.xlsx')
  }

  async function handleImport(e) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setImportStatus({ state: 'loading', message: 'Importing…' })

    try {
      const buffer = await file.arrayBuffer()
      const wb = XLSX.read(buffer)
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1 })

      // Find the header row (contains "Name" and "Category")
      const headerIdx = rows.findIndex(r =>
        r.some(cell => String(cell).toLowerCase() === 'name') &&
        r.some(cell => String(cell).toLowerCase() === 'category')
      )
      if (headerIdx === -1) {
        setImportStatus({ state: 'error', message: 'Could not find header row. Make sure your file has Name, Category, Price columns.' })
        return
      }

      const headers = rows[headerIdx].map(h => String(h).toLowerCase().trim())
      const nameIdx     = headers.indexOf('name')
      const categoryIdx = headers.indexOf('category')
      const priceIdx    = headers.indexOf('price')
      const activeIdx   = headers.findIndex(h => h.includes('active'))

      const dataRows = rows.slice(headerIdx + 1).filter(r => r[nameIdx]?.toString().trim())

      let added = 0
      let skipped = 0

      for (const row of dataRows) {
        const name     = String(row[nameIdx] ?? '').trim()
        const category = String(row[categoryIdx] ?? '').trim()
        const price    = parseFloat(row[priceIdx])
        const activeRaw = activeIdx >= 0 ? String(row[activeIdx] ?? 'yes').toLowerCase() : 'yes'
        const is_active = activeRaw !== 'no' && activeRaw !== 'false' && activeRaw !== '0'

        if (!name || !category || isNaN(price) || price < 0) { skipped++; continue }

        await db.addService({ name, category, price, is_active })
        added++
      }

      await refresh()
      setImportStatus({
        state: 'success',
        message: `Imported ${added} service${added !== 1 ? 's' : ''}${skipped > 0 ? ` · ${skipped} row${skipped !== 1 ? 's' : ''} skipped (missing data)` : ''}.`,
      })
    } catch {
      setImportStatus({ state: 'error', message: 'Failed to read file. Make sure it is a valid .xlsx file.' })
    }
  }

  // A service is an add-on if flagged, or if it sits in the "Add ons" category.
  const effAddon = s => !!s.is_addon || isAddonCategory(s.category)
  const formIsAddon = form.is_addon || isAddonCategory(form.category)
  // Each service merged with its pending draft, so the list shows unsaved edits.
  const draftView = svc => {
    const d = drafts[svc.id]
    return d ? { ...svc, name: d.name, category: d.category, price: d.price, is_active: d.is_active, is_addon: d.is_addon, exclusive_group: d.exclusive_group, quick_prices: d.quick } : svc
  }
  const servicesView = services.map(draftView)
  const categories = [...new Set(servicesView.map(s => s.category))].sort()
  const addonServices = servicesView.filter(effAddon).sort((a, b) => a.name.localeCompare(b.name))
  const groups = [...new Set(servicesView.map(s => s.exclusive_group).filter(Boolean))].sort()
  const addonCountFor = id => (drafts[id]?.addonIds ? drafts[id].addonIds.length : addons.filter(a => a.main_service_id === id).length)
  const editCategoryIsAddon = isAddonCategory(form.category)
  const dirtyCount = Object.keys(drafts).length
  function toggleAddonSel(id) {
    setAddonSel(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirtyCount) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirtyCount])

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  return (
    <div>
      <SetupReviewBanner area="services" />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t.services_title}</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={downloadTemplate}
            className="flex items-center gap-1.5 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            <Download size={15} /> {t.services_template}
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            <Upload size={15} /> {t.services_import}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleImport}
            className="hidden"
          />
          <button
            onClick={startAdd}
            className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700"
          >
            <Plus size={16} /> {t.services_addService}
          </button>
        </div>
      </div>

      {importStatus && (
        <div className={`rounded-lg px-4 py-3 text-sm mb-5 flex items-center justify-between ${
          importStatus.state === 'success' ? 'bg-green-50 text-green-700 border border-green-200' :
          importStatus.state === 'error'   ? 'bg-red-50 text-red-700 border border-red-200' :
          'bg-blue-50 text-blue-700 border border-blue-200'
        }`}>
          <span>{importStatus.message}</span>
          <button onClick={() => setImportStatus(null)} className="ml-4 text-current opacity-50 hover:opacity-100">✕</button>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleAddNew} className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
          <h2 className="font-semibold text-gray-800 mb-4">{editing ? t.services_editService : t.services_newService}</h2>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.services_name} *</label>
              <input
                required
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Gel Manicure"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.services_category} *</label>
              <input
                required
                value={form.category}
                onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                list="categories"
                placeholder="e.g. Manicure"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
              <datalist id="categories">
                {categories.map(c => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.services_price} *</label>
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={form.price}
                onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={cancel} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.services_cancel}</button>
            <button type="submit" className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700">{t.services_save}</button>
          </div>
        </form>
      )}

      <div className="flex flex-col gap-4">
        {categories.length === 0 && (
          <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-gray-400 text-sm">
            {t.services_noServices}
          </div>
        )}
        {categories.map(cat => (
          <div key={cat} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="px-5 py-2 bg-gray-50 border-b border-gray-100">
              <h2 className="font-semibold text-gray-700 text-sm">{cat}</h2>
            </div>
            {servicesView.filter(s => s.category === cat).map(svc => (
              editing === svc.id ? (
                <form key={svc.id} onSubmit={applyEdit} className="px-5 py-3 border-b border-gray-100 last:border-0 bg-pink-50">
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <div className="col-span-2">
                      <input
                        required
                        value={form.name}
                        onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                        placeholder="Name"
                        className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                      />
                    </div>
                    <input
                      required
                      value={form.category}
                      onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                      list="categories"
                      placeholder="Category"
                      className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                    />
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.price}
                      onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
                      placeholder="Price ($)"
                      className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                    />
                    {!(parseFloat(form.price) > 0) && (
                      <div className="col-span-2">
                        <label className="block text-xs font-medium text-gray-600 mb-1">{t.qp_label}</label>
                        <input value={quickText} onChange={e => setQuickText(e.target.value)} placeholder="5, 10, 15, 20" inputMode="decimal"
                          className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
                        <p className="text-[11px] text-gray-400 mt-0.5">{t.qp_hint}</p>
                      </div>
                    )}
                  </div>
                  <div className="border-t border-gray-200 pt-3 mb-2 space-y-3">
                    <label className={`flex items-center gap-2 text-sm text-gray-700 ${editCategoryIsAddon ? 'cursor-default' : 'cursor-pointer'}`}>
                      <input type="checkbox" checked={formIsAddon} disabled={editCategoryIsAddon}
                        onChange={e => setForm(f => ({ ...f, is_addon: e.target.checked }))} className="rounded" />
                      <span className="font-medium">{t.sv_isAddon}</span>
                    </label>
                    <p className="text-[11px] text-gray-400 -mt-2 ml-6">
                      {editCategoryIsAddon ? fill(t.sv_isAddonAuto, { category: form.category.trim() }) : t.sv_isAddonHint}
                    </p>

                    {!formIsAddon && (
                      <>
                        <div>
                          <label className="block text-xs font-medium text-gray-600 mb-1">{t.sv_group}</label>
                          <input value={form.exclusive_group} onChange={e => setForm(f => ({ ...f, exclusive_group: e.target.value }))}
                            list="svc-groups" placeholder={t.sv_groupNone}
                            className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
                          <datalist id="svc-groups">{groups.map(g => <option key={g} value={g} />)}</datalist>
                          <p className="text-[11px] text-gray-400 mt-0.5">{t.sv_groupHint}</p>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gray-600 mb-1">{t.sv_addons}</label>
                          {addonServices.length === 0 ? (
                            <p className="text-[11px] text-gray-400">{t.sv_noAddons}</p>
                          ) : (
                            <>
                              <div className="flex flex-wrap gap-1.5">
                                {addonServices.map(a => {
                                  const on = addonSel.has(a.id)
                                  return (
                                    <button key={a.id} type="button" onClick={() => toggleAddonSel(a.id)} aria-pressed={on}
                                      className={`rounded-full px-3 py-1 text-xs border ${on ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-pink-300'}`}>
                                      {a.name}
                                    </button>
                                  )
                                })}
                              </div>
                              <p className="text-[11px] text-gray-400 mt-1">{t.sv_addonsHint}</p>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                  {quickError && <p className="text-xs text-red-600 mb-2">{quickError}</p>}
                  <div className="flex gap-2">
                    <button type="button" onClick={cancel} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-1.5 text-sm hover:bg-gray-50">{t.services_cancel}</button>
                    <button type="submit" className="flex-1 bg-pink-600 text-white rounded-lg py-1.5 text-sm font-medium hover:bg-pink-700">{t.sv_apply}</button>
                  </div>
                </form>
              ) : (
                <div
                  key={svc.id}
                  className={`flex items-center justify-between px-5 py-3 border-b border-gray-100 last:border-0 ${!svc.is_active ? 'opacity-50' : ''}`}
                >
                  <div>
                    <p className="font-medium text-gray-900 text-sm flex items-center gap-1.5 flex-wrap">
                      {drafts[svc.id] && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" title={t.sv_edited} />}
                      {svc.name}
                      {effAddon(svc)
                        ? <span className="text-[10px] font-semibold uppercase tracking-wide text-purple-700 bg-purple-100 px-1.5 py-0.5 rounded">{t.sv_addonBadge}</span>
                        : <>
                            {addonCountFor(svc.id) > 0 && (
                              <span className="text-[10px] font-medium text-pink-700 bg-pink-50 px-1.5 py-0.5 rounded">
                                {addonCountFor(svc.id)} {addonCountFor(svc.id) === 1 ? t.sv_addonCount : t.sv_addonCountPl}
                              </span>
                            )}
                            {svc.exclusive_group && (
                              <span className="text-[10px] font-medium text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">{svc.exclusive_group}</span>
                            )}
                          </>}
                    </p>
                    {!(svc.price > 0) && quickPricesOf(svc).length > 0 && (
                      <p className="text-[11px] text-gray-400">{t.qp_label}: {quickPricesOf(svc).map(p => fmt(p)).join(' · ')}</p>
                    )}
                    {!svc.is_active && <span className="text-xs text-red-500">{t.services_inactive}</span>}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-gray-700">{svc.price > 0 ? fmt(svc.price) : t.services_custom}</span>
                    <button onClick={() => startEdit(svc)} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-700">
                      <Edit2 size={14} />
                    </button>
                    <button
                      onClick={() => toggleActive(svc)}
                      className={`p-1.5 rounded-lg ${svc.is_active ? 'text-green-600 hover:bg-green-50' : 'text-gray-400 hover:bg-gray-100'}`}
                    >
                      {svc.is_active ? <ToggleRight size={18} /> : <ToggleLeft size={18} />}
                    </button>
                    {confirmDelete === svc.id ? (
                      <div className="flex items-center gap-1">
                        <button onClick={() => handleDelete(svc.id)} className="px-2 py-1 bg-red-600 text-white rounded text-xs font-medium hover:bg-red-700">{t.services_delete}</button>
                        <button onClick={() => setConfirmDelete(null)} className="px-2 py-1 border border-gray-300 text-gray-600 rounded text-xs hover:bg-gray-50">{t.services_cancel}</button>
                      </div>
                    ) : (
                      <button onClick={() => setConfirmDelete(svc.id)} className="p-1.5 hover:bg-red-50 rounded-lg text-gray-400 hover:text-red-500">
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              )
            ))}
          </div>
        ))}
      </div>

      {dirtyCount > 0 && (
        <>
          <div className="h-20" />
          <div className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-gray-200 shadow-[0_-2px_8px_rgba(0,0,0,0.06)]">
            <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900">
                  {dirtyCount} {dirtyCount === 1 ? t.sv_unsaved1 : t.sv_unsaved}
                </p>
                {saveError && <p className="text-xs text-red-600">{saveError}</p>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button onClick={discardAll} disabled={saving}
                  className="border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50">
                  {t.sv_discard}
                </button>
                <button onClick={saveAll} disabled={saving}
                  className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 disabled:opacity-60">
                  {saving && <Loader2 size={15} className="animate-spin" />} {t.sv_saveAll}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
