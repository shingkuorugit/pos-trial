import { useState, useEffect } from 'react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fmt } from '../utils/calculations.js'
import { Gift } from 'lucide-react'
import { Link } from 'react-router-dom'
import { isLoyaltyOn } from '../hooks/useLoyalty.js'
import { useAuth } from '../context/AuthContext'
import { ClientTabs } from '../components/SectionTabs.jsx'
import AddCredits from '../components/AddCredits.jsx'

export default function Loyalty() {
  const [data,     setData]     = useState(null)
  const [settings, setSettings] = useState({})
  const [loading,  setLoading]  = useState(true)
  const { t } = useLanguage()
  const { role } = useAuth()

  useEffect(() => {
    Promise.all([db.getReferralData(), db.getSettings()]).then(([d, s]) => {
      setData(d)
      setSettings(s)
      setLoading(false)
    })
  }, [])

  if (loading) return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>

  if (!isLoyaltyOn(settings)) {
    return (
      <div className="max-w-md mx-auto text-center py-16">
        <Gift size={32} className="mx-auto text-gray-300 mb-3" />
        <p className="font-semibold text-gray-800">The loyalty program is off</p>
        <p className="text-sm text-gray-500 mt-1">
          {role === 'owner'
            ? <>Turn it on in <Link to="/admin/loyalty" className="text-pink-600 underline">Settings → Loyalty</Link>.</>
            : 'Ask the owner to turn it on.'}
        </p>
      </div>
    )
  }

  const { creditClients, activity, totalCredits, totalEarned, totalDiscounts } = data
  const creditValue = parseFloat(settings.loyalty_credit_value) || 0

  return (
    <div className="max-w-3xl mx-auto">
      <ClientTabs />
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t.loyalty_title}</h1>
        <p className="text-sm text-gray-500 mt-0.5">{t.loyalty_subtitle}</p>
      </div>

      {role === 'owner' && <AddCredits onAdded={() => db.getReferralData().then(setData)} />}

      {/* Stats strip */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.loyalty_outstanding}</p>
          <p className="text-2xl font-bold text-gray-900">{totalCredits}</p>
          <p className="text-xs text-gray-400 mt-0.5">{creditClients.length} {creditClients.length !== 1 ? t.loyalty_clients : t.loyalty_client}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.loyalty_earnedAll}</p>
          <p className="text-2xl font-bold text-pink-700">{totalEarned}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.loyalty_discounts}</p>
          <p className="text-2xl font-bold text-green-700">{fmt(totalDiscounts)}</p>
        </div>
      </div>

      {/* Clients with credits */}
      <div className="mb-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-3">{t.loyalty_withCredits}</h2>
        {creditClients.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
            <Gift className="mx-auto mb-3 text-gray-300" size={36} />
            <p className="text-sm text-gray-400">{t.loyalty_noCredits}</p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="grid grid-cols-3 text-xs font-semibold text-gray-500 uppercase px-5 py-3 border-b border-gray-100 bg-gray-50">
              <span className="col-span-2">{t.loyalty_clientCol}</span>
              <span className="text-right">{t.loyalty_creditsCol}</span>
            </div>
            {creditClients.map(c => (
              <div key={c.id} className="grid grid-cols-3 items-center px-5 py-3 border-b border-gray-100 last:border-0">
                <div className="col-span-2">
                  <p className="text-sm font-medium text-gray-900">{c.name}</p>
                  {creditValue > 0 && (
                    <p className="text-xs text-green-700">{fmt(c.referral_credits * creditValue)} {t.loyalty_offAvail}</p>
                  )}
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-green-100 text-green-800 font-bold text-sm">
                    {c.referral_credits}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Activity feed */}
      <div>
        <h2 className="text-sm font-semibold text-gray-700 mb-3">{t.loyalty_recentActivity}</h2>
        {activity.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
            <p className="text-sm text-gray-400">{t.loyalty_noActivity}</p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            {activity.map(s => {
              const isEarn   = (s.loyalty_credits_earned || 0) > 0
              const isRedeem = (s.referral_credits_used  || 0) > 0
              return (
                <div key={s.id} className="flex items-start gap-3 px-5 py-3 border-b border-gray-100 last:border-0">
                  <div className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${isEarn ? 'bg-green-400' : 'bg-purple-400'}`} />
                  <div className="flex-1 min-w-0 text-sm text-gray-800">
                    {isEarn && (
                      <p>
                        <span className="font-medium">{s.client_name || 'Client'}</span>
                        {` ${t.loyalty_earned} ${s.loyalty_credits_earned} ${s.loyalty_credits_earned !== 1 ? t.loyalty_credits : t.loyalty_credit}`}
                      </p>
                    )}
                    {isRedeem && (
                      <p className={isEarn ? 'mt-0.5' : ''}>
                        <span className="font-medium">{s.client_name || 'Client'}</span>
                        {` ${t.loyalty_redeemed} ${s.referral_credits_used} ${s.referral_credits_used !== 1 ? t.loyalty_credits : t.loyalty_credit} `}
                        <span className="text-green-700 font-medium">({fmt(s.referral_discount_amount)} {t.loyalty_off})</span>
                      </p>
                    )}
                  </div>
                  <span className="text-xs text-gray-400 shrink-0">{s.date}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
