import { useEffect, useRef, useState } from 'react'
import { isLoyaltyOn } from '../../hooks/useLoyalty.js'
import { X, CheckCircle2, Banknote, CreditCard, Gift, Send, Split, Star } from 'lucide-react'
import { db } from '../../lib/db.js'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { pressKey } from '../../utils/keypad.mjs'
import { subtotalOf, discountOf } from '../../utils/checkoutCart.mjs'
import { computeSale, dueWith, maxCreditsFor, creditsWorth, splitTip, cashQuickAmounts, cashHandover, buildSlip, ELECTRONIC_TIP_METHODS } from '../../utils/checkoutPay.mjs'
import { fmt, torontoToday } from '../../utils/calculations.js'
import { commissionBasis as commissionBasisOf } from '../../utils/commission.mjs'
import { fill } from '../../utils/adminTranslations.js'
import { stepSizes, bigSizes } from '../../utils/viewSize.mjs'
import NumberPad from './NumberPad.jsx'


/**
 * Pay step of the walk-in checkout. One payment = tap a method (pays the rest);
 * Split = tap a method, type that part, repeat. Tip only for credit/debit.
 * Saving creates a normal slip (db.addSlip), so payroll, daily close and reports
 * are unchanged. onSaved(slip) runs once the slip exists.
 */
export default function PayScreen({ cart, techs, services, settings, taxRate, collector = null, inviteClientId = null, onSaved, onNewCustomer, onPreview, view = 'medium', registerBack = null }) {
  const { user } = useAuth()
  const { t } = useLanguage()
  const z = stepSizes(view)
  const b = bigSizes(view)
  const big = `${z.btn} rounded-2xl font-bold select-none disabled:opacity-40 disabled:pointer-events-none`
  const ghost = `transition-colors ${z.btn} rounded-2xl border-2 border-gray-300 bg-white font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100`
  const [pays, setPays] = useState([])
  const [split, setSplit] = useState(false)
  const [step, setStep] = useState('choose')    // choose | cash | amount | tip | gift
  const [method, setMethod] = useState(null)
  const [pending, setPending] = useState(null)  // { method, base } waiting for a tip
  const [val, setVal] = useState('')
  const [tipVal, setTipVal] = useState('')        // cash screen: cash tip
  const [field, setField] = useState('given')   // cash screen: which box the keypad types into
  const [gift, setGift] = useState({ code: '', card: null, msg: '' })
  const [giftNumber, setGiftNumber] = useState(null)
  const [change, setChange] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState(null)      // { change }
  const [slipSaved, setSlipSaved] = useState(false) // once the slip exists, payments can't be edited
  const steps = useRef({ slip: null, gift: false, visit: false, appt: false }) // a retry never repeats a finished step

  // Keypad screens fill the height they are given (the pad shrinks to fit), so every button is visible without scrolling.
  const root = `mx-auto ${z.wrap} flex flex-col ${z.gap} lg:h-full lg:min-h-0`
  const methodLabel = { cash: t.wk_cash, credit: t.wk_credit, debit: t.wk_debit, gift_card: t.wk_giftCard, etransfer: t.wk_eTransfer }
  // Loyalty credits the client spends on this sale (typed on the Credits screen): an extra discount before tax
  const [credits, setCredits] = useState(0)
  const [balance, setBalance] = useState(0)
  const creditValue = parseFloat(settings?.loyalty_credit_value) || 0
  const clientId = cart.client?.id ?? null
  const loyaltyOn = isLoyaltyOn(settings)
  useEffect(() => {
    if (!loyaltyOn || !clientId) return undefined
    let live = true
    db.getClientById(clientId).then(c => { if (live) setBalance(Math.max(0, Math.floor(Number(c?.referral_credits) || 0))) }).catch(() => {})
    return () => { live = false }
  }, [loyaltyOn, clientId])
  const manualDiscount = discountOf(cart)
  const maxCredits = loyaltyOn && clientId && !(cart.promo && !cart.promo.stack) ? maxCreditsFor({ balance, value: creditValue, subtotal: subtotalOf(cart), discount: manualDiscount }) : 0
  const creditAmt = creditsWorth(credits, creditValue)
  const giftSaleAmt = Number(cart.giftSale?.amount) || 0   // selling a gift card: no tips, and a gift card can't pay for a gift card
  const giftOnly = giftSaleAmt > 0 && cart.lines.length === 0
  const args = { subtotal: subtotalOf(cart), discount: manualDiscount + creditAmt, taxRate, settings, pays, giftSale: giftSaleAmt }
  const sale = computeSale(args)
  const remaining = sale.remaining
  const cashDue = dueWith(args, 'cash')
  // What the cart panel should show: the bill as it will be with the method being paid (cash discount, card fee).
  const previewPays = method && step !== 'choose' ? [...pays, { method, base: method === 'credit' ? sale.remaining : 0, tip: 0 }] : pays
  const preview = computeSale({ ...args, pays: previewPays })
  const previewKey = `${preview.total}|${preview.cashDiscount}|${preview.cardFee}|${preview.tax}|${credits}|${creditAmt}`
  useEffect(() => {
    onPreview?.({ total: preview.total, cashDiscount: preview.cashDiscount, cardFee: preview.cardFee, tax: preview.tax, credits, creditAmt })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey])
  useEffect(() => () => onPreview?.(null),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [])

  function go(next) { setVal(''); setTipVal(''); setField('given'); setErr(''); setStep(next) }

  // The page's top Back button asks first: from a method's screen (cash, amount, tip, gift) it steps back to the payment options
  // instead of leaving the payment altogether. true = handled here.
  useEffect(() => {
    if (!registerBack) return
    registerBack(() => {
      if (step === 'choose' || saved || slipSaved || busy) return false
      setPending(null); go('choose')
      return true
    })
    return () => registerBack(null)
  }) // no deps: re-points at the latest state on every render
  function apply(p) { setPays(ps => [...ps, { tip: 0, ...p }]); setPending(null); setMethod(null); go('choose') }
  function needTip(p) {
    if (!giftOnly && ELECTRONIC_TIP_METHODS.includes(p.method) && sale.cardTips === 0) { setPending(p); go('tip') } else apply(p)
  }
  function removePay(i) {
    const p = pays[i]
    if (p.method === 'gift_card') setGiftNumber(null)
    if (p.method === 'cash') setChange(0)
    setPays(ps => ps.filter((_, j) => j !== i))
  }

  function pick(m) {
    setMethod(m)
    if (m === 'cash') return go('cash')
    if (m === 'gift_card') { setGift({ code: '', card: null, msg: '' }); return go('gift') }
    if (split) return go('amount')
    needTip({ method: m, base: dueWith(args, m) })
  }

  // Numbers are 6-8 digits, so nothing is looked up while typing: the number is checked when Find is pressed (wrong ones count toward a one-minute lock)
  function giftKey(k) {
    setGift(g => ({ code: pressKey(g.code, k, { decimal: false, maxLen: 8 }), card: null, msg: '' }))
  }
  async function giftFind() {
    const code = gift.code
    if (code.length < 6 || gift.looking) return
    setGift(g => ({ ...g, looking: true, msg: '' }))
    let c
    try { c = await db.checkGiftCard(code) } catch (e) {
      setGift({ code, card: null, msg: /GIFT_LOCKED/.test(e.message) ? t.wk_giftLocked : (e.message || String(e)) }); return
    }
    if (!c.found) setGift({ code, card: null, msg: c.invalid ? t.wk_giftInvalid : t.wk_giftNotFound })
    else if (c.status === 'void' || c.status === 'refunded') setGift({ code, card: null, msg: fill(t.wk_giftUnusable, { status: c.status === 'void' ? t.wk_giftVoid : t.wk_giftRefunded }) })
    else if (!(Number(c.remaining_balance) > 0)) setGift({ code, card: null, msg: t.wk_giftEmpty })
    else setGift({ code, card: c, msg: '' })
  }

  async function finish() {
    if (busy) return
    setBusy(true); setErr('')
    try {
      const cardTipTotal = sale.cardTips
      const slipData = buildSlip({
        cart, techs, services, sale, taxRate, userId: user.id, date: torontoToday(), collectedBy: collector,
        tipByTech: splitTip(cardTipTotal, cart.lines), cashTipByTech: splitTip(sale.cashTips, cart.lines), giftCardNumber: giftNumber, discountReason: 'Discount',
        loyaltySpend: isLoyaltyOn(settings) ? parseFloat(settings?.loyalty_spend_threshold) || 0 : 0,
        creditsUsed: credits, creditsValue: creditValue, commissionBasis: commissionBasisOf(settings),
      })
      const d = steps.current
      if (!d.slip) { d.slip = await db.addSlip(slipData); setSlipSaved(true) }
      if (!d.gift && sale.payment.gift_card > 0 && giftNumber) { await db.redeemGiftCard(giftNumber, sale.payment.gift_card, d.slip.id); d.gift = true }
      if (!d.visit && slipData.clientId) { await db.incrementVisit(slipData.clientId).catch(() => {}); d.visit = true }
      if (!d.redeemed && credits > 0 && slipData.clientId) { await db.redeemReferralCredits(slipData.clientId, credits).catch(() => {}); d.redeemed = true }
      if (!d.promo && cart.promo?.codeId) { await db.redeemPromo({ slipId: d.slip.id, codeId: cart.promo.codeId }).catch(() => {}); d.promo = true }
      if (!d.credits && slipData.loyalty_credits_earned > 0) { await db.awardLoyaltyCredits(slipData.clientId, slipData.loyalty_credits_earned).catch(() => {}); d.credits = true }
      // The referrer is paid at the same moment, when this is the referred client's first paid visit (checked in the database)
      if (!d.referral && slipData.clientId) { await db.awardReferralForSlip(d.slip.id); d.referral = true }
      // An email was typed in on this sale: send the verification (sign-up) link now that it is paid. Best effort, never blocks the sale.
      if (!d.invite && inviteClientId && inviteClientId === slipData.clientId) { await db.inviteClient(inviteClientId).catch(() => {}); d.invite = true }
      if (!d.appt && cart.appointmentId) {
        await db.completeAppointment(cart.appointmentId, d.slip.id)
        if (slipData.clientId) await db.updateAppointment(cart.appointmentId, { client_id: slipData.clientId }).catch(() => {})
        d.appt = true
      }
      const slip = d.slip
      // the gift card this sale sold: its number was made by the database when the slip was saved
      const giftCode = giftSaleAmt > 0 ? (slip.gift_card_sales?.[0]?.code ?? null) : null
      setSaved({ change, giftCode })
      onSaved?.(slip, sale.grandTotal)
    } catch (e) {
      setErr(`${t.wk_saveFailed} (${e.message || e})`)
    }
    setBusy(false)
  }

  // ── Saved ──────────────────────────────────────────────────────────────────
  if (saved) {
    return (
      <div className={`flex flex-col items-center ${z.gap} py-4 text-center`}>
        <CheckCircle2 size={b.icon} className="text-green-600" />
        <p className={`${b.saveTitle} font-bold text-gray-900`}>{t.wk_saved}</p>
        {saved.giftCode && (
          <div className={`rounded-3xl bg-purple-50 border-4 border-purple-300 ${b.card} flex flex-col gap-2`}>
            <p className={`${b.changeLbl} font-semibold text-purple-900`}>{t.wk_giftWrite}</p>
            <p className={`${b.changeNum} font-bold text-purple-900 tracking-[0.2em] select-all`}>{saved.giftCode}</p>
            <p className={`${b.hint} text-purple-800`}>{fmt(giftSaleAmt)}{cart.giftSale?.buyerName ? ` · ${cart.giftSale.buyerName}` : ''}</p>
          </div>
        )}
        {saved.change > 0 && (
          <div className={`rounded-3xl bg-amber-50 border-4 border-amber-300 ${b.card}`}>
            <p className={`${b.changeLbl} font-semibold text-amber-900`}>{t.wk_changeDue}</p>
            <p className={`${b.changeNum} font-bold text-amber-900`}>{fmt(saved.change)}</p>
          </div>
        )}
        <button type="button" onClick={onNewCustomer} className={`${big} w-full ${z.wrap} bg-pink-600 text-white hover:bg-pink-700 active:bg-pink-700`}>{t.wk_nextCustomer}</button>
      </div>
    )
  }

  // ── Cash: how much did the customer hand over, and is part of it a tip? ────
  // Fixed layout: every box has its label ABOVE it, the quick amounts are one row, and the pad
  // shrinks to the height left, so all buttons stay on screen at every tile size.
  if (step === 'cash') {
    const given = parseFloat(val) || 0
    const tip = parseFloat(tipVal) || 0
    const h = cashHandover({ given, tip, cashDue })
    const canOk = given > 0 && h.tipOk
    const keyIn = k => (field === 'tip' ? setTipVal : setVal)(v => pressKey(v, k))
    const confirm = () => { setChange(c => Math.round((c + h.change) * 100) / 100); apply({ method: 'cash', base: h.base, tip: h.tip }) }
    // Enter: after the cash amount go to the tip box; Enter again (or on the tip) finishes.
    const onEnter = () => { if (!(given > 0)) return; if (field === 'given' && !giftOnly) setField('tip'); else if (h.tipOk) confirm() }
    const ring = on => (on ? 'border-pink-600 ring-4 ring-pink-200' : 'border-gray-200')
    const lbl = 'text-base font-semibold text-gray-600 leading-tight'
    const field2 = 'rounded-2xl border-2 px-3 py-1 min-h-12 flex items-center justify-end text-2xl font-bold overflow-hidden'
    return (
      <div className={root}>
        <p className={`text-center ${b.hint} text-gray-600 shrink-0`}>{t.wk_amountDue} <span className="font-bold text-gray-900">{fmt(cashDue)}</span></p>
        <h2 className={`text-center ${z.title} font-bold text-gray-900 shrink-0`}>{t.wk_cashGiven}</h2>
        <div className="self-center w-max max-w-[92vw] flex flex-nowrap justify-center gap-2 shrink-0">
          {cashQuickAmounts(cashDue).map((a, i) => (
            <button key={a} type="button" onClick={() => { setField('given'); setVal(String(a)) }}
              className={`${z.btn} flex-none whitespace-nowrap px-5 rounded-2xl bg-green-50 border-2 border-green-300 font-bold text-green-800 hover:bg-green-100 active:bg-green-100`}>
              {i === 0 ? t.wk_exact : fmt(a)}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setField('given')} onMouseDown={e => e.preventDefault()} aria-pressed={field === 'given'}
          className={`shrink-0 rounded-2xl border-2 px-4 py-2 text-right font-bold ${z.disp} bg-white ${ring(field === 'given')}`}>
          {val ? `$${val}` : <span className="text-gray-300">$0</span>}
        </button>
        <NumberPad view={view} fill onKey={keyIn} onEnter={onEnter} />
        <div className={`grid ${giftOnly ? 'grid-cols-1' : 'grid-cols-2'} ${z.gap} shrink-0`}>
          {!giftOnly && <div className="flex flex-col gap-1 min-w-0">
            <span className={lbl}>{t.wk_cashTip}</span>
            <button type="button" onClick={() => setField('tip')} onMouseDown={e => e.preventDefault()} aria-pressed={field === 'tip'}
              className={`${field2} bg-white ${ring(field === 'tip')}`}>
              {tipVal ? `$${tipVal}` : <span className="text-gray-300">$0</span>}
            </button>
          </div>}
          <div className="flex flex-col gap-1 min-w-0" aria-live="polite">
            <span className={lbl}>{t.wk_change}</span>
            <div className={`${field2} ${!h.tipOk ? 'border-red-300 bg-red-50 !justify-start !text-sm !font-semibold text-red-700 leading-tight' : h.change > 0 ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-gray-200 bg-gray-50 text-gray-300'}`}>
              {h.tipOk ? fmt(h.change) : t.wk_tipTooBig}
            </div>
          </div>
        </div>
        <div className={`grid grid-cols-2 ${z.gap} shrink-0`}>
          <button type="button" onClick={() => go('choose')} className={ghost}>{t.wk_back}</button>
          <button type="button" disabled={!canOk} className={`${big} bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}
            onClick={confirm}>
            {t.wk_ok}
          </button>
        </div>
      </div>
    )
  }

  // ── Loyalty credits: type how many to use ────────────────────────────────
  if (step === 'credits') {
    const n = Math.floor(parseFloat(val) || 0)
    const over = n > maxCredits
    const ok = !over && n >= 0 && (val !== '' || credits > 0)
    const apply2 = () => { setCredits(over ? 0 : n); go('choose') }
    return (
      <div className={root}>
        <p className={`text-center ${b.hint} text-gray-600 shrink-0`}>{fill(t.wk_creditsAvail, { n: balance, value: fmt(creditValue) })}</p>
        <h2 className={`text-center ${z.title} font-bold text-gray-900 shrink-0`}>{t.wk_creditsHow}</h2>
        <button type="button" onClick={() => setVal(String(maxCredits))} disabled={!maxCredits}
          className={`${z.btn} shrink-0 rounded-2xl bg-green-50 border-2 border-green-300 font-bold text-green-800 disabled:opacity-40`}>{fill(t.wk_creditsMax, { n: maxCredits, amount: fmt(creditsWorth(maxCredits, creditValue)) })}</button>
        <div className={`shrink-0 rounded-2xl border-2 px-4 py-2 flex items-baseline justify-between gap-3 bg-white ${over ? 'border-red-300' : 'border-gray-200'}`}>
          <span className="text-gray-600 font-semibold">{n > 0 && !over ? `−${fmt(creditsWorth(n, creditValue))}` : ''}</span>
          <span className={`${z.disp} font-bold`}>{val || <span className="text-gray-300">0</span>}</span>
        </div>
        {over && <p className="shrink-0 text-center font-semibold text-red-600">{fill(t.wk_creditsOver, { n: maxCredits })}</p>}
        <NumberPad view={view} fill decimal={false} onKey={k => setVal(v => pressKey(v, k, { decimal: false, maxLen: 5 }))} onEnter={() => { if (ok) apply2() }} />
        <div className={`grid grid-cols-2 ${z.gap} shrink-0`}>
          <button type="button" onClick={() => go('choose')} className={ghost}>{t.wk_back}</button>
          <button type="button" disabled={!ok} onClick={apply2} className={`${big} bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>{n === 0 ? t.wk_creditsNone : t.wk_ok}</button>
        </div>
      </div>
    )
  }

  // ── Split: amount for one method ───────────────────────────────────────────
  if (step === 'amount' && method) {
    const due = dueWith(args, method)
    const amount = Math.min(parseFloat(val) || 0, due)
    return (
      <div className={root}>
        <p className={`text-center ${b.hint} text-gray-600`}>{t.wk_remaining} <span className="font-bold text-gray-900">{fmt(due)}</span></p>
        <h2 className={`text-center ${z.title} font-bold text-gray-900`}>{fill(t.wk_amountFor, { method: methodLabel[method] })}</h2>
        <button type="button" onClick={() => setVal(String(due))} className={`${z.btn} rounded-2xl bg-green-50 border-2 border-green-300 font-bold text-green-800`}>{fmt(due)}</button>
        <div className={`rounded-2xl border-2 border-gray-200 bg-white px-4 py-2 text-right ${z.disp} font-bold`}>{val ? `$${val}` : <span className="text-gray-300">$0</span>}</div>
        <NumberPad view={view} fill onKey={k => setVal(v => pressKey(v, k))} />
        <div className={`grid grid-cols-2 ${z.gap} shrink-0`}>
          <button type="button" onClick={() => go('choose')} className={ghost}>{t.wk_back}</button>
          <button type="button" disabled={!(amount > 0)} onClick={() => needTip({ method, base: amount })} className={`${big} bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>{t.wk_ok}</button>
        </div>
      </div>
    )
  }

  // ── Tip (credit / debit / e-transfer): always typed ────────────────────────
  if (step === 'tip' && pending) {
    return (
      <div className={root}>
        <h2 className={`text-center ${z.title} font-bold text-gray-900 shrink-0`}>{t.wk_tip}</h2>
        <button type="button" onClick={() => apply(pending)} className={`${big} shrink-0 bg-gray-700 text-white hover:bg-gray-800 active:bg-gray-800`}>{t.wk_noTip}</button>
        <div className={`rounded-2xl border-2 border-gray-200 bg-white px-4 py-2 text-right ${z.disp} font-bold shrink-0`}>{val ? `$${val}` : <span className="text-gray-300">$0</span>}</div>
        <NumberPad view={view} fill onKey={k => setVal(v => pressKey(v, k))} onEnter={() => { if (parseFloat(val) > 0) apply({ ...pending, tip: parseFloat(val) }) }} />
        <div className={`grid grid-cols-2 ${z.gap} shrink-0`}>
          <button type="button" onClick={() => { setPending(null); go('choose') }} className={ghost}>{t.wk_back}</button>
          <button type="button" disabled={!(parseFloat(val) > 0)} onClick={() => apply({ ...pending, tip: parseFloat(val) })} className={`${big} bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>{t.wk_ok}</button>
        </div>
      </div>
    )
  }

  // ── Gift card ──────────────────────────────────────────────────────────────
  if (step === 'gift') {
    const due = dueWith(args, 'gift_card')
    const use = gift.card ? Math.min(Number(gift.card.remaining_balance), due) : 0
    return (
      <div className={root}>
        <h2 className={`text-center ${z.title} font-bold text-gray-900`}>{t.wk_giftCode}</h2>
        <div className={`rounded-2xl border-2 border-gray-200 bg-white px-4 py-2 text-center ${z.disp} font-bold tracking-[0.3em]`}>{gift.code || <span className="text-gray-300">——————</span>}</div>
        {gift.msg && <p className={`text-center ${b.hint} font-semibold text-red-600`}>{gift.msg}</p>}
        {gift.card && <p className={`text-center ${b.hint} font-semibold text-green-700`}>{fill(t.wk_giftBalance, { amount: fmt(gift.card.remaining_balance) })}</p>}
        {gift.card
          ? <button type="button" onClick={() => { setGiftNumber(gift.code); apply({ method: 'gift_card', base: use }) }}
              className={`${big} bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>{fill(t.wk_useGift, { amount: fmt(use) })}</button>
          : <>
              <NumberPad view={view} fill decimal={false} onKey={giftKey} onEnter={giftFind} />
              <button type="button" disabled={gift.code.length < 6 || !!gift.looking} onClick={giftFind}
                className={`${big} bg-pink-600 text-white hover:bg-pink-700 active:bg-pink-700`}>{gift.looking ? t.wk_searching : t.wk_giftFind}</button>
            </>}
        <button type="button" onClick={() => go('choose')} className={ghost}>{t.wk_back}</button>
      </div>
    )
  }

  // ── Choose how to pay ──────────────────────────────────────────────────────
  const done = pays.length > 0 && remaining <= 0
  const tiles = [
    ['cash', Banknote], ['credit', CreditCard], ['debit', CreditCard],
    ...(giftNumber || giftOnly ? [] : [['gift_card', Gift]]), ['etransfer', Send],
  ]
  return (
    <div className={`flex flex-col ${z.gap} lg:h-full lg:min-h-0`}>
      <div className={`shrink-0 rounded-3xl bg-white border-2 border-gray-200 ${b.card} flex items-baseline justify-between gap-4 flex-wrap`}>
        <span className={`${b.dueLbl} font-semibold text-gray-600`}>{done ? t.wk_paid : pays.length ? t.wk_remaining : t.wk_amountDue}</span>
        <span className={`${b.due} font-bold text-gray-900`}>{fmt(done ? sale.grandTotal : remaining)}</span>
      </div>

      {(pays.length > 0 || sale.cardFee > 0 || sale.cashDiscount > 0 || creditAmt > 0) && (
        <div className={`rounded-3xl bg-white border-2 border-gray-200 ${b.lines}`}>
          {pays.map((p, i) => (
            <div key={i} className="flex items-center gap-3 py-1">
              <span className="flex-1 font-semibold text-gray-800">{methodLabel[p.method]}{p.method === 'gift_card' && giftNumber ? ` #${giftNumber}` : ''}</span>
              <span>{fmt(p.base)}{p.tip > 0 ? ` + ${fmt(p.tip)} ${t.wk_tips.toLowerCase()}` : ''}</span>
              {!busy && !slipSaved && <button type="button" onClick={() => removePay(i)} aria-label={t.wk_remove} className="w-12 h-12 rounded-xl text-red-600 flex items-center justify-center hover:bg-red-50 active:bg-red-50"><X size={26} /></button>}
            </div>
          ))}
          {creditAmt > 0 && <p className="flex justify-between text-green-700"><span>{fill(t.wk_creditsLine, { n: credits })}</span><span>−{fmt(creditAmt)}</span></p>}
          {sale.cardFee > 0 && <p className="flex justify-between text-gray-500"><span>{t.wk_cardFee}</span><span>+{fmt(sale.cardFee)}</span></p>}
          {sale.cashDiscount > 0 && <p className="flex justify-between text-green-700"><span>{t.wk_cashDiscount}</span><span>−{fmt(sale.cashDiscount)}</span></p>}
          {sale.tips > 0 && <p className="flex justify-between font-bold text-gray-900 border-t border-gray-100 mt-1 pt-1"><span>{t.wk_grandTotal}</span><span>{fmt(sale.grandTotal)}</span></p>}
        </div>
      )}

      {done ? (
        <>
          {change > 0 && <p className={`text-center ${b.note} font-bold text-amber-700`}>{t.wk_changeDue}: {fmt(change)}</p>}
          <button type="button" disabled={busy} onClick={finish} className={`${big} ${b.finish} bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>
            {busy ? t.wk_saving : t.wk_saveSale}
          </button>
        </>
      ) : (
        <>
          {(maxCredits > 0 || credits > 0) && pays.length === 0 && !slipSaved && (
            <button type="button" onClick={() => { setVal(credits ? String(credits) : ''); go('credits') }}
              className="shrink-0 rounded-2xl border-2 border-green-300 bg-green-50 px-4 py-3 flex items-center justify-between gap-3 font-semibold text-green-900 hover:bg-green-100 active:bg-green-100">
              <span className="flex items-center gap-2"><Star size={22} className="shrink-0" />{credits > 0 ? fill(t.wk_creditsUsing, { n: credits, amount: fmt(creditAmt) }) : fill(t.wk_creditsUse, { n: balance })}</span>
              <span className="underline text-sm">{credits > 0 ? t.wk_creditsChange : ''}</span>
            </button>
          )}
          {loyaltyOn && clientId && maxCredits === 0 && credits === 0 && pays.length === 0 && (
            <p className="shrink-0 rounded-2xl border-2 border-gray-200 bg-gray-50 px-4 py-2 flex items-center gap-2 text-gray-500 font-semibold"><Star size={20} className="shrink-0" />{balance > 0 ? t.wk_creditsNoValue : t.wk_creditsNone0}</p>
          )}
          <h2 className={`${b.hint} shrink-0 font-bold text-gray-700`}>{split ? t.wk_splitOn : t.wk_payHow}</h2>
          {/* The method tiles share the height that is left so they all fit without scrolling, but a row is never taller than 12rem (one wide row of tiles must not stretch the whole screen). */}
          <div className={`${b.tileGrid} lg:flex-1 lg:min-h-0 lg:content-start lg:auto-rows-[minmax(0,12rem)]`}>
            {tiles.map(([m, Icon]) => (
              <button key={m} type="button" onClick={() => pick(m)}
                className={`${b.tile} lg:min-h-0! rounded-3xl border-2 border-gray-200 bg-white flex items-center justify-center hover:bg-pink-50 active:bg-pink-50 hover:border-pink-400 active:border-pink-400 select-none`}>
                <Icon size={b.tileIcon} className="text-pink-600 shrink-0" />
                <span className={`${b.tileText} font-bold text-gray-900`}>{methodLabel[m]}</span>
                {m === 'cash' && sale.cashDiscount === 0 && cashDue < remaining && pays.length === 0 && (
                  <span className={`${b.tileSub} font-semibold text-green-700`}>{fill(t.wk_cashPrice, { amount: fmt(cashDue) })}</span>
                )}
              </button>
            ))}
            <button type="button" onClick={() => setSplit(s => !s)} aria-pressed={split}
              className={`${b.tile} lg:min-h-0! rounded-3xl border-2 flex items-center justify-center select-none ${split ? 'border-pink-600 bg-pink-50 ring-4 ring-pink-200' : 'border-dashed border-gray-300 bg-white hover:bg-pink-50 hover:border-pink-400'}`}>
              <Split size={b.tileIcon} className="text-gray-600 shrink-0" />
              <span className={`${b.tileText} font-bold text-gray-900`}>{t.wk_split}</span>
            </button>
          </div>
        </>
      )}
      {err && <p className="text-center text-xl font-semibold text-red-600">{err}</p>}
    </div>
  )
}
