import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { KeyRound, Users, Undo2, ShieldAlert } from 'lucide-react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import Switch from '../../components/Switch.jsx'
import { toast } from '../../components/Toast.jsx'
import { PaymentsTab, CashDiscountCard, DiscountPresetsCard, CommissionBasisCard } from '../../components/MoneyCards.jsx'
import { paymentDraft, paymentPatch } from '../../utils/paymentSettings.mjs'
import PageTabs from '../../components/PageTabs.jsx'
import SaveBar, { useSaveStatus } from '../../components/SaveBar.jsx'
import { useWalkinOn } from '../../hooks/useWalkin.js'
import { useRecentPassword } from '../../hooks/useRecentPassword.jsx'
import GiftCardSettings from '../../components/GiftCardSettings.jsx'
import CloseCashModeCard from '../../components/CloseCashModeCard.jsx'

const input = 'w-32 border border-gray-300 rounded-lg px-3 py-2 text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-pink-500'
const btn = 'rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-40'
const digitsOnly = (v, max) => v.replace(/\D/g, '').slice(0, max)

/**
 * Admin → Checkout (owner): the shared access code for price changes/discounts,
 * tech PINs + the "ask for PIN" switch, and the undo window. Everything saves
 * immediately. Codes/PINs go straight to the database functions (migration 201)
 * and are never read back — only "set / not set" is shown.
 */
export default function CheckoutSettings() {
  const { t } = useLanguage()
  const [settings, setSettings] = useState(null)
  const [techs, setTechs] = useState([])
  const [code, setCode] = useState('')
  const [voidCode, setVoidCode] = useState('')
  const [pins, setPins] = useState({})
  const [undoMin, setUndoMin] = useState('')
  const [busy, setBusy] = useState('')
  const [params] = useSearchParams()
  const walkinOn = useWalkinOn() === true // the big-button checkout sections only show while that switch is on
  const tab = params.get('tab') === 'discounts' ? 'discounts' : params.get('tab') === 'screen' && walkinOn ? 'screen' : 'payments'
  // Typed payment settings (tax, till, surcharge...) are batched with the floating Save bar
  const [draft, setDraft] = useState(null)
  const [base, setBase] = useState(null)
  const [saveState, runSave] = useSaveStatus()
  const setField = (k, v) => setDraft(d => ({ ...d, [k]: v }))
  const patch = draft && base ? paymentPatch(draft, base) : {}
  const dirty = Object.keys(patch).length > 0
  function savePayments() {
    if (!dirty) return
    return runSave(async () => {
      try { await db.updateSettings(patch) } catch (e) { throw new Error(e.message || t.ad_saveFailed, { cause: e }) }
      setSettings(s => ({ ...s, ...patch }))
      setBase({ ...draft })
    })
  }
  // Setting or removing the access code / void code asks for the admin password again
  const { ask, modal } = useRecentPassword()

  function apply([s, ts]) {
    setSettings(s)
    setDraft(d => d ?? paymentDraft(s)); setBase(b => b ?? paymentDraft(s))
    setUndoMin(String(s.kiosk_undo_minutes ?? 3))
    setTechs(ts.filter(x => x.is_active).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name)))
  }
  const fetchAll = () => Promise.all([db.getSettings(), db.getTechs()])
  const load = async () => apply(await fetchAll())
  useEffect(() => { fetchAll().then(apply) }, [])

  async function run(key, fn, okMsg) {
    setBusy(key)
    try { await fn(); toast(okMsg); await load() } catch (e) { toast(e.message || String(e), 'error') }
    setBusy('')
  }

  if (!settings) return <p className="py-16 text-center text-sm text-gray-400">{t.loading}</p>

  const codeSet = String(settings.kiosk_access_code_set) === 'true'
  const usePins = String(settings.kiosk_use_pins) === 'true'
  const allowSkip = String(settings.checkout_allow_skip) !== 'false' // default: Skip is offered
  const voidSet = String(settings.kiosk_void_code_set) === 'true'

  return (
    <div className="max-w-2xl flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">{t.ks_title}</h1>
        <p className="text-sm text-gray-500 mt-1">{t.ks_intro}</p>
      </div>

      <PageTabs tabs={[
        { to: '/admin/checkout', label: t.ks_tabPayments, match: () => tab === 'payments' },
        { to: '/admin/checkout?tab=discounts', label: t.ks_tabDiscounts, match: () => tab === 'discounts' },
        ...(walkinOn ? [{ to: '/admin/checkout?tab=screen', label: t.ks_tabScreen, match: () => tab === 'screen' }] : []),
      ]} className="-mb-1" />

      {tab === 'payments' && <CloseCashModeCard />}
      {tab === 'payments' && <GiftCardSettings />}
      {tab === 'payments' && draft && <PaymentsTab draft={draft} set={setField} />}
      {tab === 'discounts' && draft && <><CashDiscountCard draft={draft} set={setField} /><CommissionBasisCard value={draft.commission_basis} onChange={v => setField('commission_basis', v)} /><DiscountPresetsCard /></>}

      {tab === 'screen' && <>
      {/* Access code */}
      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="flex items-center gap-2 font-semibold text-gray-900"><KeyRound size={18} className="text-pink-600" /> {t.ks_codeTitle}</h2>
        <p className="text-xs text-gray-500 mt-1 mb-3">{t.ks_codeHint}</p>
        {codeSet && String(settings.kiosk_access_code_default) === 'true'
          ? <p className="text-sm font-medium mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">{t.ks_codeDefault}</p>
          : <p className={`text-sm font-medium mb-3 ${codeSet ? 'text-green-700' : 'text-amber-700'}`}>{codeSet ? t.ks_codeIsSet : t.ks_codeNotSet}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <input type="password" inputMode="numeric" autoComplete="new-password" placeholder={t.ks_newCode}
            value={code} onChange={e => setCode(digitsOnly(e.target.value, 8))} className={input} />
          <button type="button" disabled={busy === 'code' || code.length < 4}
            onClick={() => ask(() => run('code', async () => { await db.setAccessCode(code); setCode('') }, t.ks_codeSaved), { hint: t.ks_pwHintSet })}
            className={`${btn} bg-pink-600 text-white hover:bg-pink-700`}>{t.ks_saveCode}</button>
          {codeSet && (
            <button type="button" disabled={busy === 'code'} onClick={() => ask(() => run('code', () => db.setAccessCode(null), t.ks_codeRemoved), { always: true, hint: t.ks_pwHintRemove })}
              className={`${btn} border border-gray-300 text-gray-700 hover:bg-gray-50`}>{t.ks_removeCode}</button>
          )}
        </div>
        {code.length > 0 && code.length < 4 && <p className="text-xs text-red-600 mt-2">{t.ks_codeBad}</p>}
      </section>

      {/* Owner void code */}
      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="flex items-center gap-2 font-semibold text-gray-900"><ShieldAlert size={18} className="text-pink-600" /> {t.ks_voidTitle}</h2>
        <p className="text-xs text-gray-500 mt-1 mb-3">{t.ks_voidHint}</p>
        <p className={`text-sm font-medium mb-3 ${voidSet ? 'text-green-700' : 'text-amber-700'}`}>{voidSet ? t.ks_voidIsSet : t.ks_voidNotSet}</p>
        <div className="flex flex-wrap items-center gap-2">
          <input type="password" inputMode="numeric" autoComplete="new-password" placeholder={t.ks_newCode}
            value={voidCode} onChange={e => setVoidCode(digitsOnly(e.target.value, 8))} className={input} />
          <button type="button" disabled={busy === 'void' || voidCode.length < 4}
            onClick={() => ask(() => run('void', async () => { await db.setVoidCode(voidCode); setVoidCode('') }, t.ks_voidSaved), { hint: t.ks_pwHintSet })}
            className={`${btn} bg-pink-600 text-white hover:bg-pink-700`}>{t.ks_saveCode}</button>
          {voidSet && (
            <button type="button" disabled={busy === 'void'} onClick={() => ask(() => run('void', () => db.setVoidCode(null), t.ks_voidRemoved), { always: true, hint: t.ks_pwHintRemove })}
              className={`${btn} border border-gray-300 text-gray-700 hover:bg-gray-50`}>{t.ks_removeCode}</button>
          )}
        </div>
        {voidCode.length > 0 && voidCode.length < 4 && <p className="text-xs text-red-600 mt-2">{t.ks_codeBad}</p>}
      </section>

      {/* Name & phone: Skip button or not */}
      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="flex items-center gap-2 font-semibold text-gray-900"><Users size={18} className="text-pink-600" /> {t.ks_skipTitle}</h2>
        <label className="flex items-center justify-between gap-3 mt-3 text-sm text-gray-800">
          <span className="font-medium">{t.ks_skipSwitch}</span>
          <Switch on={allowSkip} disabled={busy === 'skip'} title={t.ks_skipSwitch}
            onChange={on => run('skip', () => db.updateSettings({ checkout_allow_skip: on ? 'true' : 'false' }), t.ks_saved)} />
        </label>
        <p className="text-xs text-gray-500 mt-1">{t.ks_skipHint}</p>
      </section>

      {/* PINs */}
      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="flex items-center gap-2 font-semibold text-gray-900"><Users size={18} className="text-pink-600" /> {t.ks_pinTitle}</h2>
        <label className="flex items-center justify-between gap-3 mt-3 text-sm text-gray-800">
          <span className="font-medium">{t.ks_pinSwitch}</span>
          <Switch on={usePins} disabled={busy === 'pins'} title={t.ks_pinSwitch}
            onChange={on => run('pins', () => db.updateSettings({ kiosk_use_pins: on ? 'true' : 'false' }), t.ks_saved)} />
        </label>
        <p className="text-xs text-gray-500 mt-1 mb-4">{t.ks_pinHint}</p>
        <div className={`flex flex-col divide-y divide-gray-100 ${usePins ? '' : 'opacity-60'}`}>
          {techs.map(x => {
            const v = pins[x.id] ?? ''
            return (
              <div key={x.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="w-32 truncate text-sm font-medium text-gray-900">{x.name}</span>
                <span className={`w-24 text-xs font-medium ${x.has_pin ? 'text-green-700' : 'text-gray-400'}`}>{x.has_pin ? t.ks_hasPin : t.ks_noPin}</span>
                <input type="password" inputMode="numeric" autoComplete="new-password" placeholder="••••"
                  value={v} onChange={e => setPins(p => ({ ...p, [x.id]: digitsOnly(e.target.value, 4) }))} className={`${input} w-24`} />
                <button type="button" disabled={busy === x.id || v.length !== 4}
                  onClick={() => run(x.id, async () => { await db.setTechPin(x.id, v); setPins(p => ({ ...p, [x.id]: '' })) }, t.ks_pinSaved)}
                  className={`${btn} bg-pink-600 text-white hover:bg-pink-700`}>{t.ks_setPin}</button>
                {x.has_pin && (
                  <button type="button" disabled={busy === x.id} onClick={() => run(x.id, () => db.setTechPin(x.id, null), t.ks_pinRemoved)}
                    className={`${btn} border border-gray-300 text-gray-700 hover:bg-gray-50`}>{t.ks_removePin}</button>
                )}
                {v.length > 0 && v.length < 4 && <span className="text-xs text-red-600">{t.ks_pinBad}</span>}
              </div>
            )
          })}
        </div>
      </section>

      {modal}

      {/* Undo window */}
      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="flex items-center gap-2 font-semibold text-gray-900"><Undo2 size={18} className="text-pink-600" /> {t.ks_undoTitle}</h2>
        <p className="text-xs text-gray-500 mt-1 mb-3">{t.ks_undoHint}</p>
        <div className="flex items-center gap-2">
          <input type="number" min="1" max="60" value={undoMin} onChange={e => setUndoMin(digitsOnly(e.target.value, 2))} className={`${input} w-20 tracking-normal`} />
          <span className="text-sm text-gray-600">{t.ks_minutes}</span>
          <button type="button" disabled={busy === 'undo' || !(Number(undoMin) >= 1) || String(settings.kiosk_undo_minutes) === undoMin}
            onClick={() => run('undo', () => db.updateSettings({ kiosk_undo_minutes: String(Math.min(60, Number(undoMin))) }), t.ks_saved)}
            className={`${btn} bg-pink-600 text-white hover:bg-pink-700`}>{t.ks_save}</button>
        </div>
      </section>
      </>}

      {(tab === 'payments' || tab === 'discounts') && <SaveBar dirty={dirty} {...saveState} onSave={savePayments} onDiscard={() => setDraft({ ...base })} />}
    </div>
  )
}
