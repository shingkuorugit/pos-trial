import { useState } from 'react'
import { Gift } from 'lucide-react'
import PhoneField from '../../components/PhoneField.jsx'

const INPUT = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

/** "Referred by a friend?" (new clients only, checked on the server): the friend's phone number. Collapsed until tapped. */
export default function ReferralField({ value, onChange }) {
  const [open, setOpen] = useState(!!value)
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="self-start inline-flex items-center gap-1.5 text-sm font-semibold text-pink-700 hover:underline"><Gift size={15} /> Were you referred by a friend?</button>
  }
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-semibold text-gray-800">Referred by a friend? <span className="font-normal text-gray-500">(optional)</span></p>
      <PhoneField placeholder="Your friend's mobile number" value={value} onChange={onChange} className={INPUT} />
      <p className="text-xs text-gray-500">For new clients. Your friend gets a thank-you credit after your first visit is paid and your email is verified (we'll send you a link to create your account).</p>
    </div>
  )
}
