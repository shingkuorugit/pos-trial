import { useEffect, useRef } from 'react'
import { Bold, Italic, Underline } from 'lucide-react'
import { sanitizeRich, RICH_SIZES } from '../utils/richText.mjs'

// A small formatted-text box: bold, italic, underline, text size, paragraphs.
// The browser's built-in editing does the work; on every change the content is
// read back and converted to the tiny stored format (utils/richText.mjs), so
// whatever the browser produces (<b>, <font size>, styled spans, divs…) is
// normalised and nothing else can get through.

const SIZE_OPTIONS = [['sm', 'Small', 2], ['', 'Normal', 3], ['lg', 'Large', 5], ['xl', 'Extra large', 6]]
const FONT_TO_SIZE = { 1: 'sm', 2: 'sm', 3: '', 4: 'lg', 5: 'lg', 6: 'xl', 7: 'xl' }

const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const INLINE = new Set(['#text', 'B', 'STRONG', 'I', 'EM', 'U', 'SPAN', 'FONT', 'BR', 'A', 'SUB', 'SUP', 'S'])

function sizeOfSpan(el) {
  const ds = el.getAttribute?.('data-size')
  if (ds && RICH_SIZES[ds]) return ds
  const px = parseFloat(el.style?.fontSize)
  if (!px) return ''
  return px >= 22 ? 'xl' : px >= 17 ? 'lg' : px <= 13 ? 'sm' : ''
}

function inlineHtml(node) {
  if (node.nodeType === 3) return esc(node.nodeValue.replace(/ /g, ' '))
  if (node.nodeType !== 1) return ''
  const kids = [...node.childNodes].map(inlineHtml).join('')
  switch (node.nodeName) {
    case 'BR': return '<br>'
    case 'B': case 'STRONG': return `<strong>${kids}</strong>`
    case 'I': case 'EM': return `<em>${kids}</em>`
    case 'U': return `<u>${kids}</u>`
    case 'FONT': { const s = FONT_TO_SIZE[node.getAttribute('size')]; return s ? `<span data-size="${s}">${kids}</span>` : kids }
    case 'SPAN': {
      let h = kids
      const st = node.style
      if (st && (st.fontWeight === 'bold' || Number(st.fontWeight) >= 600)) h = `<strong>${h}</strong>`
      if (st?.fontStyle === 'italic') h = `<em>${h}</em>`
      if (st?.textDecoration?.includes('underline') || st?.textDecorationLine?.includes('underline')) h = `<u>${h}</u>`
      const s = sizeOfSpan(node)
      return s ? `<span data-size="${s}">${h}</span>` : h
    }
    default: return kids
  }
}

/** Editor DOM → stored markup: top-level blocks become <p>, loose inline runs are wrapped. */
function domToRich(root) {
  const blocks = []
  let run = []
  const flush = () => { if (run.length) { blocks.push(`<p>${run.join('')}</p>`); run = [] } }
  for (const n of root.childNodes) {
    if (INLINE.has(n.nodeName)) run.push(inlineHtml(n))
    else { flush(); blocks.push(`<p>${[...n.childNodes].map(c => (INLINE.has(c.nodeName) ? inlineHtml(c) : domToRich(c).replace(/^<p>|<\/p>$/g, ''))).join('') || '<br>'}</p>`) }
  }
  flush()
  return sanitizeRich(blocks.join(''))
}

/** Stored markup → editor HTML (sizes shown with real font sizes). */
function richToEditor(clean) {
  return sanitizeRich(clean).replace(/<span data-size="(sm|lg|xl)">/g, (_, s) => `<span data-size="${s}" style="font-size:${RICH_SIZES[s]}px">`)
}

export default function RichTextEditor({ value, onChange, placeholder, disabled }) {
  const ref = useRef(null)
  const last = useRef(null)
  const saved = useRef(null) // selection, kept while the size menu has focus

  // Load the stored value into the box (only when it changes from outside).
  useEffect(() => {
    if (!ref.current || value === last.current) return
    ref.current.innerHTML = richToEditor(value ?? '')
    last.current = value
  }, [value])

  function emit() {
    const next = domToRich(ref.current)
    last.current = next
    onChange(next)
  }

  function remember() {
    const sel = window.getSelection()
    if (sel?.rangeCount && ref.current?.contains(sel.anchorNode)) saved.current = sel.getRangeAt(0).cloneRange()
  }

  function cmd(name, arg) {
    ref.current?.focus()
    if (saved.current) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(saved.current) }
    document.execCommand('styleWithCSS', false, false)
    document.execCommand(name, false, arg)
    emit()
  }

  const BTN = 'p-1.5 rounded-md text-gray-600 hover:bg-gray-200 hover:text-gray-900 disabled:opacity-40'
  return (
    <div className={`border border-gray-300 rounded-lg bg-white focus-within:ring-2 focus-within:ring-pink-500 ${disabled ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-1 border-b border-gray-200 px-2 py-1.5 bg-gray-50 rounded-t-lg flex-wrap">
        {/* onMouseDown + preventDefault keeps the text selection while clicking the toolbar */}
        <button type="button" title="Bold" disabled={disabled} className={BTN} onMouseDown={e => { e.preventDefault(); cmd('bold') }}><Bold size={15} /></button>
        <button type="button" title="Italic" disabled={disabled} className={BTN} onMouseDown={e => { e.preventDefault(); cmd('italic') }}><Italic size={15} /></button>
        <button type="button" title="Underline" disabled={disabled} className={BTN} onMouseDown={e => { e.preventDefault(); cmd('underline') }}><Underline size={15} /></button>
        <span className="w-px h-5 bg-gray-300 mx-1" />
        <select title="Text size" disabled={disabled} defaultValue="" className="text-sm border border-gray-300 rounded-md px-1.5 py-1 bg-white"
          onChange={e => { const opt = SIZE_OPTIONS.find(o => o[0] === e.target.value); cmd('fontSize', String(opt?.[2] ?? 3)); e.target.value = '' }}>
          <option value="" disabled>Text size…</option>
          {SIZE_OPTIONS.map(([v, label]) => <option key={label} value={v}>{label}</option>)}
        </select>
      </div>
      <div
        ref={ref}
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        data-placeholder={placeholder}
        onFocus={() => document.execCommand('defaultParagraphSeparator', false, 'p')}
        onInput={emit}
        onKeyUp={remember}
        onMouseUp={remember}
        onBlur={remember}
        onPaste={e => {
          // Paste as plain text so outside formatting (fonts, colours, links) doesn't sneak in
          e.preventDefault()
          document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
        }}
        className="min-h-[120px] max-h-[360px] overflow-y-auto px-3 py-2 text-sm text-gray-800 focus:outline-none [&_p]:mb-2 empty:before:content-[attr(data-placeholder)] empty:before:text-gray-400"
      />
    </div>
  )
}
