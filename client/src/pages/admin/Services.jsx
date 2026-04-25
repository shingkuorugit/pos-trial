import { useState, useEffect } from 'react'
import { db } from '../../lib/db.js'
import { fmt } from '../../utils/calculations.js'
import { Plus, Edit2, ToggleLeft, ToggleRight } from 'lucide-react'

const EMPTY = { name: '', category: '', price: '', is_active: true }

export default function Services() {
  const [services, setServices] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [showForm, setShowForm] = useState(false)

  useEffect(() => {
    db.getServices().then(data => {
      setServices(data)
      setLoading(false)
    })
  }, [])

  async function refresh() {
    const data = await db.getServices()
    setServices(data)
  }

  function startAdd() { setEditing(null); setForm(EMPTY); setShowForm(true) }
  function startEdit(svc) {
    setEditing(svc.id)
    setForm({ name: svc.name, category: svc.category, price: String(svc.price), is_active: svc.is_active })
    setShowForm(true)
  }
  function cancel() { setShowForm(false); setEditing(null); setForm(EMPTY) }

  async function handleSave(e) {
    e.preventDefault()
    const payload = { ...form, price: parseFloat(form.price) }
    if (editing) {
      await db.updateService(editing, payload)
    } else {
      await db.addService(payload)
    }
    cancel()
    await refresh()
  }

  async function toggleActive(svc) {
    await db.updateService(svc.id, { is_active: !svc.is_active })
    await refresh()
  }

  const categories = [...new Set(services.map(s => s.category))].sort()

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">Loading…</div>
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Services</h1>
        <button onClick={startAdd} className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700">
          <Plus size={16} /> Add Service
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
          <h2 className="font-semibold text-gray-800 mb-4">{editing ? 'Edit Service' : 'New Service'}</h2>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">Name *</label>
              <input
                required
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Gel Manicure"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Category *</label>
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
              <label className="block text-xs font-medium text-gray-600 mb-1">Price ($) *</label>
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
            <button type="button" onClick={cancel} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">Cancel</button>
            <button type="submit" className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700">Save</button>
          </div>
        </form>
      )}

      <div className="flex flex-col gap-4">
        {categories.map(cat => (
          <div key={cat} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="px-5 py-2 bg-gray-50 border-b border-gray-100">
              <h2 className="font-semibold text-gray-700 text-sm">{cat}</h2>
            </div>
            {services.filter(s => s.category === cat).map(svc => (
              <div
                key={svc.id}
                className={`flex items-center justify-between px-5 py-3 border-b border-gray-100 last:border-0 ${!svc.is_active ? 'opacity-50' : ''}`}
              >
                <div>
                  <p className="font-medium text-gray-900 text-sm">{svc.name}</p>
                  {!svc.is_active && <span className="text-xs text-red-500">Inactive</span>}
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-gray-700">{fmt(svc.price)}</span>
                  <button onClick={() => startEdit(svc)} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-700">
                    <Edit2 size={14} />
                  </button>
                  <button
                    onClick={() => toggleActive(svc)}
                    className={`p-1.5 rounded-lg ${svc.is_active ? 'text-green-600 hover:bg-green-50' : 'text-gray-400 hover:bg-gray-100'}`}
                  >
                    {svc.is_active ? <ToggleRight size={18} /> : <ToggleLeft size={18} />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
