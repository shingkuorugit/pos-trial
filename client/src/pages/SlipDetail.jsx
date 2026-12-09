import { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { fmt } from '../utils/calculations.js'
import { isFrontDesk } from '../utils/roles.js'
import { useRecentPassword } from '../hooks/useRecentPassword.jsx'
import { Edit2, AlertTriangle, ArrowLeft, X } from 'lucide-react'

export default function SlipDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { role } = useAuth()
  const { t } = useLanguage()
  const isOwner   = role === 'owner'
  const isManager = isFrontDesk(role)

  // The owner re-enters their password to void a sale, unless they did in the last 2 minutes.
  const { ask, modal: pwModal } = useRecentPassword(2 * 60 * 1000)
  const [slip,       setSlip]       = useState(null)
  const [isClosed,   setIsClosed]   = useState(false)
  const [loading,    setLoading]    = useState(true)
  const [voidModal,  setVoidModal]  = useState(false)
  const [voidReason, setVoidReason] = useState('')
  const [voiding,    setVoiding]    = useState(false)

  useEffect(() => {
    async function load() {
      const data = await db.getSlip(id)
      setSlip(data)
      if (data?.date) {
        const closeRecord = await db.getClose(data.date)
        setIsClosed(!!closeRecord)
      }
      setLoading(false)
    }
    load()
  }, [id])

  async function handleVoid(e) {
    e.preventDefault()
    setVoiding(true)
    await db.voidSlip(id, voidReason.trim() || null)
    setSlip(await db.getSlip(id))
    setVoidModal(false)
    setVoidReason('')
    setVoiding(false)
  }

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  if (!slip) {
    return (
      <div className="text-center py-16">
        <p className="text-gray-500 mb-4">{t.detail_notFound}</p>
        <Link to="/slips" className="text-pink-600 text-sm hover:underline">{t.detail_backToSlips}</Link>
      </div>
    )
  }

  // Group line items by tech
  const byTech = {}
  slip.line_items?.forEach(li => {
    if (!byTech[li.techId]) byTech[li.techId] = { name: li.techName, pct: li.techCommissionPct, items: [], commission: 0 }
    byTech[li.techId].items.push(li)
    byTech[li.techId].commission += li.commission_amount || 0
  })

  const tipsTotal = slip.tips?.reduce((s, t) => s + (t.cash_tip || 0) + (t.card_tip || 0), 0) || 0

  return (
    <div className="max-w-2xl mx-auto">
      {pwModal}
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => navigate('/slips')} className="p-2 hover:bg-gray-100 rounded-lg">
          <ArrowLeft size={18} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2 flex-wrap">
            {slip.clientName || 'Walk-in'}
            {slip.is_voided && (
              <span className="text-sm font-normal bg-red-100 text-red-700 px-2 py-0.5 rounded-full">Voided</span>
            )}
          </h1>
          <p className="text-sm text-gray-500">{slip.date}</p>
          {slip.collected_by_name && <p className="text-xs text-gray-500">{t.wk_collectedBy}: <span className="font-medium text-gray-700">{slip.collected_by_name}</span></p>}
        </div>
        {!slip.is_voided && isManager && (
          <div className="flex gap-2 shrink-0">
            {(isOwner || !isClosed) ? (
              <Link
                to={`/slips/${id}/edit`}
                className="flex items-center gap-1.5 border border-gray-300 text-gray-700 px-3 py-1.5 rounded-lg text-sm hover:bg-gray-50"
              >
                <Edit2 size={14} /> {t.edit}
              </Link>
            ) : (
              <span className="text-xs text-gray-400 self-center">{t.detail_dayClosed}</span>
            )}
            <button
              onClick={() => (isOwner ? ask(() => setVoidModal(true), { hint: t.sd_voidPwHint }) : setVoidModal(true))}
              className="flex items-center gap-1.5 border border-red-300 text-red-700 px-3 py-1.5 rounded-lg text-sm hover:bg-red-50"
            >
              <AlertTriangle size={14} /> {t.detail_void}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-5">
        {Object.entries(byTech).map(([techId, data]) => (
          <div key={techId} className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-800 mb-3">{data.name}</h2>
            <div className="flex flex-col gap-2 mb-3">
              {data.items.map(li => (
                <div key={li.id} className="flex justify-between text-sm">
                  <span className="text-gray-700">{li.serviceName}</span>
                  <span className="text-gray-900">{fmt(li.price)}</span>
                </div>
              ))}
            </div>
          </div>
        ))}

        {slip.tips?.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-800 mb-3">{t.detail_tips}</h2>
            {slip.tips.map(t => (
              <div key={t.id} className="flex justify-between text-sm mb-1.5">
                <span className="text-gray-700">{t.techName}</span>
                <span className="text-gray-600">
                  {t.cash_tip > 0 && `Cash ${fmt(t.cash_tip)}`}
                  {t.cash_tip > 0 && t.card_tip > 0 && ' · '}
                  {t.card_tip > 0 && `Card ${fmt(t.card_tip)}`}
                </span>
              </div>
            ))}
            <div className="border-t border-gray-100 mt-2 pt-2 flex justify-between text-sm font-medium">
              <span>{t.detail_tipsTotal}</span>
              <span>{fmt(tipsTotal)}</span>
            </div>
          </div>
        )}

        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-800 mb-3">{t.detail_summary}</h2>
          <div className="flex flex-col gap-1.5 text-sm">
            <div className="flex justify-between"><span className="text-gray-500">{t.detail_subtotal}</span><span>{fmt(slip.subtotal)}</span></div>
            {slip.discount_amount > 0 && (
              <div className="flex justify-between text-green-700">
                <span>{t.detail_discount}{slip.discount_reason ? ` (${slip.discount_reason})` : ''}</span>
                <span>-{fmt(slip.discount_amount)}</span>
              </div>
            )}
            <div className="flex justify-between"><span className="text-gray-500">{t.detail_tax} ({(slip.tax_rate * 100).toFixed(0)}%)</span><span>{fmt(slip.tax_amount)}</span></div>
            {slip.surcharge_amount > 0 && (
              <div className="flex justify-between text-orange-600">
                <span>{t.detail_cardSurcharge}</span><span>+{fmt(slip.surcharge_amount)}</span>
              </div>
            )}
            {slip.surcharge_amount < 0 && (
              <div className="flex justify-between text-green-700">
                <span>{t.detail_cashDiscount}</span><span>{fmt(slip.surcharge_amount)}</span>
              </div>
            )}
            <div className="flex justify-between font-semibold border-t border-gray-100 pt-1.5 mt-1">
              <span>{t.detail_total}</span><span>{fmt(slip.total)}</span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-800 mb-3">{t.detail_payment}</h2>
          <div className="flex flex-col gap-1.5 text-sm">
            {[[t.detail_cash, slip.payment_cash], [t.detail_credit, slip.payment_credit], [t.detail_debit, slip.payment_debit], [t.detail_giftCard, slip.payment_gift_card], [t.detail_eTransfer, slip.payment_etransfer]]
              .filter(([, v]) => (v || 0) > 0)
              .map(([label, value]) => (
                <div key={label} className="flex justify-between">
                  <span className="text-gray-500">{label}</span>
                  <span>{fmt(value)}</span>
                </div>
              ))}
          </div>
        </div>

        {slip.notes && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-800 mb-2">{t.detail_notes}</h2>
            <p className="text-sm text-gray-600">{slip.notes}</p>
          </div>
        )}

        {((slip.loyalty_credits_earned || 0) > 0 || (slip.referral_credits_used || 0) > 0) && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-800 mb-2">{t.detail_loyalty}</h2>
            <div className="flex flex-col gap-1 text-sm">
              {(slip.loyalty_credits_earned || 0) > 0 && (
                <p className="text-gray-600">{t.detail_earnedCredits} {slip.loyalty_credits_earned} {slip.loyalty_credits_earned !== 1 ? t.detail_loyaltyCredits : t.detail_loyaltyCredit}</p>
              )}
              {(slip.referral_credits_used || 0) > 0 && (
                <p className="text-gray-600">{slip.referral_credits_used} {slip.referral_credits_used !== 1 ? t.detail_creditsUsedP : t.detail_creditsUsed} ({fmt(slip.referral_discount_amount)} {t.loyalty_off})</p>
              )}
            </div>
          </div>
        )}

        {slip.is_voided && slip.void_reason && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-5">
            <h2 className="font-semibold text-red-700 mb-1">{t.detail_voidReason}</h2>
            <p className="text-sm text-red-600">{slip.void_reason}</p>
          </div>
        )}
      </div>

      {voidModal && (
        <div className="fixed inset-0 bg-black/30 z-40 flex items-center justify-center p-4" onClick={() => setVoidModal(false)}>
          <div className="bg-white rounded-2xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900">{t.detail_voidTitle}</h2>
              <button onClick={() => setVoidModal(false)} className="p-1.5 hover:bg-gray-100 rounded-lg"><X size={18} /></button>
            </div>
            <p className="text-sm text-gray-500 mb-4">{t.detail_voidWarning}</p>
            <form onSubmit={handleVoid}>
              <input
                type="text"
                placeholder={t.detail_voidReason2}
                value={voidReason}
                onChange={e => setVoidReason(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-red-400"
                autoFocus
              />
              <div className="flex gap-2">
                <button type="button" onClick={() => setVoidModal(false)} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.cancel}</button>
                <button type="submit" disabled={voiding} className="flex-1 bg-red-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-red-700 disabled:opacity-50">
                  {voiding ? t.detail_voiding : t.detail_voidConfirm}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
