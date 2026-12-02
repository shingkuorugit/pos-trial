// Pieces of the booking page style (Admin → Branding), shared by the real
// booking pages (BookShell / BookingPage) and the Branding preview.
import { splitAccent, splitPhones } from '../../utils/branding.mjs'

const SPOTS = [
  { top: '-18%', right: '-22%' },
  { top: '28%', left: '-30%' },
  { bottom: '-20%', right: '-5%' },
]

/** Soft colour glows behind the page. `fixed` for the real page, absolute inside a preview box. */
export function BookGlow({ colors, fixed = false }) {
  if (!colors?.length) return null
  return (
    <div aria-hidden className={`${fixed ? 'fixed' : 'absolute'} inset-0 overflow-hidden pointer-events-none z-0`}>
      {colors.slice(0, 3).map((c, i) => (
        <div key={i} style={{
          position: 'absolute', width: '75%', aspectRatio: '1 / 1', borderRadius: '9999px',
          background: `radial-gradient(circle, ${c} 0%, transparent 68%)`, opacity: 0.7, filter: 'blur(30px)', ...SPOTS[i],
        }} />
      ))}
    </div>
  )
}

/** Thin announcement bar above the header; phone numbers are tappable. */
export function BookTopBar({ text, small = false }) {
  if (!text) return null
  return (
    <div className={`relative z-30 bg-gray-950 text-white text-center font-medium ${small ? 'text-[10px] px-2 py-1' : 'text-xs px-4 py-2'}`}>
      {splitPhones(text).map((p, i) => p.tel
        ? <a key={i} href={`tel:${p.tel}`} className="underline underline-offset-2">{p.text}</a>
        : <span key={i}>{p.text}</span>)}
    </div>
  )
}

/** Headline where *starred* words get the gradient accent. */
export function AccentText({ text }) {
  return splitAccent(text).map((p, i) => p.accent ? <em key={i} className="book-accent not-italic">{p.text}</em> : <span key={i}>{p.text}</span>)
}
