import { useRef, useState } from 'react'
import PasswordConfirmModal from '../components/PasswordConfirm.jsx'

/**
 * Asks the signed-in admin for their password again before a sensitive change.
 *   const { ask, modal } = useRecentPassword()
 *   ask(() => save(), { always: true, hint })   // always asks (e.g. removing a code)
 *   ask(() => save())                           // asks unless the password was entered in the last 3 minutes
 * Render {modal} somewhere in the page. A correct password starts a 3-minute window shared by every
 * ask() on that page, so setting two codes in a row does not ask twice.
 */
export const RECENT_PASSWORD_MS = 3 * 60 * 1000

export function useRecentPassword(ms = RECENT_PASSWORD_MS) {
  const [pending, setPending] = useState(null) // { run, hint }
  const okUntil = useRef(0)

  function ask(run, { always = false, hint = '' } = {}) {
    if (!always && Date.now() < okUntil.current) { run(); return }
    setPending({ run, hint })
  }

  const modal = pending && (
    <PasswordConfirmModal
      hint={pending.hint}
      onCancel={() => setPending(null)}
      onVerified={() => {
        okUntil.current = Date.now() + ms
        const { run } = pending
        setPending(null)
        run()
      }}
    />
  )
  return { ask, modal }
}
