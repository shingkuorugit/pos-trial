import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { pressKey } from '../../utils/keypad.mjs'
import { formatPhone } from '../../utils/calculations.js'
import { stepSizes } from '../../utils/viewSize.mjs'
import { resetZoom } from '../../utils/resetZoom.js'
import NumberPad from './NumberPad.jsx'
import { nameCase } from '../../utils/textCase.mjs'

const showPhone = d => (d.length > 6 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d.length > 3 ? `${d.slice(0, 3)}-${d.slice(3)}` : d)
const digitsOf = p => String(p ?? '').replace(/\D/g, '').slice(-10)

/**
 * The name box: a card pinned to the TOP of the screen (like Add name), so the iPad keyboard
 * can never cover it. onDone(name) on OK / Enter, onCancel() to close without changing.
 */
function NameCard({ initial, onDone, onCancel }) {
  const { t } = useLanguage()
  const [name, setName] = useState(initial)
  useEffect(() => resetZoom, [])
  const done = fn => { resetZoom(); fn() }
  return (
    <div className="fixed inset-x-0 top-0 z-50 flex justify-center bg-black/30 h-screen p-3">
      <form className="h-fit w-full max-w-2xl rounded-3xl bg-white p-4 shadow-2xl flex flex-col gap-3"
        onSubmit={e => { e.preventDefault(); done(() => onDone(name.trim())) }}>
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-xl font-bold text-gray-900">{t.wk_nameTitle}</h2>
          <button type="button" onClick={() => done(onCancel)} aria-label={t.wk_back}
            className="w-12 h-12 rounded-xl text-gray-600 flex items-center justify-center hover:bg-gray-100 active:bg-gray-100"><X size={26} /></button>
        </div>
        <div className="flex gap-3">
          <input value={name} onChange={e => setName(nameCase(e.target.value))} placeholder={t.wk_clientName} autoFocus
            autoComplete="off" autoCapitalize="words" enterKeyHint="done" maxLength={60}
            className="flex-1 min-w-0 min-h-14 rounded-2xl border-2 border-gray-300 px-4 focus:outline-none focus:border-pink-500" style={{ fontSize: 'max(16px, 1.5rem)' }} />
          <button type="submit"
            className="min-h-14 px-6 rounded-2xl bg-green-600 text-white text-xl font-bold hover:bg-green-700 active:bg-green-700">{t.wk_ok}</button>
        </div>
      </form>
    </div>
  )
}

/**
 * Optional "Add phone number": type 10 digits → an existing client with that phone
 * is offered; otherwise a new client is created (name optional — the phone is
 * used as the name when skipped). onPick({ id, name, phone?, created? }). onSkip (optional) = a Skip button.
 *
 * `editing` = a client created earlier on THIS sale: the screen opens with their phone and name
 * filled in, and saving updates that same client instead of making another one.
 */
export default function PhoneStep({ defaultName = '', editing = null, onPick, onCancel, onSkip = null, view = 'medium' }) {
  const { t } = useLanguage()
  const z = stepSizes(view)
  useEffect(() => resetZoom, [])   // leaving this screen: undo any keyboard zoom
  const startDigits = editing ? digitsOf(editing.phone) : ''
  const startName = editing ? (digitsOf(editing.name) === startDigits ? '' : editing.name || '') : defaultName
  const [digits, setDigits] = useState(startDigits)
  const [state, setState] = useState({ looking: false, match: null, checked: startDigits.length === 10 })
  const [name, setName] = useState(startName)
  const [nameOpen, setNameOpen] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const btn = z.btn + ' rounded-2xl font-bold disabled:opacity-40 disabled:pointer-events-none'
  const back = z.btn + ' shrink-0 rounded-2xl border-2 border-gray-300 bg-white text-2xl font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100'
  // The client being edited is not "another client with this phone".
  const match = state.match && state.match.id !== editing?.id ? state.match : null

  async function press(k) {
    const next = pressKey(digits, k, { decimal: false, maxLen: 10 })
    setDigits(next); setErr('')
    if (next.length !== 10) { setState({ looking: false, match: null, checked: false }); return }
    setState({ looking: true, match: null, checked: false })
    const found = await db.findClientByPhone(next).catch(() => null)
    setState({ looking: false, match: found, checked: true })
  }

  async function save() {
    if (busy) return
    setBusy(true); setErr('')
    try {
      const phone = formatPhone('1' + digits)
      const clientName = name.trim() || phone
      if (editing) {
        await db.updateClient(editing.id, { name: clientName, phone })
        onPick({ id: editing.id, name: clientName, phone, created: true })
        return
      }
      const saved = await db.addClient({ name: clientName, phone, email: '', notes: '' })
      if (!saved?.id) throw new Error('Could not save')
      onPick({ id: saved.id, name: saved.name, phone, created: true })
    } catch (e) { setErr(e.message); setBusy(false) }
  }

  return (
    <div className={`mx-auto ${z.wrap} flex flex-col ${z.gap} lg:h-full lg:min-h-0`}>
      <h2 className={`text-center ${z.title} font-bold text-gray-900 shrink-0`}>{t.wk_phoneTitle}</h2>
      <div className={`shrink-0 rounded-2xl border-2 border-gray-200 bg-white px-4 py-2 text-center ${z.disp} font-bold tracking-wide`}>
        {digits ? showPhone(digits) : <span className="text-gray-300">___-___-____</span>}
      </div>
      {state.looking && <p className="text-center text-xl text-gray-500 shrink-0">{t.wk_searching}</p>}
      {state.checked && match && (
        <button type="button" onClick={() => onPick({ id: match.id, name: match.name })}
          className={`${btn} shrink-0 bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>{t.wk_useClient.replace('{name}', match.name)}</button>
      )}
      {state.checked && (
        <div className="flex flex-col gap-3 rounded-2xl border-2 border-dashed border-gray-300 p-3 shrink-0">
          {!editing && <p className="text-xl font-bold text-gray-800">{t.wk_notFound}</p>}
          {/* Tap to open the name box (a card at the top, like Add name). */}
          <button type="button" onClick={() => setNameOpen(true)}
            className={`${z.input} w-full rounded-2xl border-2 border-gray-300 bg-white px-4 text-left truncate hover:bg-gray-50 active:bg-gray-50`}>
            {name ? <span className="text-gray-900 font-semibold">{name}</span> : <span className="text-gray-400">{t.wk_clientName}</span>}
          </button>
          <button type="button" disabled={busy} onClick={save}
            className={`${btn} bg-pink-600 text-white hover:bg-pink-700 active:bg-pink-700`}>{t.wk_saveClient}</button>
        </div>
      )}
      {err && <p className="text-center text-xl font-semibold text-red-600 shrink-0">{err}</p>}
      {!state.checked && <NumberPad decimal={false} fill onKey={press} view={view} />}
      {state.checked && <button type="button" onClick={() => press('clear')} className={`${back} shrink-0`}>{t.wk_clear}</button>}
      {/* Skip: only when the phone number is asked as part of Start service / Book a time (carries on without one) */}
      {onSkip && <button type="button" onClick={() => { resetZoom(); onSkip() }} className={`${z.btn} shrink-0 rounded-2xl border-2 border-pink-300 bg-pink-50 text-2xl font-bold text-pink-900 hover:bg-pink-100 active:bg-pink-100`}>{t.wk_phoneAskSkip}</button>}
      <button type="button" onClick={() => { resetZoom(); onCancel() }} className={back}>{t.wk_back}</button>
      {nameOpen && <NameCard initial={name} onDone={n => { setName(n); setNameOpen(false) }} onCancel={() => setNameOpen(false)} />}
    </div>
  )
}
