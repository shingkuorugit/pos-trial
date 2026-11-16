import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { Plus, Edit2, Archive, ArchiveRestore, Check, X, ChevronDown, ChevronRight } from 'lucide-react'
import { SetupReviewBanner } from '../../components/SetupReview.jsx'
import ArchiveTechDialog from '../../components/ArchiveTechDialog.jsx'
import { fill } from '../../utils/adminTranslations.js'

const EMPTY = { name: '', commission_pct: '', is_active: true }

export default function Techs() {
  const { t } = useLanguage()
  const [techs, setTechs] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [showForm, setShowForm] = useState(false)
  const [editingComm, setEditingComm] = useState(null)
  const [commDraft, setCommDraft] = useState('')
  const [archiving, setArchiving] = useState(null)
  const [showArchived, setShowArchived] = useState(false)

  useEffect(() => {
    db.getTechs().then(data => {
      setTechs(data)
      setLoading(false)
    })
  }, [])

  async function refresh() {
    const data = await db.getTechs()
    setTechs(data)
  }

  function startAdd() { setEditing(null); setForm(EMPTY); setShowForm(true) }
  function startEdit(t) {
    setEditing(t.id)
    setForm({ name: t.name, commission_pct: String((t.commission_pct * 100).toFixed(1)), is_active: t.is_active })
    setShowForm(true)
  }
  function cancel() { setShowForm(false); setEditing(null); setForm(EMPTY) }

  async function handleSave(e) {
    e.preventDefault()
    const payload = {
      name: form.name,
      commission_pct: parseFloat(form.commission_pct) / 100,
      is_active: form.is_active,
    }
    if (editing) await db.updateTech(editing, payload)
    else await db.addTech(payload)
    cancel()
    await refresh()
  }

  async function restore(tech) {
    await db.setTechArchived(tech.id, false)
    await refresh()
  }

  function startCommEdit(tech) {
    setEditingComm(tech.id)
    setCommDraft(String((tech.commission_pct * 100).toFixed(1)))
  }

  async function saveCommEdit(techId) {
    const val = parseFloat(commDraft)
    if (!isNaN(val) && val >= 0 && val <= 100) {
      await db.updateTech(techId, { commission_pct: val / 100 })
      await refresh()
    }
    setEditingComm(null)
    setCommDraft('')
  }

  function cancelCommEdit() {
    setEditingComm(null)
    setCommDraft('')
  }

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  return (
    <div>
      <SetupReviewBanner area="techs" />
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t.techs_title}</h1>
          <p className="text-sm text-gray-500 mt-0.5">{t.tc_intro}</p>
        </div>
        <button
          onClick={startAdd}
          className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700"
        >
          <Plus size={16} /> {t.techs_add}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
          <h2 className="font-semibold text-gray-800 mb-4">{editing ? t.techs_editTech : t.techs_newTech}</h2>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.techs_name} *</label>
              <input
                required
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.techs_commission} *</label>
              <input
                required
                type="number"
                step="0.1"
                min="0"
                max="100"
                placeholder={t.techs_commissionHint}
                value={form.commission_pct}
                onChange={e => setForm(f => ({ ...f, commission_pct: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={cancel} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.techs_cancel}</button>
            <button type="submit" className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700">{t.techs_save}</button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {techs.length === 0 && <p className="text-center py-12 text-gray-500">{t.techs_noTechs}</p>}
        {techs.filter(x => x.is_active).map(tech => (
          <div
            key={tech.id}
            className={`flex items-center justify-between px-5 py-4 border-b border-gray-100 last:border-0 ${!tech.is_active ? 'opacity-50' : ''}`}
          >
            <div className="flex items-center gap-4 min-w-0">
              <div className="min-w-0">
                <Link to={`/admin/techs/${tech.id}`} className="font-medium text-gray-900 hover:text-pink-700 hover:underline">
                  {tech.name}
                </Link>
                {!tech.is_active && <span className="text-xs text-red-500">{t.techs_inactive}</span>}
              </div>

              {editingComm === tech.id ? (
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={commDraft}
                    onChange={e => setCommDraft(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter')  { e.preventDefault(); saveCommEdit(tech.id) }
                      if (e.key === 'Escape') cancelCommEdit()
                    }}
                    autoFocus
                    className="w-20 border border-pink-400 rounded px-2 py-1 text-sm font-semibold text-pink-700 text-right focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                  <span className="text-sm text-pink-700 font-semibold">%</span>
                  <button
                    onClick={() => saveCommEdit(tech.id)}
                    className="p-1 rounded hover:bg-green-50 text-green-600"
                    title={t.ad_save}
                  >
                    <Check size={15} />
                  </button>
                  <button
                    onClick={cancelCommEdit}
                    className="p-1 rounded hover:bg-gray-100 text-gray-400"
                    title={t.ad_cancel}
                  >
                    <X size={15} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => startCommEdit(tech)}
                  className="group flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-50 hover:bg-pink-100 transition-colors"
                  title={t.tc_editComm}
                >
                  <span className="text-sm font-semibold text-pink-700">
                    {(tech.commission_pct * 100).toFixed(1)}%
                  </span>
                  <Edit2 size={11} className="text-pink-400 group-hover:text-pink-600 transition-colors" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => startEdit(tech)}
                className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-700"
                title={t.tc_editName}
              >
                <Edit2 size={14} />
              </button>
              <button
                onClick={() => setArchiving(tech)}
                className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-700"
                title={t.ar_archive}
              >
                <Archive size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>

      {techs.some(x => !x.is_active) && (
        <div className="mt-6">
          <button onClick={() => setShowArchived(o => !o)} className="flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-gray-800">
            {showArchived ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            {fill(t.ar_archivedList, { n: techs.filter(x => !x.is_active).length })}
          </button>
          {showArchived && (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mt-2">
              <p className="px-5 py-2 text-xs text-gray-500 bg-gray-50 border-b border-gray-100">{t.ar_archivedNote}</p>
              {techs.filter(x => !x.is_active).map(tech => (
                <div key={tech.id} className="flex items-center justify-between px-5 py-3 border-b border-gray-100 last:border-0">
                  <Link to={`/admin/techs/${tech.id}`} className="text-gray-500 hover:text-pink-700 hover:underline">{tech.name}</Link>
                  <button onClick={() => restore(tech)} title={t.ar_restoreT}
                    className="flex items-center gap-1.5 text-sm text-gray-600 border border-gray-200 px-3 py-1.5 rounded-lg hover:bg-gray-50">
                    <ArchiveRestore size={14} /> {t.ar_restore}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {archiving && (
        <ArchiveTechDialog tech={archiving} onClose={() => setArchiving(null)}
          onDone={async () => { setArchiving(null); await refresh() }} />
      )}
    </div>
  )
}
