import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Check } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { useRecentPassword } from '../hooks/useRecentPassword.jsx'
import TrialDemoFill from './TrialDemoFill.jsx'

/**
 * TRIAL REPO ONLY. Owner-only card on Admin → Settings → Salon & payments.
 * Shown only while the database says it is a trial (is_trial_salon(), migration 164_trial_mode.sql).
 * Password re-entry, then type RESET, then trial_factory_reset(): wipes everything, keeps logins,
 * restores TECH A-D and default settings. English only on purpose (it is a sales-demo tool).
 */
export default function TrialReset() {
  const [isTrial, setIsTrial] = useState(false)
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const { ask, modal } = useRecentPassword(0)   // 0 = ask for the password every single time

  useEffect(() => {
    supabase.rpc('is_trial_salon').then(({ data }) => setIsTrial(data === true), () => {})
  }, [])

  if (!isTrial) return null
  if (done) {
    return (
      <div className="rounded-xl border border-green-300 bg-green-50 p-4 mb-6 text-sm text-green-800 flex items-center gap-2">
        <Check size={18} className="text-green-600 shrink-0" /> Trial reset. Reloading…
      </div>
    )
  }

  async function run() {
    setBusy(true); setError('')
    const { error: err } = await supabase.rpc('trial_factory_reset')
    if (err) { setError(err.message); setBusy(false); return }
    setDone(true)
    setTimeout(() => window.location.reload(), 1500)
  }

  return (
    <>
    <TrialDemoFill />
    <div className="rounded-xl border-2 border-red-300 bg-red-50 p-5 mb-6 text-sm text-red-900">
      {modal}
      <div className="flex items-start gap-2">
        <AlertTriangle size={20} className="text-red-500 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-base">Trial salon: factory reset</p>
          <p className="mt-1">Wipes everything in this trial: sales, appointments, clients, payroll, daily closes, the service menu, staff hours, branding and settings. Logins are kept. Then puts back TECH A, TECH B, TECH C and TECH D (open 10–7, every day) and the default settings.</p>
          <p className="mt-1 font-semibold">This cannot be undone.</p>
          {!open ? (
            <button type="button" onClick={() => ask(() => setOpen(true), { always: true, hint: 'Enter your password to reset the trial salon.' })}
              className="mt-3 rounded-lg bg-red-600 text-white px-4 py-2 font-semibold hover:bg-red-700">Reset trial to factory settings…</button>
          ) : (
            <>
              <label className="block mt-3 font-medium">Type RESET to confirm</label>
              <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="RESET" autoFocus
                className="mt-1 w-full max-w-xs border border-red-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-red-500" />
              {error && <p className="text-red-700 mt-2 font-medium">{error}</p>}
              <div className="flex gap-2 mt-3">
                <button type="button" onClick={run} disabled={typed !== 'RESET' || busy}
                  className="flex items-center gap-1.5 rounded-lg bg-red-600 text-white px-4 py-2 font-semibold hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <AlertTriangle size={15} />} Erase everything and reset
                </button>
                <button type="button" onClick={() => { setOpen(false); setTyped('') }} disabled={busy}
                  className="rounded-lg border border-red-300 bg-white text-red-700 px-4 py-2 font-medium hover:bg-red-100">Cancel</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
    </>
  )
}
