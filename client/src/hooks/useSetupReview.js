import { useEffect, useState } from 'react'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'

// Yellow ⚠ "please check" notes left by the appointment import (table setup_review,
// owner only). Areas: techs, services, shifts, booking.
const EVENT = 'setup-review-changed'

export function notifySetupReviewChanged() {
  window.dispatchEvent(new Event(EVENT))
}

/** { area: [notes] } for the owner; {} for everyone else. */
export function useSetupReview() {
  const { role } = useAuth()
  const isOwner = role === 'owner'
  const [review, setReview] = useState({})
  useEffect(() => {
    if (!isOwner) return
    let alive = true
    const load = () => db.getSetupReview().then(r => { if (alive) setReview(r) }).catch(() => {})
    load()
    window.addEventListener(EVENT, load)
    return () => { alive = false; window.removeEventListener(EVENT, load) }
  }, [isOwner])
  return isOwner ? review : {}
}
