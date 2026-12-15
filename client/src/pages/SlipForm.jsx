import { useState, useMemo, useEffect } from 'react'
import { commissionBasis, commissionBases, commissionOf } from "../utils/commission.mjs"
import { useContactHidden } from '../hooks/useSecurity.js'
import { maskPhone } from '../utils/security.mjs'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import {
  calcSubtotal, calcDiscount, calcTax, calcTotal,
  calcTipsTotal, calcPaymentTotal,
  calcCreditSurcharge, calcCashDiscount, fmt, torontoToday,
  formatPhone, phoneDigits
} from '../utils/calculations.js'
import { Plus, Trash2, Save, AlertCircle } from 'lucide-react'
import SearchableSelect from '../components/SearchableSelect.jsx'
import { utcToSalon, salonNowMinutes } from '../utils/schedule.mjs'
import { quickPricesOf } from '../utils/fairDay.js'
import RebookPrompt from '../components/RebookPrompt.jsx'
import PhoneField from '../components/PhoneField.jsx'
import { isLoyaltyOn } from '../hooks/useLoyalty.js'
import { emailCase, nameCase } from '../utils/textCase.mjs'

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function buildLineFromSlip(li) {
  return {
    _id: li.id,
    techId: li.techId,
    serviceId: li.serviceId,
    price: String(li.price),
    _lockedCommPct: li.techCommissionPct,
  }
}

export default function SlipForm() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const [searchParams] = useSearchParams()
  const appointmentId = isEdit ? null : searchParams.get('appointment')
  const { user, role, techId: userTechId } = useAuth()
  const { t, svcName } = useLanguage()
  const hideContact = useContactHidden()
  const navigate = useNavigate()
  const TODAY = torontoToday()
  const [rebook, setRebook] = useState(null) // "book next visit?" prompt after checkout

  // ── Data loading ──────────────────────────────────────────────────────────
  const [techs,    setTechs]    = useState([])
  const [services, setServices] = useState([])
  const [settings, setSettings] = useState({ tax_rate: 0.13 })
  const [loading,  setLoading]  = useState(true)

  // ── Form state ────────────────────────────────────────────────────────────
  const [selectedClient, setSelectedClient] = useState(null)
  const [clientSearch,   setClientSearch]   = useState('')
  const [newClient,      setNewClient]      = useState({ name: '', phone: '', email: '', notes: '' })
  const [showNewClient,  setShowNewClient]  = useState(false)
  const [lineItems,      setLineItems]      = useState([])
  const [tips,           setTips]           = useState({})
  const [customerTip,    setCustomerTip]    = useState({ amount: '', method: '' })
  const [discountPresets,   setDiscountPresets]   = useState([])
  const [discountPresetId,  setDiscountPresetId]  = useState('')
  const [discount,          setDiscount]          = useState({ amount: '', reason: '', mode: 'fixed' })
  const [payment,        setPayment]        = useState({ cash: '', credit: '', debit: '', gift_card: '', etransfer: '' })
  const [giftCardSales,   setGiftCardSales]   = useState([])
  const [giftCardNumber,  setGiftCardNumber]  = useState('')
  const [showGCModal,     setShowGCModal]     = useState(false)
  const [gcModalInput,    setGcModalInput]    = useState('')
  const [gcSearch,        setGcSearch]        = useState('')   // the number the user pressed Find on (numbers are 6-8 digits, so no lookup while typing)
  const [gcLookupResult,  setGcLookupResult]  = useState(null)
  const [gcLookupLoading, setGcLookupLoading] = useState(false)
  const [notes,          setNotes]          = useState('')
  const [slipDate,       setSlipDate]       = useState(TODAY)
  const [error,            setError]            = useState('')
  const [referralCreditsToUse, setReferralCreditsToUse] = useState(0)
  const [fromAppointment, setFromAppointment] = useState(null)
  // Online promo that came with the booking (already worked out; may not stack with loyalty credits)
  const apptPromo = fromAppointment && Number(fromAppointment.promo_discount) > 0
    ? { name: fromAppointment.promo_name || 'Promo', amount: Number(fromAppointment.promo_discount), stack: fromAppointment.promo_loyalty_stack === true } : null

  useEffect(() => {
    async function load() {
      const [ts, svcs, st, existingSlip, presets, appt] = await Promise.all([
        db.getTechs(),
        db.getServices(),
        db.getSettings(),
        isEdit ? db.getSlip(id) : Promise.resolve(null),
        db.getDiscountPresets(),
        appointmentId ? db.getAppointment(appointmentId).catch(() => null) : Promise.resolve(null),
      ])
      setDiscountPresets(presets)

      const activeTechs    = ts.filter(t => t.is_active)
      const activeServices = svcs.filter(s => s.is_active)

      setTechs(activeTechs)
      setServices(activeServices)
      setSettings(st)

      if (existingSlip) {
        setSlipDate(existingSlip.date ?? TODAY)
        setSelectedClient({ id: existingSlip.clientId, name: existingSlip.clientName })
        setLineItems(existingSlip.line_items?.map(buildLineFromSlip) ?? [])
        const tipMap = {}
        existingSlip.tips?.forEach(t => {
          tipMap[t.techId] = { cash: String(t.cash_tip || ''), card: String(t.card_tip || '') }
        })
        setTips(tipMap)
        setDiscount({
          amount: existingSlip.discount_amount ? String(existingSlip.discount_amount) : '',
          reason: existingSlip.discount_reason ?? '',
        })
        setPayment({
          cash:      String(existingSlip.payment_cash       || ''),
          credit:    String(existingSlip.payment_credit     || ''),
          debit:     String(existingSlip.payment_debit      || ''),
          gift_card: String(existingSlip.payment_gift_card  || ''),
          etransfer: String(existingSlip.payment_etransfer  || ''),
        })
        setGiftCardNumber(existingSlip.gift_card_number ?? '')
        setGiftCardSales(
          (existingSlip.gift_card_sales ?? []).map(g => ({
            _id: uid(), code: g.code, amount: String(g.amount),
          }))
        )
        setNotes(existingSlip.notes ?? '')
      } else if (appt && appt.status !== 'completed' && appt.items.length) {
        // Checkout from the calendar: prefill client + services
        if (appt.client_id) {
          const c = await db.getClientById(appt.client_id)
          setSelectedClient({ id: appt.client_id, name: c?.name ?? appt.customer_name, credits: c?.referral_credits || 0 })
        } else if (appt.customer_name && appt.customer_name !== 'Walk-in') {
          setShowNewClient(true)
          setNewClient({ name: appt.customer_name, phone: appt.customer_phone ?? '', email: appt.customer_email ?? '', notes: '' })
        } else {
          setSelectedClient({ id: null, name: 'Walk-in' })
        }
        setLineItems(appt.items.map(it => ({
          _id: uid(),
          techId: it.tech_id,
          serviceId: it.service_id ?? '',
          price: it.price ? String(it.price) : '',
        })))
        if (appt.customer_notes) setNotes(appt.customer_notes)
        setFromAppointment(appt)
      } else {
        const defaultTechId = role === 'tech' && userTechId ? userTechId : ''
        setLineItems([{ _id: uid(), techId: defaultTechId, serviceId: '', price: '' }])
      }

      setLoading(false)
    }
    load()
  }, [id, isEdit, role, userTechId, appointmentId])

  // ── Client search ─────────────────────────────────────────────────────────
  const [allClients, setAllClients] = useState([])
  useEffect(() => { db.getClients().then(setAllClients) }, [])

  useEffect(() => { setReferralCreditsToUse(0) }, [selectedClient?.id])

  // Look up the gift card when Find is pressed (wrong numbers count toward a short lock, so not on every digit)
  useEffect(() => {
    if (!showGCModal) { setGcLookupResult(null); return }
    if (!/^\d{6,8}$/.test(gcSearch)) { setGcLookupResult(null); return }
    setGcLookupLoading(true)
    db.lookupGiftCard(gcSearch).catch(() => null).then(result => {
      setGcLookupResult(result)
      setGcLookupLoading(false)
    })
  }, [gcSearch, showGCModal])

  const clientResults = useMemo(() => {
    if (!clientSearch.trim()) return []
    const q = clientSearch.toLowerCase()
    return allClients.filter(c =>
      c.name.toLowerCase().includes(q) || (c.phone || '').includes(q)
    ).slice(0, 8)
  }, [clientSearch, allClients])

  // ── Line items ────────────────────────────────────────────────────────────
  function addLine() {
    const defaultTechId = role === 'tech' && userTechId ? userTechId : ''
    setLineItems(prev => [...prev, { _id: uid(), techId: defaultTechId, serviceId: '', price: '' }])
  }
  function removeLine(lid) { setLineItems(prev => prev.filter(l => l._id !== lid)) }
  function updateLine(lid, field, value) {
    setLineItems(prev => prev.map(l => {
      if (l._id !== lid) return l
      if (field === 'serviceId') {
        const svc = services.find(s => s.id === value)
        const autoPrice = svc && svc.price > 0 ? String(svc.price) : ''
        return { ...l, serviceId: value, price: autoPrice }
      }
      if (field === 'techId') {
        return { ...l, techId: value, _lockedCommPct: undefined }
      }
      return { ...l, [field]: value }
    }))
  }

  // ── Gift Card Sales ───────────────────────────────────────────────────────
  function generateGCCode() {
    return String(Math.floor(100000 + Math.random() * 900000))
  }
  function addGiftCardSale() {
    setGiftCardSales(prev => [...prev, { _id: uid(), code: generateGCCode(), amount: '' }])
  }
  function removeGiftCardSale(gcId) {
    setGiftCardSales(prev => prev.filter(g => g._id !== gcId))
  }
  function updateGiftCardSale(gcId, amount) {
    setGiftCardSales(prev => prev.map(g => g._id === gcId ? { ...g, amount } : g))
  }

  // ── Tips ──────────────────────────────────────────────────────────────────
  const uniqueTechIds = [...new Set(lineItems.map(l => l.techId).filter(Boolean))]

  function updateTip(techId, field, value) {
    const customerTotal = parseFloat(customerTip.amount) || 0
    const otherIds = uniqueTechIds.filter(id => id !== techId)

    // Only auto-adjust others when a customer tip total is set, there are other
    // techs, and the field being edited matches the customer tip method (cash/card)
    if (customerTotal <= 0 || otherIds.length === 0 || field !== customerTip.method) {
      setTips(prev => ({ ...prev, [techId]: { ...(prev[techId] || {}), [field]: value } }))
      return
    }

    const newValue  = parseFloat(value) || 0
    const remaining = parseFloat((customerTotal - newValue).toFixed(2))

    // Distribute remaining among other techs by their service value ratio
    const otherValues = {}
    lineItems.forEach(l => {
      if (!l.techId || !otherIds.includes(l.techId)) return
      otherValues[l.techId] = (otherValues[l.techId] || 0) + (parseFloat(l.price) || 0)
    })
    const totalOtherValue = Object.values(otherValues).reduce((s, v) => s + v, 0)

    const newTips = { ...tips, [techId]: { ...(tips[techId] || {}), [field]: value } }
    let distributed = 0

    otherIds.forEach((otherId, i) => {
      const isLast = i === otherIds.length - 1
      let share
      if (totalOtherValue === 0) {
        share = isLast
          ? parseFloat((remaining - distributed).toFixed(2))
          : parseFloat((remaining / otherIds.length).toFixed(2))
      } else {
        share = isLast
          ? parseFloat((remaining - distributed).toFixed(2))
          : parseFloat((((otherValues[otherId] || 0) / totalOtherValue) * remaining).toFixed(2))
      }
      share = Math.max(0, share)
      distributed = parseFloat((distributed + share).toFixed(2))
      newTips[otherId] = { ...(newTips[otherId] || {}), [field]: share > 0 ? String(share) : '' }
    })

    setTips(newTips)
  }

  function applyCustomerTip(amount, method) {
    const total = parseFloat(amount) || 0

    // Build each tech's service value for ratio calculation
    const techValues = {}
    lineItems.forEach(l => {
      if (!l.techId || !uniqueTechIds.includes(l.techId)) return
      techValues[l.techId] = (techValues[l.techId] || 0) + (parseFloat(l.price) || 0)
    })
    const totalValue = Object.values(techValues).reduce((s, v) => s + v, 0)

    const newTips = {}
    let remaining = total

    uniqueTechIds.forEach((techId, i) => {
      const isLast = i === uniqueTechIds.length - 1
      let share
      if (totalValue === 0) {
        // Equal split when no service prices are set
        share = isLast
          ? parseFloat(remaining.toFixed(2))
          : parseFloat((total / uniqueTechIds.length).toFixed(2))
      } else {
        share = isLast
          ? parseFloat(remaining.toFixed(2))
          : parseFloat((((techValues[techId] || 0) / totalValue) * total).toFixed(2))
      }
      remaining = parseFloat((remaining - share).toFixed(2))
      newTips[techId] = {
        cash: method === 'cash' ? (share > 0 ? String(share) : '') : '',
        card: method === 'card' ? (share > 0 ? String(share) : '') : '',
      }
    })

    setTips(newTips)
  }

  // ── Calculations ──────────────────────────────────────────────────────────
  const taxRate        = settings.tax_rate ?? 0.13
  const subtotal       = calcSubtotal(lineItems.map(l => ({ price: l.price })))
  const discountAmt    = discount.mode === 'percent'
    ? parseFloat((subtotal * (parseFloat(discount.amount) || 0) / 100).toFixed(2))
    : calcDiscount(discount.amount)
  const loyaltyOn = isLoyaltyOn(settings)
  const loyaltyCreditValue = parseFloat(settings.loyalty_credit_value) || 0
  const referralDiscountAmt = referralCreditsToUse > 0
    ? parseFloat((referralCreditsToUse * loyaltyCreditValue).toFixed(2))
    : 0
  const promoAmt = apptPromo ? Math.min(apptPromo.amount, Math.max(subtotal - discountAmt, 0)) : 0
  const totalDiscountAmt   = parseFloat((discountAmt + promoAmt + referralDiscountAmt).toFixed(2))
  const taxAmt         = calcTax(subtotal, totalDiscountAmt, taxRate)
  const serviceTotal   = calcTotal(subtotal, totalDiscountAmt, taxAmt)
  const tipsTotal      = calcTipsTotal(tips)
  const creditSurcharge = calcCreditSurcharge(settings, serviceTotal + tipsTotal, payment.credit)
  const cashDiscount    = calcCashDiscount(settings, Math.max(subtotal - totalDiscountAmt, 0), payment)
  const surchargeAmt       = parseFloat((creditSurcharge - cashDiscount).toFixed(2))
  const total              = parseFloat((serviceTotal + surchargeAmt).toFixed(2))
  const giftCardSalesTotal = parseFloat(giftCardSales.reduce((s, g) => s + (parseFloat(g.amount) || 0), 0).toFixed(2))
  const grandTotal         = parseFloat((total + tipsTotal + giftCardSalesTotal).toFixed(2))
  const paymentTotal       = calcPaymentTotal(payment)
  const remaining          = parseFloat((grandTotal - paymentTotal).toFixed(2))

  // Tip mismatch — per-tech fields must sum to customer tip total when one is set
  const customerTipTotal = parseFloat(customerTip.amount) || 0
  const perTechTipSum    = parseFloat(
    uniqueTechIds.reduce((s, id) => s + (parseFloat((tips[id] || {})[customerTip.method]) || 0), 0).toFixed(2)
  )
  const tipMismatch = customerTipTotal > 0 && Math.abs(perTechTipSum - customerTipTotal) > 0.01

  // "What if" totals — always shown when there are services so staff can quote the customer
  const baseTotal    = parseFloat((serviceTotal + tipsTotal).toFixed(2))
  const ifCashPct    = parseFloat(settings.cash_discount_pct)    || 0
  const ifCreditVal  = parseFloat(settings.credit_surcharge_value) || 0
  const ifCreditMode = settings.credit_surcharge_mode ?? 'percent'
  const ifCashTotal   = parseFloat((Math.max(subtotal - totalDiscountAmt, 0) * (1 - ifCashPct / 100) + taxAmt + tipsTotal + giftCardSalesTotal).toFixed(2))
  const ifCreditTotal = parseFloat((baseTotal + (ifCreditMode === 'fixed' ? ifCreditVal : baseTotal * ifCreditVal / 100) + giftCardSalesTotal).toFixed(2))

  // ── Submit ────────────────────────────────────────────────────────────────
  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    const validLines   = lineItems.filter(l => l.techId && l.serviceId)
    const validGCSales = giftCardSales.filter(g => parseFloat(g.amount) > 0)
    if (validLines.length === 0 && validGCSales.length === 0) {
      setError(t.form_errNoService)
      return
    }
    if (parseFloat(payment.gift_card) > 0 && !giftCardNumber) {
      setError(t.form_gcRequired)
      return
    }
    if (customerTipTotal > 0 && !customerTip.method) {
      setError(t.form_errTipMethod)
      return
    }
    if (tipMismatch) {
      setError(`${t.form_tipMismatch} ${fmt(perTechTipSum)} ${t.form_mustEqual} ${fmt(customerTipTotal)}`)
      return
    }
    if (Math.abs(remaining) > 2.00) {
      setError(`${t.form_errPayment} ${remaining > 0 ? fmt(remaining) + ' ' + t.form_errPayShort : fmt(Math.abs(remaining)) + ' ' + t.form_errPayOver}`)
      return
    }

    let clientId   = selectedClient?.id   ?? null
    let clientName = selectedClient?.name ?? 'Walk-in'

    if (!clientId && newClient.name.trim()) {
      const saved = await db.addClient({
        name:  newClient.name.trim(),
        phone: newClient.phone.trim(),
        email: newClient.email.trim(),
        notes: newClient.notes.trim(),
      })
      clientId   = saved.id
      clientName = saved.name
    }

    const builtLines = lineItems
      .filter(l => l.techId && l.serviceId)
      .map(l => {
        const tech        = techs.find(t => t.id === l.techId)
        const svc         = services.find(s => s.id === l.serviceId)
        const commPct     = l._lockedCommPct !== undefined ? l._lockedCommPct : (tech?.commission_pct ?? 0)
        return {
          id:               l._id,
          techId:           l.techId,
          techName:         tech?.name ?? '',
          techCommissionPct: commPct,
          serviceId:        l.serviceId,
          serviceName:      svc?.name ?? '',
          serviceCategory:  svc?.category ?? '',
          price:            parseFloat(l.price) || 0,
          commission_base:  0,
          commission_amount: 0,
          _catalog:         svc?.price,
        }
      })
    {
      const basis = commissionBasis(settings)
      const bases = commissionBases(builtLines.map(l => ({ price: l.price, catalogPrice: l._catalog })), totalDiscountAmt, basis)
      builtLines.forEach((l, i) => { l.commission_base = bases[i]; l.commission_amount = commissionOf(bases[i], l.techCommissionPct); delete l._catalog })
    }

    const builtTips = uniqueTechIds.map(techId => {
      const tech = techs.find(t => t.id === techId)
      const t    = tips[techId] || {}
      return {
        id:       uid(),
        techId,
        techName: tech?.name ?? '',
        cash_tip: parseFloat(t.cash) || 0,
        card_tip: parseFloat(t.card) || 0,
      }
    }).filter(t => t.cash_tip > 0 || t.card_tip > 0)

    const loyaltyThreshold = loyaltyOn ? parseFloat(settings.loyalty_spend_threshold) || 0 : 0
    const creditsEarned = loyaltyThreshold > 0 && clientId ? Math.floor(subtotal / loyaltyThreshold) : 0

    const slipData = {
      date:              slipDate,
      clientId,
      clientName,
      created_by:        user.id,
      status:            'open',
      is_voided:         false,
      discount_amount:   parseFloat((discountAmt + promoAmt).toFixed(2)),
      commission_basis:  commissionBasis(settings),
      discount_reason:   [apptPromo ? `Online promo: ${apptPromo.name}` : null, discount.reason || null].filter(Boolean).join(' · ') || null,
      payment_cash:      parseFloat(payment.cash)       || 0,
      payment_credit:    parseFloat(payment.credit)     || 0,
      payment_debit:     parseFloat(payment.debit)      || 0,
      payment_gift_card: parseFloat(payment.gift_card)  || 0,
      payment_etransfer: parseFloat(payment.etransfer)  || 0,
      gift_card_number:   giftCardNumber || null,
      tax_rate:           taxRate,
      subtotal,
      tax_amount:        taxAmt,
      surcharge_amount:  surchargeAmt,
      total,
      notes:                    notes || null,
      referral_credits_used:    referralCreditsToUse,
      ...(!isEdit ? { loyalty_credits_earned: creditsEarned } : {}),
      referral_discount_amount: referralDiscountAmt,
      gift_card_sales_total:    giftCardSalesTotal,
      line_items:               builtLines,
      tips:                     builtTips,
      gift_card_sales:          validGCSales.map(g => ({ code: g.code, amount: parseFloat(g.amount) })),
    }

    let savedId
    try {
      if (isEdit) {
        await db.updateSlip(id, slipData)
        await db.logSlipEdit({
          slipId:         id,
          slipDate:       slipData.date,
          clientName:     clientName,
          changedBy:      user.id,
          changedByName:  user.email,
        })
        savedId = id
      } else {
        const saved = await db.addSlip(slipData)
        savedId = saved.id
        if (parseFloat(payment.gift_card) > 0 && giftCardNumber) {
          await db.redeemGiftCard(giftCardNumber, parseFloat(payment.gift_card), savedId)
        }
        if (clientId) await db.incrementVisit(clientId)
        if (creditsEarned > 0) await db.awardLoyaltyCredits(clientId, creditsEarned)
        if (clientId) await db.awardReferralForSlip(savedId)
        if (referralCreditsToUse > 0 && clientId) await db.redeemReferralCredits(clientId, referralCreditsToUse)
        if (fromAppointment) {
          await db.completeAppointment(fromAppointment.id, savedId)
          if (clientId && !fromAppointment.client_id) await db.updateAppointment(fromAppointment.id, { client_id: clientId })
        }
      }
    } catch (err) {
      setError(err.message || 'Failed to save — please try again.')
      return
    }

    let afterPath = isEdit ? `/slips/${savedId}` : '/slips'
    if (fromAppointment) {
      const d = fromAppointment.items[0] ? utcToSalon(fromAppointment.items[0].start_at).date : slipDate
      afterPath = d !== TODAY ? `/calendar?date=${d}` : '/calendar'
    }

    if (!isEdit && clientId && builtLines.length > 0) {
      const c = await db.getClientById(clientId).catch(() => null)
      const lines = builtLines.map(l => ({
        serviceId: l.serviceId, serviceName: l.serviceName, techId: l.techId, price: l.price,
        duration: services.find(x => x.id === l.serviceId)?.duration_min ?? 30,
      }))
      const visitLen = Math.max(...lines.map(l => l.duration))
      const startMin = fromAppointment?.items[0]
        ? utcToSalon(fromAppointment.items[0].start_at).minutes
        : Math.max(9 * 60, Math.round((salonNowMinutes() - visitLen) / 15) * 15)
      setRebook({
        afterPath, baseDate: slipDate, startMin, lines,
        client: { mode: 'existing', id: clientId, name: c?.name ?? clientName, phone: c?.phone ?? '', email: c?.email ?? '' },
      })
      return
    }
    navigate(afterPath)
  }

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">{isEdit ? t.form_editEntry : t.form_newEntry}</h1>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">

        {/* ── Date ── */}
        {!isEdit && (
          <section className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{t.form_date}</h2>
            <input
              type="date"
              value={slipDate}
              max={TODAY}
              onChange={e => setSlipDate(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </section>
        )}

        {/* ── Client ── */}
        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{t.form_client}</h2>
          {selectedClient ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between p-3 bg-pink-50 rounded-lg">
                <div>
                  <p className="font-medium text-gray-900">{selectedClient.name}</p>
                  {loyaltyOn && (selectedClient.credits || 0) > 0 && (
                    <p className="text-xs text-green-700 mt-0.5">{selectedClient.credits} {selectedClient.credits !== 1 ? t.form_creditsAvailP : t.form_creditsAvail}</p>
                  )}
                </div>
                <button type="button" onClick={() => { setSelectedClient(null); setReferralCreditsToUse(0) }} className="text-xs text-pink-600 hover:underline">{t.form_change}</button>
              </div>
              {loyaltyOn && !isEdit && (selectedClient.credits || 0) > 0 && !(apptPromo && !apptPromo.stack) && (
                <div className="flex items-center gap-3 p-3 bg-green-50 rounded-lg border border-green-200">
                  <span className="text-sm text-green-800 font-medium">{t.form_redeemCredits}</span>
                  <div className="flex items-center gap-2 ml-auto">
                    <input type="number" inputMode="numeric" min="0" max={selectedClient.credits} step="1" value={referralCreditsToUse || ''} placeholder="0"
                      onFocus={e => e.target.select()}
                      onChange={e => setReferralCreditsToUse(Math.max(0, Math.min(selectedClient.credits, Math.floor(Number(e.target.value) || 0))))}
                      className="w-20 border border-green-300 rounded-lg px-2 py-1 text-sm text-right font-semibold text-green-800 bg-white focus:outline-none focus:ring-2 focus:ring-green-500" />
                    <button type="button" onClick={() => setReferralCreditsToUse(selectedClient.credits)} className="text-xs font-semibold text-green-700 underline">Max</button>
                  </div>
                  {referralCreditsToUse > 0 && (
                    <span className="text-sm text-green-700 font-semibold shrink-0">{fmt(referralCreditsToUse * loyaltyCreditValue)} {t.form_off}</span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="relative">
                <input
                  type="text"
                  placeholder={t.form_searchClient}
                  value={clientSearch}
                  onChange={e => setClientSearch(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
                {clientResults.length > 0 && (
                  <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden">
                    {clientResults.map(c => (
                      <button
                        key={c.id}
                        type="button"
                        className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 flex justify-between"
                        onClick={() => { setSelectedClient({ id: c.id, name: c.name, credits: c.referral_credits || 0 }); setClientSearch('') }}
                      >
                        <span className="font-medium">{c.name}</span>
                        {c.phone && <span className="text-gray-400">{hideContact ? maskPhone(c.phone) : formatPhone(c.phone)}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button type="button" onClick={() => { setShowNewClient(true); setNewClient(c => ({ ...c, name: clientSearch.trim() || c.name })) }} className="text-pink-600 hover:underline">{t.form_newClient}</button>
                <span className="text-gray-300">|</span>
                <button type="button" onClick={() => { setSelectedClient({ id: null, name: 'Walk-in' }); setClientSearch('') }} className="text-gray-500 hover:underline">{t.form_walkIn}</button>
              </div>
              {showNewClient && (
                <div className="flex flex-col gap-2 p-3 bg-gray-50 rounded-lg border border-gray-200">
                  <input
                    type="text"
                    placeholder={t.form_namePlaceholder}
                    value={newClient.name}
                    onChange={e => setNewClient(c => ({ ...c, name: nameCase(e.target.value) }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                  <PhoneField
                    value={newClient.phone}
                    onChange={v => setNewClient(c => ({ ...c, phone: v }))}
                    className="w-full border border-gray-300 rounded-lg text-sm bg-white"
                  />
                  <input
                    type="email"
                    placeholder={t.form_emailPlaceholder}
                    value={newClient.email}
                    onChange={e => setNewClient(c => ({ ...c, email: emailCase(e.target.value) }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                  <input
                    type="text"
                    placeholder={t.form_notesPlaceholder}
                    value={newClient.notes}
                    onChange={e => setNewClient(c => ({ ...c, notes: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                </div>
              )}
            </div>
          )}
        </section>

        {/* ── Services ── */}
        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{t.form_services}</h2>
          <div className="flex flex-col gap-3">
            {lineItems.map(line => (
              <div key={line._id} className="flex gap-2 items-start">
                <div className="flex-1 flex gap-2 min-w-0">
                  <SearchableSelect
                    value={line.serviceId}
                    onChange={val => updateLine(line._id, 'serviceId', val)}
                    options={services.map(s => ({ id: s.id, label: `${svcName(s)} — ${s.price > 0 ? fmt(s.price) : 'Custom'}` }))}
                    placeholder={t.form_servicePlaceholder}
                    className="flex-[3] min-w-0"
                  />
                  <SearchableSelect
                    value={line.techId}
                    onChange={val => updateLine(line._id, 'techId', val)}
                    options={techs.map(t => ({ id: t.id, label: t.name }))}
                    placeholder={t.form_techPlaceholder}
                    className="flex-[1.5] min-w-0"
                  />
                  <input
                    type="number" step="0.01" min="0" placeholder="$"
                    value={line.price}
                    onChange={e => updateLine(line._id, 'price', e.target.value)}
                    className="w-20 shrink-0 border border-gray-300 rounded-lg px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                </div>
                {lineItems.length > 1 && (
                  <button type="button" onClick={() => removeLine(line._id)} className="mt-0.5 p-2 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50">
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            )).flatMap((row, i) => {
              const line = lineItems[i]
              const svc = services.find(x => x.id === line.serviceId)
              const quick = svc && !(svc.price > 0) ? quickPricesOf(svc) : []
              if (!quick.length) return [row]
              return [row, (
                <div key={`qp-${line._id}`} className="flex flex-wrap gap-1.5 -mt-1.5 pl-1">
                  {quick.map(p => (
                    <button key={p} type="button" onClick={() => updateLine(line._id, 'price', String(p))}
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${Number(line.price) === p ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-pink-400'}`}>
                      ${p % 1 ? p.toFixed(2) : p}
                    </button>
                  ))}
                </div>
              )]
            })}
            <button type="button" onClick={addLine} className="flex items-center gap-1.5 text-sm text-pink-600 hover:text-pink-800 mt-1">
              <Plus size={15} /> {t.form_addServiceLine}
            </button>
          </div>
        </section>

        {/* ── Discount ── */}
        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{t.form_discount}</h2>
          {discountPresets.length > 0 && (
            <SearchableSelect
              value={discountPresetId}
              onChange={id => {
                if (id === '__clear__') {
                  setDiscount({ mode: 'fixed', amount: '', reason: '' })
                  setDiscountPresetId('')
                } else {
                  const preset = discountPresets.find(p => p.id === id)
                  if (preset) {
                    setDiscount({ mode: preset.mode, amount: String(preset.value), reason: preset.name })
                    setDiscountPresetId(id)
                  }
                }
              }}
              options={[
                { id: '__clear__', label: t.form_noDiscount },
                ...discountPresets.map(p => ({
                  id: p.id,
                  label: `${p.name} — ${p.mode === 'percent' ? `${parseFloat(p.value)}%` : `$${parseFloat(p.value).toFixed(2)}`} off`,
                })),
              ]}
              placeholder={t.form_quickDiscount}
              className="w-full mb-2"
            />
          )}
          <div className="flex gap-2">
            <div className="flex rounded-lg overflow-hidden border border-gray-300 shrink-0">
              {[['fixed', '$'], ['percent', '%']].map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDiscount(d => ({ ...d, mode: m, amount: '' }))}
                  className={`px-3 py-2 text-sm font-medium transition-colors ${
                    discount.mode === m ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="number" step="0.01" min="0"
              max={discount.mode === 'percent' ? 100 : undefined}
              placeholder={discount.mode === 'percent' ? 'e.g. 10' : '0.00'}
              value={discount.amount}
              onChange={e => setDiscount(d => ({ ...d, amount: e.target.value }))}
              className="w-28 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
            <input type="text" placeholder={t.form_discountReason}
              value={discount.reason}
              onChange={e => setDiscount(d => ({ ...d, reason: e.target.value }))}
              className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>
        </section>

        {/* ── Gift Card Sales ── */}
        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t.form_gcSalesSection}</h2>
            {!isEdit && (
              <button type="button" onClick={addGiftCardSale} className="text-xs text-pink-600 hover:underline">{t.form_gcAddBtn}</button>
            )}
          </div>
          {giftCardSales.length === 0 ? (
            <p className="text-xs text-gray-400">—</p>
          ) : (
            <div className="flex flex-col gap-2">
              {giftCardSales.map(gc => (
                <div key={gc._id} className="flex items-center gap-2">
                  {settings.gift_cards_enabled === 'true' && !isEdit
                    ? <span className="text-xs font-semibold text-purple-700 w-28 shrink-0">{t.form_gcAutoNumber}</span>
                    : <span className="text-sm font-mono font-bold text-purple-700 w-20 shrink-0">#{gc.code}</span>}
                  {isEdit ? (
                    <span className="flex-1 text-sm text-gray-700">{fmt(parseFloat(gc.amount) || 0)}</span>
                  ) : (
                    <input
                      type="number" step="0.01" min="0.01" placeholder="0.00"
                      value={gc.amount}
                      onChange={e => updateGiftCardSale(gc._id, e.target.value)}
                      className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                    />
                  )}
                  {!isEdit && (
                    <button type="button" onClick={() => removeGiftCardSale(gc._id)} className="p-2 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50">
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ── Summary ── */}
        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{t.form_summary}</h2>
          <div className="flex flex-col gap-1.5 text-sm">
            {[
              [t.form_subtotal, fmt(subtotal), ''],
              promoAmt > 0 ? [`Online promo: ${apptPromo.name}`, `-${fmt(promoAmt)}`, 'text-green-700'] : null,
              discountAmt > 0 ? [t.form_discountLabel, `-${fmt(discountAmt)}`, 'text-green-700'] : null,
              referralDiscountAmt > 0 ? [`${t.form_loyalty} (${referralCreditsToUse} ${referralCreditsToUse !== 1 ? t.form_credits : t.form_credit})`, `-${fmt(referralDiscountAmt)}`, 'text-green-700'] : null,
              [`${t.form_tax} (${(taxRate * 100).toFixed(0)}%)`, fmt(taxAmt), ''],
              creditSurcharge > 0 ? [t.form_creditCardFee, `+${fmt(creditSurcharge)}`, 'text-orange-600'] : null,
              cashDiscount    > 0 ? [t.form_cashDiscount,  `-${fmt(cashDiscount)}`,    'text-green-700'] : null,
              tipsTotal > 0 ? [t.form_tipsTotal, fmt(tipsTotal), ''] : null,
              giftCardSalesTotal > 0 ? [t.form_gcSalesTotal, fmt(giftCardSalesTotal), 'text-purple-700'] : null,
            ].filter(Boolean).map(([label, value, cls]) => (
              <div key={label} className={`flex justify-between ${cls}`}>
                <span className="text-gray-500">{label}</span>
                <span>{value}</span>
              </div>
            ))}
            <div className="flex justify-between font-bold text-pink-700 text-base border-t border-gray-100 pt-2 mt-1">
              <span>{t.form_grandTotal}</span>
              <span>{fmt(grandTotal)}</span>
            </div>
            {subtotal > 0 && ifCashPct > 0 && (
              <div className="flex flex-col gap-1 border-t border-gray-100 pt-2 mt-1">
                <div className="flex justify-between text-base font-bold text-green-700">
                  <span>{t.form_ifCash} ({ifCashPct}%)</span>
                  <span>{fmt(ifCashTotal)}</span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ── Payment ── */}
        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{t.form_payment}</h2>
          <div className="grid grid-cols-2 gap-3 mb-3">
            {[['cash', t.form_cash], ['credit', t.form_creditPay], ['debit', t.form_debit], ['etransfer', t.form_eTransfer]].map(([key, label]) => (
              <div key={key}>
                <label className="block text-xs text-gray-500 mb-1">{label}</label>
                <input
                  type="number" step="0.01" min="0" placeholder="0.00"
                  value={payment[key]}
                  onChange={e => setPayment(p => ({ ...p, [key]: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
              </div>
            ))}
            <div>
              <label className="block text-xs text-gray-500 mb-1">{t.form_giftCard}</label>
              <input
                type="number" step="0.01" min="0" placeholder="0.00"
                value={payment.gift_card}
                onChange={e => {
                  const val = e.target.value
                  setPayment(p => ({ ...p, gift_card: val }))
                  if (!((parseFloat(val) || 0) > 0)) setGiftCardNumber('')
                }}
                onBlur={e => {
                  if ((parseFloat(e.target.value) || 0) > 0) {
                    setGcModalInput(giftCardNumber)
                    setGcLookupResult(null)
                    setShowGCModal(true)
                  }
                }}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
              {giftCardNumber && (
                <p className="text-xs text-purple-700 mt-1 flex items-center gap-1">
                  <span className="truncate">#{giftCardNumber}</span>
                  <button type="button" onClick={() => { setGcModalInput(giftCardNumber); setShowGCModal(true) }} className="underline shrink-0">edit</button>
                </p>
              )}
            </div>
          </div>
          <div className={`flex justify-between text-sm font-semibold p-3 rounded-lg ${
            remaining <= 0          ? 'bg-green-50 text-green-700' :
            remaining <= 2.00       ? 'bg-yellow-50 text-yellow-700' :
                                      'bg-red-50 text-red-700'
          }`}>
            <span>{remaining < 0 ? t.form_change : t.form_remaining}</span>
            <span>{remaining < 0 ? fmt(Math.abs(remaining)) : fmt(remaining)}</span>
          </div>
          {(() => {
            const creditAmt  = parseFloat(payment.credit) || 0
            const surchargeRate = parseFloat(settings?.credit_surcharge_value) || 0
            const surchargeMode = settings?.credit_surcharge_mode ?? 'percent'
            if (remaining >= 0 || creditAmt <= 0 || surchargeRate <= 0 || surchargeMode !== 'percent') return null
            const netTip = parseFloat((Math.abs(remaining) * (1 - surchargeRate / 100)).toFixed(2))
            return (
              <p className="text-xs text-blue-600 text-right px-1 mt-1">
                {t.form_cloverTip} <span className="font-semibold">{fmt(netTip)}</span>
              </p>
            )
          })()}
        </section>

        {/* ── Tips ── */}
        {uniqueTechIds.length > 0 && (
          <section className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{t.form_tips}</h2>
            <div className="flex flex-col gap-4">

              {/* Customer total tip — auto-splits by service ratio */}
              <div className="flex items-center gap-2 pb-3 border-b border-gray-100">
                <span className="text-sm font-medium text-gray-700 w-20 shrink-0">{t.form_customer}</span>
                <input
                  type="number" step="0.01" min="0" placeholder={t.form_totalTip}
                  value={customerTip.amount}
                  onChange={e => {
                    const amount = e.target.value
                    setCustomerTip(t => ({ ...t, amount }))
                    applyCustomerTip(amount, customerTip.method)
                  }}
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
                <div className={`flex rounded-lg overflow-hidden border shrink-0 ${customerTipTotal > 0 && !customerTip.method ? 'border-red-400' : 'border-gray-300'}`}>
                  {[['cash', t.form_cash], ['card', t.form_creditPay]].map(([m, label]) => (
                    <button
                      key={m} type="button"
                      onClick={() => {
                        setCustomerTip(t => ({ ...t, method: m }))
                        if (customerTip.amount) applyCustomerTip(customerTip.amount, m)
                      }}
                      className={`px-3 py-2 text-xs font-medium transition-colors ${
                        customerTip.method === m ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Per-tech fields — auto-filled but fully editable */}
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-3 text-xs text-gray-400 font-medium px-0.5">
                  <span className="w-20">{t.form_tech}</span>
                  <span>{t.form_cashTip}</span>
                  <span>{t.form_cardTip}</span>
                </div>
                {uniqueTechIds.map(techId => {
                  const tech = techs.find(t => t.id === techId)
                  const tip  = tips[techId] || { cash: '', card: '' }
                  return (
                    <div key={techId} className="flex items-center gap-3">
                      <span className="text-sm font-medium text-gray-700 w-20 shrink-0">{tech?.name}</span>
                      <input type="number" step="0.01" min="0" placeholder="0.00"
                        value={tip.cash}
                        onChange={e => updateTip(techId, 'cash', e.target.value)}
                        className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                      />
                      <input type="number" step="0.01" min="0" placeholder="0.00"
                        value={tip.card}
                        onChange={e => updateTip(techId, 'card', e.target.value)}
                        className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                      />
                    </div>
                  )
                })}
              </div>

              {tipMismatch && (
                <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2">
                  {t.form_tipMismatch} {fmt(perTechTipSum)} — {t.form_mustEqual} {fmt(customerTipTotal)}
                </p>
              )}
            </div>
          </section>
        )}

        {/* ── Notes ── */}
        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{t.form_notesSec}</h2>
          <textarea rows={2} placeholder={t.form_notesHint}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 resize-none"
          />
        </section>

        {error && (
          <div className="flex items-center gap-2 p-3 bg-red-50 text-red-700 rounded-lg text-sm">
            <AlertCircle size={16} /> {error}
          </div>
        )}

        <div className="flex gap-3 pb-6">
          <button type="button" onClick={() => navigate(-1)} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2.5 text-sm font-medium hover:bg-gray-50">
            {t.form_cancelBtn}
          </button>
          <button type="submit" className="flex-1 flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700">
            <Save size={16} /> {t.form_saveSlip}
          </button>
        </div>
      </form>

      {/* ── Gift Card Redemption Modal ── */}
      {showGCModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
          onClick={() => setShowGCModal(false)}
        >
          <div
            className="bg-white rounded-xl p-6 w-80 shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="font-semibold text-gray-900 mb-1">{t.form_gcTitle}</h3>
            <p className="text-xs text-gray-500 mb-3">{t.form_gcDesc}</p>
            <input
              type="text"
              autoFocus
              maxLength={8}
              placeholder={t.form_gcPlaceholder}
              value={gcModalInput}
              onChange={e => { setGcModalInput(e.target.value.replace(/\D/g, '').slice(0, 8)); setGcSearch('') }}
              onKeyDown={e => {
                if (e.key !== 'Enter') return
                if (gcLookupResult && gcSearch === gcModalInput) { setGiftCardNumber(gcModalInput); setShowGCModal(false) }
                else if (gcModalInput.length >= 6) setGcSearch(gcModalInput)
              }}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
            <button type="button" disabled={gcModalInput.length < 6} onClick={() => setGcSearch(gcModalInput)}
              className="w-full mb-2 border border-pink-300 text-pink-700 rounded-lg py-2 text-sm font-medium hover:bg-pink-50 disabled:opacity-40">{t.form_gcFind}</button>
            {gcLookupLoading && (
              <p className="text-xs text-gray-400 mb-3">{t.loading}</p>
            )}
            {!gcLookupLoading && gcSearch === gcModalInput && gcSearch.length >= 6 && gcLookupResult && (
              <div className="mb-3">
                <p className="text-xs text-green-700 font-medium">
                  {t.form_gcBalanceLabel}: {fmt(gcLookupResult.remaining_balance)}
                </p>
                {parseFloat(payment.gift_card) > gcLookupResult.remaining_balance && (
                  <p className="text-xs text-red-600 mt-0.5">{t.form_gcInsufficientBal}</p>
                )}
              </div>
            )}
            {!gcLookupLoading && gcSearch === gcModalInput && gcSearch.length >= 6 && !gcLookupResult && (
              <p className="text-xs text-red-600 mb-3">{t.form_gcNotFound}</p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowGCModal(false)}
                className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50"
              >
                {t.form_gcSkip}
              </button>
              <button
                type="button"
                disabled={!gcLookupResult}
                onClick={() => { setGiftCardNumber(gcModalInput); setShowGCModal(false) }}
                className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50"
              >
                {t.save}
              </button>
            </div>
          </div>
        </div>
      )}
      {rebook && (
        <RebookPrompt
          t={t}
          name={rebook.client.name}
          baseDate={rebook.baseDate}
          onSkip={() => navigate(rebook.afterPath)}
          onPick={date => navigate(`/calendar?date=${date}`, {
            state: { rebook: { date, startMin: rebook.startMin, client: rebook.client, lines: rebook.lines } },
          })}
        />
      )}
    </div>
  )
}
