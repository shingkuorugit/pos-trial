import { useEffect, useMemo, useState } from 'react'
import { X, UserRound } from 'lucide-react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { resetZoom } from '../../utils/resetZoom.js'
import { matchClients } from '../../utils/clientMatch.mjs'
import { nameCase } from '../../utils/textCase.mjs'

/**
 * "Add name": type a name and the client list is searched as you type — tap a match to attach
 * that client, or press OK to save just the typed name. It is a card pinned to the TOP of the
 * screen, so the iPad keyboard (the bottom half) can never cover the box or the matches.
 * onPick({ id, name }) for a client, onSave(name) for a typed name only.
 */
export default function NameStep({ initial = '', onSave, onPick, onCancel }) {
  const { t } = useLanguage()
  const [name, setName] = useState(initial)
  const [clients, setClients] = useState([])
  useEffect(() => resetZoom, [])   // leaving this screen: undo any keyboard zoom
  useEffect(() => {
    let alive = true
    db.getClients().then(c => { if (alive) setClients(c ?? []) }).catch(() => {})
    return () => { alive = false }
  }, [])
  const matches = useMemo(() => matchClients(clients, name, 4), [clients, name])
  const typed = name.trim().length >= 2
  const done = fn => { resetZoom(); fn() }
  const last4 = c => ((c.phone || '').replace(/\D/g, '').slice(-4))

  return (
    <div className="fixed inset-x-0 top-0 z-50 flex justify-center bg-black/30 h-screen p-3">
      <form className="h-fit w-full max-w-2xl rounded-3xl bg-white p-4 shadow-2xl flex flex-col gap-3"
        onSubmit={e => { e.preventDefault(); if (name.trim()) done(() => onSave(name.trim())) }}>
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-xl font-bold text-gray-900">{t.wk_nameTitle}</h2>
          <button type="button" onClick={() => done(onCancel)} aria-label={t.wk_back}
            className="w-12 h-12 rounded-xl text-gray-600 flex items-center justify-center hover:bg-gray-100 active:bg-gray-100"><X size={26} /></button>
        </div>
        <div className="flex gap-3">
          {/* Tap the box to open the keyboard. */}
          <input value={name} onChange={e => setName(nameCase(e.target.value))} placeholder={t.wk_namePlaceholder}
            autoComplete="off" autoCapitalize="words" enterKeyHint="done" maxLength={60}
            className="flex-1 min-w-0 min-h-14 rounded-2xl border-2 border-gray-300 px-4 focus:outline-none focus:border-pink-500" style={{ fontSize: 'max(16px, 1.5rem)' }} />
          <button type="submit" disabled={!name.trim()}
            className="min-h-14 px-6 rounded-2xl bg-green-600 text-white text-xl font-bold disabled:opacity-40 disabled:pointer-events-none hover:bg-green-700 active:bg-green-700">{t.wk_ok}</button>
        </div>
        {matches.map(c => (
          <button key={c.id} type="button" onClick={() => done(() => onPick({ id: c.id, name: c.name }))}
            className="min-h-14 rounded-2xl border-2 border-pink-200 bg-pink-50 px-4 flex items-center gap-3 text-left hover:bg-pink-100 active:bg-pink-100">
            <UserRound size={24} className="text-pink-600 shrink-0" />
            <span className="flex-1 truncate text-xl font-semibold text-gray-900">{c.name}</span>
            {last4(c) && <span className="text-lg text-gray-500">···{last4(c)}</span>}
          </button>
        ))}
        {typed && matches.length === 0 && <p className="text-base text-gray-500">{t.wk_nameNoMatch}</p>}
      </form>
    </div>
  )
}
