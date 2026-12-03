import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { fmt } from '../../utils/calculations.js'
import { Plus, Edit2, ToggleLeft, ToggleRight, ExternalLink, CheckSquare, Download, Upload, Trash2, Loader2, Settings2, EyeOff, Check, Image as ImageIcon, GripVertical, ChevronUp, ChevronDown, AlertTriangle } from 'lucide-react'
import { quickPricesOf } from '../../utils/fairDay.js'
import { isAddonCategory, orderCategories, parseCategoryOrder } from '../../utils/serviceOrder.mjs'
import { formatDuration } from '../../utils/schedule.mjs'
import { fill } from '../../utils/adminTranslations.js'
import * as XLSX from 'xlsx'
import { SetupReviewBanner } from '../../components/SetupReview.jsx'
import StarterMenuModal from '../../components/StarterMenuModal.jsx'
import SaveBar from '../../components/SaveBar.jsx'
import ServiceTechsModal from '../../components/ServiceTechsModal.jsx'
import { toast } from '../../components/Toast.jsx'

const EMPTY = { name: '', category: '', price: '', is_active: true, is_addon: false, exclusive_group: '', description: '', duration_min: 30 }
const DURATIONS = Array.from({ length: 60 }, (_, i) => (i + 1) * 5) // 5min … 5h

/** Move item at index `from` to index `to` (returns a new array). */
function moveItem(list, from, to) {
  const next = [...list]
  const [x] = next.splice(from, 1)
  next.splice(to, 0, x)
  return next
}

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
  const [cats, setCats] = useState([])           // service_categories rows
  const [offers, setOffers] = useState([])       // main_category_addons rows
  const [exclusions, setExclusions] = useState([]) // main_category_addon_exclusions rows
  const [editingCat, setEditingCat] = useState(null) // category name being edited
  const [newCat, setNewCat] = useState(null)       // null = closed, string = "Add category" box open
  const [catBusy, setCatBusy] = useState(false)
  const [catError, setCatError] = useState('')
  const [drafts, setDrafts] = useState({})       // serviceId → pending edit, saved all at once
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [showStarter, setShowStarter] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  // Booking side of the menu (was Appointment Settings → Services).
  const [techs, setTechs] = useState([])               // active techs
  const [techServices, setTechServices] = useState([]) // tech_services rows
  const [editingTechsFor, setEditingTechsFor] = useState(null)
  const [categoryOrder, setCategoryOrder] = useState([]) // saved app_settings.booking_category_order
  const [catOrderDraft, setCatOrderDraft] = useState(null) // unsaved category order (array) or null
  const [drag, setDrag] = useState(null)   // { kind: 'cat' | 'svc', cat, id? } being dragged
  const [dragOver, setDragOver] = useState(null) // key of the drop target under the pointer
  const [gripArmed, setGripArmed] = useState(null) // only rows grabbed by the grip handle are draggable
  // Bulk edit: tick several services, change them together (drafts → Save bar).
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [bulkTechs, setBulkTechs] = useState(false)
  const fileInputRef = useRef(null)

  async function load() {
    let [data, categories, off, excl, allTechs, tsv, settings] = await Promise.all([
      db.getServices(), db.getServiceCategories(), db.getMainCategoryAddons(), db.getCategoryAddonExclusions(),
      db.getTechs(), db.getTechServices(), db.getSettings(),
    ])
    // Make sure every category used by a service has a row (so it can carry attributes).
    const missing = [...new Set(data.map(s => s.category).filter(Boolean))].filter(n => !categories.some(c => c.name === n))
    if (missing.length) { await db.ensureCategories(missing); categories = await db.getServiceCategories() }
    setServices(data); setCats(categories); setOffers(off); setExclusions(excl)
    setTechs(allTechs.filter(x => x.is_active)); setTechServices(tsv)
    setCategoryOrder(parseCategoryOrder(settings?.booking_category_order))
  }

  useEffect(() => {
    let alive = true
    ;(async () => { try { await load() } finally { if (alive) setLoading(false) } })()
    return () => { alive = false }
  }, [])
  async function refresh() { await load() }

  // Releasing the grip without dragging disarms it (so text in the row stays selectable).
  useEffect(() => {
    if (!gripArmed || drag) return
    const off = () => setGripArmed(null)
    window.addEventListener('mouseup', off)
    window.addEventListener('touchend', off)
    return () => { window.removeEventListener('mouseup', off); window.removeEventListener('touchend', off) }
  }, [gripArmed, drag])

  function startAdd(category = '') {
    setEditing(null); setForm({ ...EMPTY, category: typeof category === 'string' ? category : '' }); setShowForm(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Create an empty category (it shows right away; add services to it after).
  async function createCategory(e) {
    e.preventDefault()
    const name = (newCat || '').trim().replace(/\s+/g, ' ')
    if (!name) return
    if (categories.some(c => c.toLowerCase() === name.toLowerCase())) { setCatError(t.cat_exists); return }
    setCatBusy(true); setCatError('')
    try {
      await db.ensureCategories([name])
      await refresh()
      setNewCat(null)
      setEditingCat(name)
      toast(t.toast_catAdded)
    } catch (err) { setCatError(err.message) }
    finally { setCatBusy(false) }
  }

  async function removeCategory(cat) {
    const row = catByName.get(cat)
    if (!row || servicesView.some(s => s.category === cat)) return
    if (!window.confirm(fill(t.cat_deleteConfirm, { name: cat }))) return
    try { await db.deleteCategory(row.id); if (editingCat === cat) setEditingCat(null); await refresh(); toast(t.toast_deleted) }
    catch (err) { alert(err.message) }
  }
  function startEdit(svc) {
    const d = drafts[svc.id]
    setEditing(svc.id)
    setForm({
      name: d?.name ?? svc.name, category: d?.category ?? svc.category,
      price: String(d ? d.price : svc.price), is_active: d ? d.is_active : svc.is_active,
      is_addon: false,
      exclusive_group: (d ? d.exclusive_group : svc.exclusive_group) ?? '',
      description: (d ? d.description : svc.description) ?? '',
    })
    setQuickText((d ? d.quick : quickPricesOf(svc)).join(', '))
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
      is_active: svc.is_active, exclusive_group: svc.exclusive_group ?? null, quick: quickPricesOf(svc),
      description: svc.description ?? null,
      duration_min: svc.duration_min ?? 30, bookable_online: svc.bookable_online ?? true, sort_order: svc.sort_order ?? 0,
    }
  }

  // Change one or more fields of a service as a draft (saved with the Save bar).
  function setDraftField(id, patch) {
    setDrafts(d => ({ ...d, [id]: { ...(d[id] ?? snapshotFor(id)), ...patch } }))
  }

  // Edit form → stash into drafts (saved later with "Save all changes").
  function applyEdit(e) {
    e.preventDefault()
    const price = parseFloat(form.price) || 0
    const isAddon = categoryPureAddon(form.category)
    setDrafts(d => ({
      ...d,
      [editing]: {
        ...(d[editing] ?? snapshotFor(editing)),
        name: form.name.trim(), category: form.category.trim(), price,
        is_active: form.is_active,
        // Add-on status is category-driven; add-on categories carry no conflict group.
        exclusive_group: isAddon ? null : (form.exclusive_group.trim() || null),
        quick: price > 0 ? [] : parseQuick(quickText),
        description: form.description.trim() || null,
      },
    }))
    cancel()
  }

  // Adding a brand-new service writes immediately (not batched).
  async function handleAddNew(e) {
    e.preventDefault()
    await db.addService({
      name: form.name.trim(), category: form.category.trim(), price: parseFloat(form.price) || 0,
      is_active: form.is_active, description: form.description.trim() || null,
      duration_min: Number(form.duration_min) || 30,
    })
    await db.ensureCategories([form.category.trim()])
    cancel()
    await refresh()
    toast(t.toast_svcAdded)
  }

  function toggleActive(svc) {
    const snap = snapshotFor(svc.id)
    setDrafts(d => ({ ...d, [svc.id]: { ...snap, is_active: !snap.is_active } }))
  }

  async function saveAll() {
    setSaving(true); setSaveError(''); setSavedFlash(false)
    try {
      // Category order: one order for the POS and /book — the booking order
      // setting plus each category row's sort_order (add-on list order).
      if (catOrderDraft) {
        await db.updateSettings({ booking_category_order: JSON.stringify(catOrderDraft) })
        for (const [i, name] of catOrderDraft.entries()) {
          const row = catByName.get(name)
          if (row && (row.sort_order ?? 0) !== i) await db.saveCategory(row.id, { sort_order: i })
        }
        setCategoryOrder(catOrderDraft); setCatOrderDraft(null)
      }
      const touchedCats = new Set()
      for (const [id, d] of Object.entries(drafts)) {
        const err = await db.updateServiceStrict(id, {
          name: d.name, category: d.category, price: d.price,
          is_active: d.is_active, exclusive_group: d.exclusive_group, description: d.description,
          duration_min: d.duration_min, bookable_online: d.bookable_online, sort_order: d.sort_order,
        })
        if (err) { setSaveError(err); setSaving(false); await refresh(); return }
        touchedCats.add(d.category)
        const svc = services.find(s => s.id === id)
        if ((d.quick ?? []).join(',') !== quickPricesOf(svc).join(',')) {
          const err = await db.setQuickPrices(id, d.quick ?? [])
          if (err) { setSaveError(t.qp_saveError); setSaving(false); await refresh(); return }
        }
      }
      await db.ensureCategories([...touchedCats])
      setDrafts({})
      await refresh()
      setSavedFlash(true)
      setTimeout(() => setSavedFlash(false), 2500)
    } catch (err) {
      setSaveError(err.message || t.ad_saveFailed)
    } finally {
      setSaving(false)
    }
  }

  function discardAll() { setDrafts({}); setCatOrderDraft(null); setSaveError(''); cancel() }

  // ── Who can do each service (saved immediately from its pop-up) ──
  const activeTechIds = new Set(techs.map(x => x.id))
  const techsFor = serviceId => techServices.filter(r => r.service_id === serviceId && activeTechIds.has(r.tech_id)).map(r => r.tech_id)
  async function saveServiceTechs(serviceId, techIds, quiet = false) {
    // Keep rows for inactive techs untouched.
    const inactiveKept = techServices.filter(r => r.service_id === serviceId && !activeTechIds.has(r.tech_id)).map(r => r.tech_id)
    const all = [...new Set([...techIds, ...inactiveKept])]
    await db.setServiceTechs(serviceId, all)
    setTechServices(rows => [...rows.filter(r => r.service_id !== serviceId), ...all.map(tech_id => ({ tech_id, service_id: serviceId }))])
    setEditingTechsFor(null)
    if (!quiet) toast(t.sb_saved)
  }

  // ── Bulk edit ──
  function toggleMany(ids, on) {
    setSelected(prev => { const n = new Set(prev); ids.forEach(id => (on ? n.add(id) : n.delete(id))); return n })
  }
  /** Apply one change to every selected service as drafts (nothing saved until the Save bar). */
  function applyBulk(change) {
    const ids = [...selected]
    setDrafts(d => {
      const next = { ...d }
      for (const id of ids) {
        const cur = next[id] ?? snapshotFor(id)
        const patch = {}
        if (change.kind === 'price') {
          const v = Number(change.value)
          // "Set to" needs 0 or more; "+$" / "+%" may be negative to lower prices.
          if (!Number.isFinite(v) || (change.mode === 'set' && v < 0)) continue
          if (change.mode === 'set') patch.price = Math.round(v * 100) / 100
          else if (cur.price > 0) { // custom-price (0) services are left alone by +$ / +%
            const p = change.mode === 'add' ? cur.price + v : cur.price * (1 + v / 100)
            patch.price = Math.max(0, Math.round(p * 100) / 100)
          }
        }
        if (change.kind === 'duration') patch.duration_min = Number(change.value)
        if (change.kind === 'online') patch.bookable_online = change.value
        if (change.kind === 'active') patch.is_active = change.value
        if (change.kind === 'category') patch.category = change.value
        if (Object.keys(patch).length) next[id] = { ...cur, ...patch }
      }
      return next
    })
    toast(fill(t.bk_applied, { n: ids.length }))
  }

  // ── Ordering (arrows or drag) — drafts, saved with the Save bar ──
  function moveCategoryTo(cat, to) {
    const from = categories.indexOf(cat)
    if (from === -1 || to < 0 || to >= categories.length || from === to) return
    setCatOrderDraft(moveItem(categories, from, to))
  }
  function moveServiceTo(cat, id, to) {
    const list = servicesIn(cat)
    const from = list.findIndex(s => s.id === id)
    if (from === -1 || to < 0 || to >= list.length || from === to) return
    moveItem(list, from, to).forEach((s, idx) => { if ((s.sort_order ?? 0) !== idx) setDraftField(s.id, { sort_order: idx }) })
  }
  // A renamed category keeps its place in the saved booking order.
  async function renameInOrder(oldName, newName) {
    const swap = list => list.map(n => (n === oldName ? newName : n))
    if (categoryOrder.includes(oldName)) {
      const next = swap(categoryOrder)
      await db.updateSettings({ booking_category_order: JSON.stringify(next) })
      setCategoryOrder(next)
    }
    setCatOrderDraft(d => (d ? swap(d) : d))
  }
  function endDrag() { setDrag(null); setDragOver(null); setGripArmed(null) }
  function dropOnCategory(cat) {
    if (drag?.kind === 'cat') moveCategoryTo(drag.cat, categories.indexOf(cat))
    endDrag()
  }
  function dropOnService(cat, id) {
    if (drag?.kind === 'svc' && drag.cat === cat) moveServiceTo(cat, drag.id, servicesIn(cat).findIndex(s => s.id === id))
    endDrag()
  }

  async function handleDelete(id) {
    await db.deleteService(id)
    setConfirmDelete(null)
    setDrafts(d => { const n = { ...d }; delete n[id]; return n })
    await refresh()
    toast(t.toast_deleted)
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

  // Category attributes (migration 036). A category with no row yet reads as a
  // main unless its name looks like an add-ons category.
  const catByName = new Map(cats.map(c => [c.name, c]))
  const categoryIsAddon = name => (catByName.has(name) ? catByName.get(name).is_addon : isAddonCategory(name))
  const categoryHidden = name => catByName.get(name)?.hidden_online === true
  // Add-on category that is also bookable on its own (migration 040).
  const categoryAlsoMain = name => categoryIsAddon(name) && catByName.get(name)?.also_main === true
  const categoryPureAddon = name => categoryIsAddon(name) && !categoryAlsoMain(name)
  const offersCountFor = catId => offers.filter(o => o.main_category_id === catId).length
  const effAddon = s => categoryIsAddon(s.category)
  const formIsAddon = categoryPureAddon(form.category)
  // Each service merged with its pending draft, so the list shows unsaved edits.
  const draftView = svc => {
    const d = drafts[svc.id]
    return d ? {
      ...svc, name: d.name, category: d.category, price: d.price, is_active: d.is_active, exclusive_group: d.exclusive_group,
      quick_prices: d.quick, description: d.description, duration_min: d.duration_min, bookable_online: d.bookable_online, sort_order: d.sort_order,
    } : svc
  }
  const servicesView = services.map(draftView)
  // One order for the POS and the booking page (orderCategories = same as /book).
  const categories = orderCategories(
    [...servicesView.map(s => s.category), ...cats.map(c => c.name)].filter(Boolean),
    catOrderDraft ?? categoryOrder,
  )
  const servicesIn = cat => servicesView
    .filter(s => s.category === cat)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
  const groups = [...new Set(servicesView.map(s => s.exclusive_group).filter(Boolean))].sort()
  const dirtyCount = Object.keys(drafts).length + (catOrderDraft ? 1 : 0)

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  return (
    <div>
      <SetupReviewBanner area="services" />
      <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
        <h1 className="text-2xl font-bold text-gray-900">{t.services_title}</h1>
        <div className="flex items-center gap-2">
          {services.length > 1 && (
            <button
              onClick={() => { setSelectMode(m => !m); setSelected(new Set()) }}
              className={`flex items-center gap-1.5 border px-3 py-2 rounded-lg text-sm ${selectMode ? 'border-pink-600 bg-pink-600 text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}
            >
              <CheckSquare size={15} /> {selectMode ? t.bk_done : t.bk_select}
            </button>
          )}
          <button
            onClick={() => setShowStarter(true)}
            className="flex items-center gap-1.5 border border-pink-300 text-pink-700 px-3 py-2 rounded-lg text-sm hover:bg-pink-50"
          >
            <Plus size={15} /> Start from a menu
          </button>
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
            onClick={() => { setNewCat(newCat === null ? '' : null); setCatError('') }}
            className="flex items-center gap-1.5 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            <Plus size={15} /> {t.cat_add}
          </button>
          <button
            onClick={() => startAdd()}
            className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700"
          >
            <Plus size={16} /> {t.services_addService}
          </button>
        </div>
      </div>

      <p className="text-sm text-gray-500 mb-6 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{t.hint_servicesBoth}</span>
        <a href="/book" target="_blank" rel="noopener noreferrer" className="text-pink-600 hover:underline inline-flex items-center gap-1">{t.link_previewBooking} <ExternalLink size={12} /></a>
        <Link to="/admin/appointments" className="text-pink-600 hover:underline">{t.link_bookingRules}</Link>
        <Link to="/admin/techs" className="text-pink-600 hover:underline">{t.link_techs}</Link>
      </p>

      {showStarter && (
        <StarterMenuModal
          existingNames={services.map(s => s.name)}
          onClose={() => setShowStarter(false)}
          onDone={async n => {
            setShowStarter(false)
            await refresh()
            setImportStatus({ state: 'success', message: `Created ${n} service${n !== 1 ? 's' : ''}. Add photos and adjust anything else below.` })
          }}
        />
      )}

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

      {newCat !== null && (
        <form onSubmit={createCategory} className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
          <h2 className="font-semibold text-gray-800 mb-1">{t.cat_add}</h2>
          <p className="text-xs text-gray-500 mb-3">{t.cat_addHint}</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              autoFocus
              required
              maxLength={60}
              value={newCat}
              onChange={e => { setNewCat(e.target.value); setCatError('') }}
              placeholder={t.cat_newName}
              className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => { setNewCat(null); setCatError('') }} className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">{t.services_cancel}</button>
              <button type="submit" disabled={catBusy || !newCat.trim()} className="bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50 inline-flex items-center gap-1.5">
                {catBusy && <Loader2 size={14} className="animate-spin" />}{t.cat_create}
              </button>
            </div>
          </div>
          {catError && <p className="text-xs text-red-600 mt-2">{catError}</p>}
        </form>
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
              <CategorySelect value={form.category} categories={categories} t={t}
                onChange={v => setForm(f => ({ ...f, category: v }))} />
              {categories.length === 0 && (
                <button type="button" onClick={() => { setNewCat(''); setCatError('') }} className="text-[11px] text-pink-600 hover:underline mt-1">
                  {t.sv_noCatsYet}
                </button>
              )}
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
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.as_duration}</label>
              <select value={form.duration_min} onChange={e => setForm(f => ({ ...f, duration_min: +e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500">
                {DURATIONS.map(m => <option key={m} value={m}>{formatDuration(m)}</option>)}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.sv_description}</label>
              <textarea rows={2} maxLength={300} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                placeholder={t.sv_descriptionPh}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
              <p className="text-[11px] text-gray-400 mt-0.5">{t.sv_descriptionHint} {t.sv_photoAfterSave}</p>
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
        {categories.length > 0 && <p className="text-xs text-gray-500 -mb-1">{t.sv_orderHint}</p>}
        {categories.map((cat, ci) => (
          <div key={cat}
            draggable={gripArmed === 'cat:' + cat}
            onDragStart={e => { if (gripArmed !== 'cat:' + cat) return; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', cat); setDrag({ kind: 'cat', cat }) }}
            onDragEnd={endDrag}
            onDragOver={e => { if (drag?.kind === 'cat') { e.preventDefault(); setDragOver('cat:' + cat) } }}
            onDrop={e => { if (drag?.kind === 'cat') { e.preventDefault(); dropOnCategory(cat) } }}
            className={`bg-white rounded-xl border overflow-hidden transition-shadow ${
              drag?.kind === 'cat' && dragOver === 'cat:' + cat && drag.cat !== cat ? 'border-pink-400 ring-2 ring-pink-200' : 'border-gray-200'
            } ${drag?.kind === 'cat' && drag.cat === cat ? 'opacity-50' : ''}`}>
            <div className="pl-2 pr-5 py-2 bg-gray-50 border-b border-gray-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 min-w-0">
                {selectMode && servicesIn(cat).length > 0 && (
                  <input type="checkbox" className="rounded mr-1" title={t.bk_selectCat}
                    checked={servicesIn(cat).every(s => selected.has(s.id))}
                    onChange={e => toggleMany(servicesIn(cat).map(s => s.id), e.target.checked)} />
                )}
                <span className="cursor-grab active:cursor-grabbing text-gray-400 hover:text-gray-600 p-0.5 touch-none" title={t.sv_drag}
                  onMouseDown={() => setGripArmed('cat:' + cat)} onTouchStart={() => setGripArmed('cat:' + cat)} onMouseUp={() => setGripArmed(null)}>
                  <GripVertical size={16} />
                </span>
                <OrderArrows label={cat} t={t}
                  onUp={ci > 0 ? () => moveCategoryTo(cat, ci - 1) : null}
                  onDown={ci < categories.length - 1 ? () => moveCategoryTo(cat, ci + 1) : null} />
              <h2 className="font-semibold text-gray-700 text-sm flex items-center gap-1.5 flex-wrap">
                {catOrderDraft && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" title={t.sv_edited} />}
                {cat}
                {categoryIsAddon(cat) && <span className="text-[10px] font-semibold uppercase tracking-wide text-purple-700 bg-purple-100 px-1.5 py-0.5 rounded">{categoryAlsoMain(cat) ? t.cat_addonAndMain : t.sv_addonBadge}</span>}
                {categoryHidden(cat) && <span className="text-[10px] font-medium text-gray-600 bg-gray-200 px-1.5 py-0.5 rounded inline-flex items-center gap-1"><EyeOff size={10} />{t.cat_hidden}</span>}
                {!categoryPureAddon(cat) && catByName.get(cat) && offersCountFor(catByName.get(cat).id) > 0 && (
                  <span className="text-[10px] font-medium text-pink-700 bg-pink-50 px-1.5 py-0.5 rounded">{fill(t.cat_offersN, { n: offersCountFor(catByName.get(cat).id) })}</span>
                )}
              </h2>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button onClick={() => startAdd(cat)} className="p-1 rounded hover:bg-gray-200 text-gray-500" title={t.cat_addService}>
                  <Plus size={15} />
                </button>
                {catByName.get(cat) && !servicesView.some(s => s.category === cat) && (
                  <button onClick={() => removeCategory(cat)} className="p-1 rounded hover:bg-red-100 text-gray-500 hover:text-red-600" title={t.cat_delete}>
                    <Trash2 size={15} />
                  </button>
                )}
                {catByName.get(cat) && (
                  <button onClick={() => setEditingCat(editingCat === cat ? null : cat)} className="p-1 rounded hover:bg-gray-200 text-gray-500" title={t.cat_edit}>
                    <Settings2 size={15} />
                  </button>
                )}
              </div>
            </div>
            {!servicesView.some(s => s.category === cat) && (
              <div className="px-5 py-4 text-sm text-gray-400 flex items-center justify-between gap-3 flex-wrap">
                <span>{t.cat_empty}</span>
                <button onClick={() => startAdd(cat)} className="inline-flex items-center gap-1 text-pink-600 hover:text-pink-700 font-medium">
                  <Plus size={14} /> {t.cat_addService}
                </button>
              </div>
            )}
            {editingCat === cat && catByName.get(cat) && (
              <CategoryEditor cat={catByName.get(cat)} allCats={cats} services={servicesView}
                offers={offers} exclusions={exclusions} t={t}
                onRenamed={renameInOrder}
                onClose={() => setEditingCat(null)} onSaved={refresh} />
            )}
            {servicesIn(cat).map((svc, si, catList) => (
              editing === svc.id ? (
                <form key={svc.id} onSubmit={applyEdit} className="px-5 py-3 border-b border-gray-100 last:border-0 bg-pink-50">
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <div className="col-span-2">
                      <label className="block text-xs font-medium text-gray-600 mb-1">{t.sv_nameLabel}</label>
                      <input
                        required
                        value={form.name}
                        onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                        className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">{t.sv_categoryLabel}</label>
                      <CategorySelect value={form.category} categories={categories} t={t}
                        onChange={v => setForm(f => ({ ...f, category: v }))} />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">{t.sv_priceLabel}</label>
                      <input
                        required
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.price}
                        onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
                        className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                      />
                      <p className="text-[11px] text-gray-400 mt-0.5">{t.sv_priceHint}</p>
                    </div>
                    {!(parseFloat(form.price) > 0) && (
                      <div className="col-span-2">
                        <label className="block text-xs font-medium text-gray-600 mb-1">{t.qp_label}</label>
                        <input value={quickText} onChange={e => setQuickText(e.target.value)} placeholder="5, 10, 15, 20" inputMode="decimal"
                          className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
                        <p className="text-[11px] text-gray-400 mt-0.5">{t.qp_hint}</p>
                      </div>
                    )}
                  </div>
                  <div className="border-t border-gray-200 pt-3 mb-2">
                    <label className="block text-xs font-medium text-gray-600 mb-1">{t.sv_description}</label>
                    <textarea rows={2} maxLength={300} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                      placeholder={t.sv_descriptionPh}
                      className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
                    <p className="text-[11px] text-gray-400 mt-0.5">{t.sv_descriptionHint}</p>
                  </div>
                  <ServicePhotoEditor svc={svc} t={t} onChanged={refresh} />
                  {formIsAddon ? (
                    <p className="border-t border-gray-200 pt-3 mb-2 text-[11px] text-gray-500">{fill(t.sv_isAddonAuto, { category: form.category.trim() })}</p>
                  ) : (
                    <div className="border-t border-gray-200 pt-3 mb-2">
                      <label className="block text-xs font-medium text-gray-600 mb-1">{t.sv_group}</label>
                      <input value={form.exclusive_group} onChange={e => setForm(f => ({ ...f, exclusive_group: e.target.value }))}
                        list="svc-groups" placeholder={t.sv_groupNone}
                        className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
                      <datalist id="svc-groups">{groups.map(g => <option key={g} value={g} />)}</datalist>
                      <p className="text-[11px] text-gray-400 mt-0.5">{t.sv_groupHint}</p>
                    </div>
                  )}
                  {quickError && <p className="text-xs text-red-600 mb-2">{quickError}</p>}
                  <div className="flex gap-2">
                    <button type="button" onClick={cancel} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-1.5 text-sm hover:bg-gray-50">{t.services_cancel}</button>
                    <button type="submit" className="flex-1 bg-pink-600 text-white rounded-lg py-1.5 text-sm font-medium hover:bg-pink-700">{t.sv_apply}</button>
                  </div>
                </form>
              ) : (
                <div
                  key={svc.id}
                  draggable={gripArmed === 'svc:' + svc.id}
                  onDragStart={e => { if (gripArmed !== 'svc:' + svc.id) return; e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', svc.id); setDrag({ kind: 'svc', cat, id: svc.id }) }}
                  onDragEnd={endDrag}
                  onDragOver={e => { if (drag?.kind === 'svc' && drag.cat === cat) { e.preventDefault(); e.stopPropagation(); setDragOver('svc:' + svc.id) } }}
                  onDrop={e => { if (drag?.kind === 'svc') { e.preventDefault(); e.stopPropagation(); dropOnService(cat, svc.id) } }}
                  className={`flex items-center justify-between gap-3 pl-2 pr-5 py-3 border-b border-gray-100 last:border-0 ${
                    drag?.kind === 'svc' && dragOver === 'svc:' + svc.id && drag.id !== svc.id ? 'bg-pink-50 ring-2 ring-inset ring-pink-300' : ''
                  } ${drag?.kind === 'svc' && drag.id === svc.id ? 'opacity-40' : !svc.is_active ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-start gap-1 min-w-0">
                  {selectMode && (
                    <input type="checkbox" className="rounded mt-1.5 mr-1" aria-label={svc.name}
                      checked={selected.has(svc.id)} onChange={e => toggleMany([svc.id], e.target.checked)} />
                  )}
                  <span className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-600 p-0.5 mt-0.5 touch-none" title={t.sv_drag}
                    onMouseDown={() => setGripArmed('svc:' + svc.id)} onTouchStart={() => setGripArmed('svc:' + svc.id)} onMouseUp={() => setGripArmed(null)}>
                    <GripVertical size={16} />
                  </span>
                  <OrderArrows label={svc.name} t={t}
                    onUp={si > 0 ? () => moveServiceTo(cat, svc.id, si - 1) : null}
                    onDown={si < catList.length - 1 ? () => moveServiceTo(cat, svc.id, si + 1) : null} />
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 text-sm flex items-center gap-1.5 flex-wrap">
                      {drafts[svc.id] && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" title={t.sv_edited} />}
                      {svc.name}
                      {effAddon(svc) && (
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-purple-700 bg-purple-100 px-1.5 py-0.5 rounded">{categoryAlsoMain(svc.category) ? t.cat_addonAndMain : t.sv_addonBadge}</span>
                      )}
                      {!categoryPureAddon(svc.category) && svc.exclusive_group && (
                            <span className="text-[10px] font-medium text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">{svc.exclusive_group}</span>
                          )}
                    </p>
                    {!(svc.price > 0) && quickPricesOf(svc).length > 0 && (
                      <p className="text-[11px] text-gray-400">{t.qp_label}: {quickPricesOf(svc).map(p => fmt(p)).join(' · ')}</p>
                    )}
                    {!svc.is_active && <span className="text-xs text-red-500">{t.services_inactive}</span>}
                    {/* Booking side: length, who does it, shown online */}
                    <div className="flex flex-wrap items-center gap-2 mt-1.5">
                      <select
                        value={svc.duration_min ?? 30}
                        onChange={e => setDraftField(svc.id, { duration_min: +e.target.value })}
                        className="border border-gray-300 rounded-lg px-2 py-1 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-pink-500"
                        title={t.as_duration} aria-label={t.as_duration}
                      >
                        {DURATIONS.map(m => <option key={m} value={m}>{formatDuration(m)}</option>)}
                      </select>
                      {(() => {
                        const count = techsFor(svc.id).length
                        // Add-ons inherit the main service's tech, so "no techs" isn't a problem for them.
                        const warn = count === 0 && !categoryPureAddon(svc.category)
                        return (
                          <button type="button" onClick={() => setEditingTechsFor(svc.id)}
                            className={`text-xs font-medium px-2 py-1 rounded-lg border ${warn ? 'border-red-200 bg-red-50 text-red-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                            {warn ? <span className="flex items-center gap-1"><AlertTriangle size={12} /> {t.as_noTechs}</span> : fill(t.as_techCount, { n: count })}
                          </button>
                        )
                      })()}
                      <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer" title={t.hint_svcOnline}>
                        <input type="checkbox" checked={svc.bookable_online ?? true}
                          onChange={e => setDraftField(svc.id, { bookable_online: e.target.checked })} className="rounded" />
                        {t.as_onlineChk}
                      </label>
                    </div>
                  </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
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

      {editingTechsFor && services.find(s => s.id === editingTechsFor) && (
        <ServiceTechsModal
          service={services.find(s => s.id === editingTechsFor)}
          techs={techs}
          selected={techsFor(editingTechsFor)}
          onClose={() => setEditingTechsFor(null)}
          onSave={ids => saveServiceTechs(editingTechsFor, ids)}
        />
      )}

      {selectMode && selected.size > 0 && (
        <BulkBar t={t} count={selected.size} categories={categories}
          onApply={applyBulk} onTechs={() => setBulkTechs(true)} onClear={() => setSelected(new Set())} />
      )}
      {bulkTechs && (
        <ServiceTechsModal
          service={{ name: fill(t.bk_nServices, { n: selected.size }) }}
          techs={techs}
          selected={techs.filter(x => [...selected].every(id => techsFor(id).includes(x.id))).map(x => x.id)}
          onClose={() => setBulkTechs(false)}
          onSave={async ids => {
            for (const id of selected) await saveServiceTechs(id, ids, true)
            setBulkTechs(false)
            toast(fill(t.bk_techsDone, { n: selected.size }))
          }}
        />
      )}

      <SaveBar dirty={dirtyCount > 0} count={dirtyCount} saving={saving} saved={savedFlash} error={saveError}
        onSave={saveAll} onDiscard={discardAll} />
    </div>
  )
}

/** Bulk actions for the ticked services. Every change becomes a draft (Save bar to keep it). */
function BulkBar({ t, count, categories, onApply, onTechs, onClear }) {
  const [priceMode, setPriceMode] = useState('set')
  const [price, setPrice] = useState('')
  const SEL = 'border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
  const BTN = 'border border-gray-300 bg-white rounded-lg px-3 py-1.5 text-sm hover:bg-gray-50'
  return (
    <div className="sticky top-16 z-20 mt-4 mb-2 rounded-xl border border-pink-300 bg-pink-50 shadow-sm px-4 py-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-sm font-semibold text-pink-900">{fill(t.bk_nSelected, { n: count })}</p>
        <button type="button" onClick={onClear} className="text-xs text-pink-700 hover:underline">{t.bk_clear}</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1">
          <select value={priceMode} onChange={e => setPriceMode(e.target.value)} className={SEL} aria-label={t.bk_price}>
            <option value="set">{t.bk_priceSet}</option>
            <option value="add">{t.bk_priceAdd}</option>
            <option value="pct">{t.bk_pricePct}</option>
          </select>
          <input type="number" step="0.01" value={price} onChange={e => setPrice(e.target.value)} placeholder={priceMode === 'pct' ? '%' : '$'}
            className={`${SEL} w-20`} aria-label={t.bk_price} />
          <button type="button" className={BTN} disabled={price === ''}
            onClick={() => { onApply({ kind: 'price', mode: priceMode, value: price }); setPrice('') }}>{t.bk_apply}</button>
        </span>
        <select value="" onChange={e => e.target.value && onApply({ kind: 'duration', value: e.target.value })} className={SEL} aria-label={t.as_duration}>
          <option value="">{t.bk_length}</option>
          {DURATIONS.map(m => <option key={m} value={m}>{formatDuration(m)}</option>)}
        </select>
        <select value="" onChange={e => e.target.value && onApply({ kind: 'category', value: e.target.value })} className={SEL} aria-label={t.sv_categoryLabel}>
          <option value="">{t.bk_moveTo}</option>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value="" onChange={e => e.target.value && onApply({ kind: e.target.value.split(':')[0], value: e.target.value.endsWith(':on') })} className={SEL} aria-label={t.bk_onOff}>
          <option value="">{t.bk_onOff}</option>
          <option value="online:on">{t.bk_onlineOn}</option>
          <option value="online:off">{t.bk_onlineOff}</option>
          <option value="active:on">{t.bk_activeOn}</option>
          <option value="active:off">{t.bk_activeOff}</option>
        </select>
        <button type="button" className={BTN} onClick={onTechs}>{t.bk_whoDoes}</button>
      </div>
      <p className="text-[11px] text-pink-800 mt-2">{t.bk_hint}</p>
    </div>
  )
}

/** Pick an existing category (create new ones with "Add category"). */
function CategorySelect({ value, categories, onChange, t }) {
  // Keep an unknown current value selectable (e.g. an imported service whose category was just renamed).
  const options = value && !categories.includes(value) ? [value, ...categories] : categories
  return (
    <select required value={value} onChange={e => onChange(e.target.value)}
      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500">
      <option value="" disabled>{t.sv_pickCategory}</option>
      {options.map(c => <option key={c} value={c}>{c}</option>)}
    </select>
  )
}

function OrderArrows({ label, onUp, onDown, t }) {
  const cls = 'p-0.5 rounded text-gray-400 hover:text-pink-600 hover:bg-white disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-gray-400'
  return (
    <span className="flex flex-col shrink-0">
      <button type="button" disabled={!onUp} onClick={onUp ?? undefined} className={cls} aria-label={fill(t.as_moveUp, { x: label })}><ChevronUp size={14} /></button>
      <button type="button" disabled={!onDown} onClick={onDown ?? undefined} className={cls} aria-label={fill(t.as_moveDown, { x: label })}><ChevronDown size={14} /></button>
    </span>
  )
}

// ── Category editor: attributes + which add-on categories this main offers ──
function CategoryEditor({ cat, allCats, services, offers, exclusions, onClose, onSaved, onRenamed, t }) {
  const [name, setName] = useState(cat.name)
  const [isAddon, setIsAddon] = useState(cat.is_addon)
  const [alsoMain, setAlsoMain] = useState(cat.also_main === true)
  const [hidden, setHidden] = useState(cat.hidden_online)
  const [offered, setOffered] = useState(new Set(offers.filter(o => o.main_category_id === cat.id).map(o => o.addon_category_id)))
  const [excluded, setExcluded] = useState(new Set(exclusions.filter(e => e.main_category_id === cat.id).map(e => e.addon_service_id)))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const addonCats = allCats.filter(c => c.is_addon && c.id !== cat.id).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
  const idByName = new Map(allCats.map(c => [c.name, c.id]))
  const offeredServices = services.filter(s => { const id = idByName.get(s.category); return id && offered.has(id) })

  const toggle = (setter) => (id) => setter(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n })

  async function save() {
    setBusy(true); setErr('')
    try {
      const nm = name.trim() || cat.name
      if (nm !== cat.name) { await db.renameCategory(cat.name, nm); await onRenamed?.(cat.name, nm) }
      // Order is set with the arrows / drag on the list, not here.
      // also_main only exists once migration 040 has run; don't break saves before that.
      const patch = { name: nm, is_addon: isAddon, hidden_online: hidden }
      if ('also_main' in cat) patch.also_main = isAddon && alsoMain
      await db.saveCategory(cat.id, patch)
      if (isAddon && !alsoMain) {
        await db.setMainCategoryAddons(cat.id, [])
        await db.setCategoryExclusions(cat.id, [])
      } else {
        await db.setMainCategoryAddons(cat.id, [...offered])
        await db.setCategoryExclusions(cat.id, [...excluded].filter(id => offeredServices.some(s => s.id === id)))
      }
      await onSaved()
      onClose()
      toast(t.sb_saved)
    } catch (e) { setErr(e.message); setBusy(false) }
  }

  const FIELD = 'w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500'
  return (
    <div className="px-5 py-4 bg-pink-50 border-b border-gray-100 space-y-3">
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">{t.cat_name}</label>
        <input value={name} onChange={e => setName(e.target.value)} className={FIELD} />
      </div>
      <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
        <input type="checkbox" checked={isAddon} onChange={e => setIsAddon(e.target.checked)} className="rounded" />
        <span className="font-medium">{t.cat_isAddon}</span>
      </label>
      <p className="text-[11px] text-gray-500 -mt-2 ml-6">{isAddon && alsoMain ? t.cat_alsoMainHint : t.cat_isAddonHint}</p>
      {isAddon && 'also_main' in cat && (
        <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer ml-6">
          <input type="checkbox" checked={alsoMain} onChange={e => setAlsoMain(e.target.checked)} className="rounded" />
          <span className="font-medium">{t.cat_alsoMain}</span>
        </label>
      )}
      <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
        <input type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)} className="rounded" />
        <span className="font-medium">{t.cat_hiddenOnline}</span>
      </label>
      <p className="text-[11px] text-gray-500 -mt-2 ml-6">{t.hint_catHidden}</p>

      {(!isAddon || alsoMain) && (
        <div className="border-t border-pink-200 pt-3">
          <label className="block text-xs font-semibold text-gray-700 mb-1">{t.cat_offers}</label>
          <p className="text-[11px] text-gray-500 mb-2">{t.cat_offersHint}</p>
          {addonCats.length === 0 ? (
            <p className="text-[11px] text-gray-400">{t.cat_noAddonCats}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {addonCats.map(c => {
                const on = offered.has(c.id)
                return (
                  <button key={c.id} type="button" onClick={() => toggle(setOffered)(c.id)} aria-pressed={on}
                    className={`rounded-full px-3 py-1 text-xs border ${on ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-pink-300'}`}>
                    {c.name}
                  </button>
                )
              })}
            </div>
          )}

          {offeredServices.length > 0 && (
            <div className="mt-3">
              <label className="block text-xs font-semibold text-gray-700 mb-1">{t.cat_exclude}</label>
              <p className="text-[11px] text-gray-500 mb-2">{t.cat_excludeHint}</p>
              <div className="flex flex-col gap-1">
                {offeredServices.map(s => {
                  const shown = !excluded.has(s.id)
                  return (
                    <label key={s.id} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                      <input type="checkbox" checked={shown} onChange={() => toggle(setExcluded)(s.id)} className="rounded" />
                      <span className={shown ? '' : 'line-through text-gray-400'}>{s.name}</span>
                    </label>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {err && <p className="text-xs text-red-600">{err}</p>}
      <div className="flex gap-2 pt-1">
        <button type="button" onClick={onClose} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-1.5 text-sm hover:bg-white">{t.services_cancel}</button>
        <button type="button" onClick={save} disabled={busy}
          className="flex-1 flex items-center justify-center gap-1.5 bg-pink-600 text-white rounded-lg py-1.5 text-sm font-medium hover:bg-pink-700 disabled:opacity-60">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {t.cat_save}
        </button>
      </div>
    </div>
  )
}

// ── Service photo: any service (main or add-on). Uploads/removes immediately
// — not part of the batched "Save all changes" draft, since a file upload is
// its own network action, not a plain field edit.
function ServicePhotoEditor({ svc, t, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const inputRef = useRef(null)

  async function pick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true); setErr('')
    try {
      await db.uploadServiceImage(svc.id, file)
      await onChanged()
      toast(t.sb_saved)
    } catch (ex) { setErr(ex.message) }
    setBusy(false)
  }

  async function remove() {
    setBusy(true); setErr('')
    try {
      await db.removeServiceImage(svc.id)
      await onChanged()
      toast(t.sb_saved)
    } catch (ex) { setErr(ex.message) }
    setBusy(false)
  }

  return (
    <div className="border-t border-gray-200 pt-3 mb-2">
      <label className="block text-xs font-medium text-gray-600 mb-1">{t.sv_photo}</label>
      <div className="flex items-center gap-3">
        {svc.image_url
          ? <img src={svc.image_url} alt="" className="w-16 h-16 rounded-lg object-cover border border-gray-200" />
          : <div className="w-16 h-16 rounded-lg bg-gray-100 border border-dashed border-gray-300 flex items-center justify-center text-gray-300"><ImageIcon size={20} /></div>}
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex gap-2">
            <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}
              className="flex items-center gap-1.5 text-xs border border-gray-300 rounded-lg px-2.5 py-1.5 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed">
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} {svc.image_url ? t.sv_photoChange : t.sv_photoAdd}
            </button>
            {svc.image_url && (
              <button type="button" onClick={remove} disabled={busy} className="text-xs text-red-500 hover:underline disabled:opacity-50">{t.sv_photoRemove}</button>
            )}
          </div>
          <p className="text-[11px] text-gray-400">{t.sv_photoHint}</p>
          {err && <p className="text-[11px] text-red-600">{err}</p>}
        </div>
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} className="hidden" />
      </div>
    </div>
  )
}
