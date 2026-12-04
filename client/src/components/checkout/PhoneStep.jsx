import { useEffect, useState } from 'react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { pressKey } from '../../utils/keypad.mjs'
import { formatPhone } from '../../utils/calculations.js'
import { stepSizes } from '../../utils/viewSize.mjs'
import { resetZoom } from '../../utils/resetZoom.js'
import NumberPad from './NumberPad.jsx'

const showPhone = d => (d.length > 6 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d.length > 3 ? `${d.slice(0, 3)}-${d.slice(3)}` : d)

/**
 * Optional "Add phone number": type 10 digits → an existing client with that phone
 * is offered; otherwise a new client is created (name optional — the phone is
 * used as the name when skipped). onPick({ id, name }).
 */
export default function PhoneStep({ defaultName = '', onPick, onCancel, view = 'medium' }) {
  const { t } = useLanguage()
  const z = stepSizes(view)
  useEffect(() => resetZoom, [])   // leaving this screen: undo any keyboard zoom
  const [digits, setDigits] = useState('')
  const [state, setState] = useState({ looking: false, match: null, checked: false })
  const [name, setName] = useState(defaultName)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const btn = z.btn + ' rounded-2xl font-bold disabled:opacity-40 disabled:pointer-events-none'
  const back = z.btn + ' rounded-2xl border-2 border-gray-300 bg-white text-2xl font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100'

  async function press(k) {
    const next = pressKey(digits, k, { decimal: false, maxLen: 10 })
    setDigits(next); setErr('')
    if (next.length !== 10) { setState({ looking: false, match: null, checked: false }); return }
    setState({ looking: true, match: null, checked: false })
    const match = await db.findClientByPhone(next).catch(() => null)
    setState({ looking: false, match, checked: true })
  }

  async function create() {
    if (busy) return
    setBusy(true); setErr('')
    try {
      const phone = formatPhone('1' + digits)
      const saved = await db.addClient({ name: name.trim() || phone, phone, email: '', notes: '' })
      if (!saved?.id) throw new Error('Could not save')
      onPick({ id: saved.id, name: saved.name, created: true })
    } catch (e) { setErr(e.message); setBusy(false) }
  }

  return (
    <div className={`mx-auto ${z.wrap} flex flex-col ${z.gap}`}>
      <h2 className={`text-center ${z.title} font-bold text-gray-900`}>{t.wk_phoneTitle}</h2>
      <div className={`rounded-2xl border-2 border-gray-200 bg-white px-4 py-2 text-center ${z.disp} font-bold tracking-wide`}>
        {digits ? showPhone(digits) : <span className="text-gray-300">___-___-____</span>}
      </div>
      {state.looking && <p className="text-center text-xl text-gray-500">{t.wk_searching}</p>}
      {state.checked && state.match && (
        <button type="button" onClick={() => onPick({ id: state.match.id, name: state.match.name })}
          className={`${btn} bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>{t.wk_useClient.replace('{name}', state.match.name)}</button>
      )}
      {state.checked && (
        <div className="flex flex-col gap-3 rounded-2xl border-2 border-dashed border-gray-300 p-4">
          <p className="text-xl font-bold text-gray-800">{t.wk_notFound}</p>
          <input value={name} onChange={e => setName(e.target.value)} placeholder={t.wk_clientName} autoComplete="off"
            className={`${z.input} rounded-2xl border-2 border-gray-300 px-4 focus:outline-none focus:border-pink-500`} style={{ fontSize: 'max(16px, 1em)' }} />
          <button type="button" disabled={busy} onClick={create}
            className={`${btn} bg-pink-600 text-white hover:bg-pink-700 active:bg-pink-700`}>{t.wk_saveClient}</button>
        </div>
      )}
      {err && <p className="text-center text-xl font-semibold text-red-600">{err}</p>}
      {!state.checked && <NumberPad decimal={false} onKey={press} view={view} />}
      {state.checked && <button type="button" onClick={() => press('clear')} className={back}>{t.wk_clear}</button>}
      <button type="button" onClick={() => { resetZoom(); onCancel() }} className={back}>{t.wk_back}</button>
    </div>
  )
}
