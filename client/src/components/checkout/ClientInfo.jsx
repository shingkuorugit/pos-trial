import { useEffect, useState } from 'react'
import { useContactHidden } from '../../hooks/useSecurity.js'
import { maskPhone, maskEmailAddress } from '../../utils/security.mjs'
import { X, UserRound, Phone, Mail, StickyNote } from 'lucide-react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'

/**
 * A client who is already in the client list: Add name / Phone number open this READ-ONLY card
 * (name, phone, email, notes) instead of the edit screens — details are changed in Clients,
 * not at the checkout. A card pinned to the top, like the name box.
 */
export default function ClientInfo({ client, onClose, onAddPhone = null }) {
  const { t } = useLanguage()
  const hide = useContactHidden()
  const [full, setFull] = useState(null)   // null = loading
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    db.getClient(client.id).then(c => { if (alive) setFull(c ?? {}) }).catch(() => { if (alive) { setFull({}); setFailed(true) } })
    return () => { alive = false }
  }, [client.id])

  const phone = hide ? maskPhone(full?.phone) : (full?.phone || '')   // shown exactly as stored (masked when the owner hides contact details)
  const row = (Icon, label, value) => (
    <div className="flex items-start gap-3 rounded-2xl bg-gray-50 border border-gray-200 px-4 py-3">
      <Icon size={24} className="text-pink-600 shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold text-gray-500">{label}</p>
        <p className="text-xl font-semibold text-gray-900 whitespace-pre-wrap break-words">{value || <span className="text-gray-300">—</span>}</p>
      </div>
    </div>
  )

  return (
    <div className="fixed inset-x-0 top-0 z-50 flex justify-center bg-black/30 h-screen p-3" onClick={onClose}>
      <div role="dialog" aria-label={t.wk_clientInfo} onClick={e => e.stopPropagation()}
        className="h-fit max-h-[calc(100vh-1.5rem)] overflow-y-auto w-full max-w-2xl rounded-3xl bg-white p-4 shadow-2xl flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-xl font-bold text-gray-900">{t.wk_clientInfo}</h2>
          <button type="button" onClick={onClose} aria-label={t.wk_back}
            className="w-12 h-12 rounded-xl text-gray-600 flex items-center justify-center hover:bg-gray-100 active:bg-gray-100"><X size={26} /></button>
        </div>
        {full === null ? <p className="text-xl text-gray-500">{t.wk_searching}</p> : (
          <>
            {row(UserRound, t.wk_nameLabel, full.name || client.name)}
            {row(Phone, t.wk_phone, phone)}
            {full.email ? row(Mail, t.wk_emailLabel, hide ? maskEmailAddress(full.email) : full.email) : null}
            {row(StickyNote, t.wk_notesLabel, full.notes)}
            {onAddPhone && !full.phone && !failed && (
              <button type="button" onClick={onAddPhone}
                className="min-h-14 rounded-2xl bg-pink-600 text-xl font-bold text-white hover:bg-pink-700 active:bg-pink-700">{t.wk_addPhone}</button>
            )}
            {failed && <p className="text-base text-red-600">{t.wk_clientInfoFailed}</p>}
            <p className="text-base text-gray-500">{t.wk_clientInfoHint}</p>
          </>
        )}
        <button type="button" onClick={onClose}
          className="min-h-14 rounded-2xl border-2 border-gray-300 bg-white text-xl font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100">{t.wk_back}</button>
      </div>
    </div>
  )
}
