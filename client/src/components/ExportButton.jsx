import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase.js'
import { db } from '../lib/db.js'
import { Download, Lock, Eye, EyeOff } from 'lucide-react'

export default function ExportButton({ onExport, label = 'Export to Excel', className = '', disabled = false, icon = null, logAs = '' }) {
  const { role, user } = useAuth()
  const [showModal, setShowModal] = useState(false)
  const [password,  setPassword]  = useState('')
  const [showPwd,   setShowPwd]   = useState(false)
  const [error,     setError]     = useState('')
  const [loading,   setLoading]   = useState(false)

  if (role !== 'owner') return null

  function openModal() {
    setPassword('')
    setError('')
    setShowPwd(false)
    setShowModal(true)
  }

  async function handleConfirm(e) {
    e.preventDefault()
    if (!password) { setError('Enter your password'); return }
    setLoading(true)
    setError('')
    const { error: authErr } = await supabase.auth.signInWithPassword({
      email: user.email,
      password,
    })
    setLoading(false)
    if (authErr) { setError('Incorrect password'); return }
    setShowModal(false)
    await db.logExport(logAs || `${label} (${window.location.pathname})`)
    onExport()
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        disabled={disabled}
        className={`flex items-center gap-2 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed ${className}`}
      >
        {icon ?? <Download size={16} />} {label}
      </button>

      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 mb-1">
              <Lock size={18} className="text-pink-600" />
              <h3 className="font-semibold text-gray-900">Owner Verification</h3>
            </div>
            <p className="text-xs text-gray-500 mb-4">Enter your password to export this data.</p>
            <form onSubmit={handleConfirm} className="flex flex-col gap-3">
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  autoFocus
                  placeholder="Password"
                  value={password}
                  onChange={e => { setPassword(e.target.value); setError('') }}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd(v => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              {error && <p className="text-xs text-red-600">{error}</p>}
              <div className="flex gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-60"
                >
                  {loading ? 'Verifying…' : 'Export'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
