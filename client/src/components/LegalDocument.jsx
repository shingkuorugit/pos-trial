import { sanitizeRich, RICH_SIZES } from '../utils/richText.mjs'

// Renders a Privacy Policy / Terms document built by utils/legal.mjs.
// Used by the public pages (/book/privacy, /book/terms) and the owner's preview.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
function longDate(ymd) {
  const [y, m, d] = String(ymd ?? '').split('-').map(Number)
  return y && m && d ? `${MONTHS[m - 1]} ${d}, ${y}` : ''
}

/** Owner text: sanitized again here, sizes shown as real font sizes. */
function Rich({ html }) {
  const out = sanitizeRich(html)
    .replace(/<span data-size="(sm|lg|xl)">/g, (_, s) => `<span style="font-size:${RICH_SIZES[s]}px;line-height:1.4">`)
    .replace(/<p>/g, '<p style="margin:0 0 10px">')
  return <div className="text-sm text-gray-700 leading-relaxed" dangerouslySetInnerHTML={{ __html: out }} />
}

function Block({ block }) {
  if (typeof block === 'string') return <p className="text-sm text-gray-700 leading-relaxed">{block}</p>
  if (block.list) return (
    <ul className="list-disc pl-5 space-y-1.5 text-sm text-gray-700 leading-relaxed">
      {block.list.map((item, i) => <li key={i}>{item}</li>)}
    </ul>
  )
  if (block.lines) return (
    <p className="text-sm text-gray-700 leading-relaxed">
      {block.lines.map((l, i) => <span key={i} className={`block ${i === 0 ? 'font-semibold' : ''}`}>{l}</span>)}
    </p>
  )
  if (block.rich) return <Rich html={block.rich} />
  return null
}

export default function LegalDocument({ doc }) {
  if (!doc) return null
  return (
    <article className="flex flex-col gap-5 break-words">
      <header>
        <h1 className="book-heading text-2xl font-bold text-gray-900">{doc.title}</h1>
        <p className="text-xs text-gray-500 mt-1">{doc.salonName} · Last updated {longDate(doc.updated)}</p>
      </header>
      {doc.custom ? <Rich html={doc.custom} /> : (
        <>
          {doc.intro && <p className="text-sm text-gray-700 leading-relaxed">{doc.intro}</p>}
          {doc.sections.map((s, i) => (
            <section key={i} className="flex flex-col gap-2">
              <h2 className="text-base font-semibold text-gray-900">{s.heading}</h2>
              {s.blocks.map((b, j) => <Block key={j} block={b} />)}
            </section>
          ))}
        </>
      )}
    </article>
  )
}
