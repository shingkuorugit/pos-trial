import { useState, useEffect } from 'react'
import { db } from '../lib/db.js'
import { Plus, Edit2, ToggleLeft, ToggleRight } from 'lucide-react'

const EMPTY_DRAFT = { name: '', commission_pct: '', is_active: true }

function EditForm({ draft, setDraft, onSave, onCancel, title }) {
  return (
    <form
      onSubmit={onSave}
      className="bg-white rounded-xl border-2 border-pink-300 p-5"
    >
      <p className="text-xs font-semibold text-pink-600 uppercase tracking-wide mb-4">{title}</p>
      <div className="flex flex-col gap-4 mb-5">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Full Name *</label>
          <input
            required
            autoFocus
            value={draft.name}
            onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
            placeholder="e.g. Amy Nguyen"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Commission Rate *</label>
          <div className="flex items-center gap-2">
            <input
              required
              type="number"
              step="0.1"
              min="0"
              max="100"
              value={draft.commission_pct}
              onChange={e => setDraft(d => ({ ...d, commission_pct: e.target.value }))}
              placeholder="e.g. 45"
              className="w-28 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
            <span className="text-sm text-gray-500 font-medium">%</span>
            <span className="text-xs text-gray-400 ml-1">of service price before tax</span>
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={draft.is_active}
            onChange={e => setDraft(d => ({ ...d, is_active: e.target.checked }))}
            className="w-4 h-4 rounded accent-pink-600"
          />
          <span className="text-sm text-gray-700">Active — can be assigned to slips</span>
        </label>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-semibold hover:bg-pink-700"
        >
          Save Changes
        </button>
      </div>
    </form>
  )
}

export default function StaffSettings() {
  const [techs, setTechs] = useState([])
  const [loading, setLoading] = useState(true)
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState(EMPTY_DRAFT)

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

  function startAdd() {
    setEditingId('new')
    setDraft(EMPTY_DRAFT)
  }

  function startEdit(tech) {
    setEditingId(tech.id)
    setDraft({
      name: tech.name,
      commission_pct: String((tech.commission_pct * 100).toFixed(1)),
      is_active: tech.is_active,
    })
  }

  function cancelEdit() {
    setEditingId(null)
    setDraft(EMPTY_DRAFT)
  }

  async function handleSave(e) {
    e.preventDefault()
    const pct = parseFloat(draft.commission_pct)
    if (isNaN(pct) || pct < 0 || pct > 100) return
    const payload = {
      name: draft.name.trim(),
      commission_pct: pct / 100,
      is_active: draft.is_active,
    }
    if (editingId === 'new') await db.addTech(payload)
    else await db.updateTech(editingId, payload)
    cancelEdit()
    await refresh()
  }

  async function toggleActive(tech) {
    await db.updateTech(tech.id, { is_active: !tech.is_active })
    await refresh()
  }

  const activeTechs   = techs.filter(t => t.is_active)
  const inactiveTechs = techs.filter(t => !t.is_active)

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">Loading…</div>
  }

  return (
    <div className="max-w-xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Staff Settings</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {activeTechs.length} active · {inactiveTechs.length} inactive
          </p>
        </div>
        <button
          onClick={startAdd}
          disabled={editingId !== null}
          className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus size={16} /> Add Tech
        </button>
      </div>

      <div className="flex flex-col gap-3">
        {editingId === 'new' && (
          <EditForm
            draft={draft}
            setDraft={setDraft}
            onSave={handleSave}
            onCancel={cancelEdit}
            title="New Tech"
          />
        )}

        {techs.map(tech => (
          editingId === tech.id ? (
            <EditForm
              key={tech.id}
              draft={draft}
              setDraft={setDraft}
              onSave={handleSave}
              onCancel={cancelEdit}
              title={`Editing — ${tech.name}`}
            />
          ) : (
            <div
              key={tech.id}
              className={`bg-white rounded-xl border border-gray-200 px-5 py-4 flex items-center justify-between gap-4 transition-opacity ${!tech.is_active ? 'opacity-50' : ''}`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-pink-100 flex items-center justify-center shrink-0">
                  <span className="text-base font-bold text-pink-700 leading-none">
                    {tech.name.charAt(0).toUpperCase()}
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900">{tech.name}</p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span className="text-xs font-semibold text-pink-700 bg-pink-50 px-2 py-0.5 rounded-full">
                      {(tech.commission_pct * 100).toFixed(1)}% commission
                    </span>
                    {tech.is_active
                      ? <span className="text-xs font-medium text-green-700 bg-green-50 px-2 py-0.5 rounded-full">Active</span>
                      : <span className="text-xs font-medium text-red-600 bg-red-50 px-2 py-0.5 rounded-full">Inactive</span>
                    }
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => startEdit(tech)}
                  disabled={editingId !== null}
                  className="flex items-center gap-1.5 text-sm text-gray-600 border border-gray-200 px-3 py-1.5 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Edit2 size={13} /> Edit
                </button>
                <button
                  onClick={() => toggleActive(tech)}
                  disabled={editingId !== null}
                  title={tech.is_active ? 'Deactivate' : 'Activate'}
                  className={`p-1.5 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    tech.is_active
                      ? 'text-green-600 hover:bg-green-50'
                      : 'text-gray-400 hover:bg-gray-100'
                  }`}
                >
                  {tech.is_active ? <ToggleRight size={22} /> : <ToggleLeft size={22} />}
                </button>
              </div>
            </div>
          )
        ))}
      </div>
    </div>
  )
}
