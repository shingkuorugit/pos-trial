import { useEffect, useState } from 'react'
import { db } from '../lib/db.js'

// Gift cards only exist when the owner switches them on (app_settings.gift_cards_enabled = 'true', Admin → Checkout & payments).
export const GIFT_EVENT = 'gift-cards-changed'

export function isGiftCardsOn(settings) {
  return String(settings?.gift_cards_enabled ?? '').toLowerCase() === 'true'
}

export function notifyGiftCardsChanged() {
  window.dispatchEvent(new Event(GIFT_EVENT))
}

/** true / false once loaded, null while loading. */
export function useGiftCardsOn() {
  const [on, setOn] = useState(null)
  useEffect(() => {
    let alive = true
    const refresh = () => db.getSettings().then(s => { if (alive) setOn(isGiftCardsOn(s)) }).catch(() => { if (alive) setOn(false) })
    refresh()
    window.addEventListener(GIFT_EVENT, refresh)
    return () => { alive = false; window.removeEventListener(GIFT_EVENT, refresh) }
  }, [])
  return on
}
