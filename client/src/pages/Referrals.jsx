import { useState, useEffect } from 'react'
import { db } from '../lib/db.js'
import { fmt } from '../utils/calculations.js'
import { Gift } from 'lucide-react'

export default function Loyalty() {
  const [data,     setData]     = useState(null)
  const [settings, setSettings] = useState({})
  const [loading,  setLoading]  = useState(true)

  useEffect(() => {
    Promise.all([db.getReferralData(), db.getSettings()]).then(([d, s]) => {
      setData(d)
      setSettings(s)
      setLoading(false)
    })
  }, [])

  if (loading) return <div className="text-center py-16 text-sm text-gray-400">Loading…</div>

  const { creditClients, activity, totalCredits, totalEarned, totalDiscounts } = data
  const creditValue = parseFloat(settings.loyalty_credit_value) || 0

  return (
    <div className="max-w-3xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Loyalty Program</h1>
        <p className="text-sm text-gray-500 mt-0.5">Credit balances and activity</p>
      </div>

      {/* Stats strip */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Credits Outstanding</p>
          <p className="text-2xl font-bold text-gray-900">{totalCredits}</p>
          <p className="text-xs text-gray-400 mt-0.5">{creditClients.length} client{creditClients.length !== 1 ? 's' : ''}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Credits Earned (All Time)</p>
          <p className="text-2xl font-bold text-pink-700">{totalEarned}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Discounts Given</p>
          <p className="text-2xl font-bold text-green-700">{fmt(totalDiscounts)}</p>
        </div>
      </div>

      {/* Clients with credits */}
      <div className="mb-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-3">Clients with Credits</h2>
        {creditClients.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
            <Gift className="mx-auto mb-3 text-gray-300" size={36} />
            <p className="text-sm text-gray-400">No clients have loyalty credits yet</p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="grid grid-cols-3 text-xs font-semibold text-gray-500 uppercase px-5 py-3 border-b border-gray-100 bg-gray-50">
              <span className="col-span-2">Client</span>
              <span className="text-right">Credits</span>
            </div>
            {creditClients.map(c => (
              <div key={c.id} className="grid grid-cols-3 items-center px-5 py-3 border-b border-gray-100 last:border-0">
                <div className="col-span-2">
                  <p className="text-sm font-medium text-gray-900">{c.name}</p>
                  {creditValue > 0 && (
                    <p className="text-xs text-green-700">{fmt(c.referral_credits * creditValue)} off available</p>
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
        <h2 className="text-sm font-semibold text-gray-700 mb-3">Recent Activity</h2>
        {activity.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
            <p className="text-sm text-gray-400">No loyalty activity yet</p>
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
                        {` earned ${s.loyalty_credits_earned} credit${s.loyalty_credits_earned !== 1 ? 's' : ''}`}
                      </p>
                    )}
                    {isRedeem && (
                      <p className={isEarn ? 'mt-0.5' : ''}>
                        <span className="font-medium">{s.client_name || 'Client'}</span>
                        {` redeemed ${s.referral_credits_used} credit${s.referral_credits_used !== 1 ? 's' : ''} `}
                        <span className="text-green-700 font-medium">({fmt(s.referral_discount_amount)} off)</span>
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
