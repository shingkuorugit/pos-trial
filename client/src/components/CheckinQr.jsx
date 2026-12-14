import { useEffect, useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import { Printer, Copy } from 'lucide-react'
import { db } from '../lib/db.js'
import { toast } from './Toast.jsx'

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** The self check-in link as a QR code the owner can print and put by the door (Admin → Online booking). */
export default function CheckinQr({ t }) {
  const [salonName, setSalonName] = useState('')
  const url = `${window.location.origin}/checkin`
  useEffect(() => { db.getSettings().then(s => setSalonName(String(s.salon_name ?? ''))).catch(() => {}) }, [])
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(url)
    qr.make()
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })
  }, [url])

  function print() {
    const w = window.open('', '_blank')
    if (!w) { toast(t.as_ciPopup, 'error'); return }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(t.as_ciPosterTitle)}</title>
<style>body{font-family:system-ui,sans-serif;text-align:center;margin:0;padding:48px}h1{font-size:42px;margin:0 0 8px}p{font-size:22px;color:#444;margin:8px 0}.qr{width:420px;height:420px;margin:28px auto}.qr svg{width:100%;height:100%}</style></head>
<body><h1>${esc(salonName || '')}</h1><p>${esc(t.as_ciPosterLine)}</p><div class="qr">${svg}</div><p style="font-size:16px;color:#777">${esc(url)}</p></body></html>`)
    w.document.close(); w.focus(); w.print()
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-4 bg-gray-50 border border-gray-200 rounded-xl p-4">
      <div className="w-32 h-32 shrink-0 bg-white" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="min-w-0 text-sm">
        <p className="text-gray-700 break-all">{url}</p>
        <div className="flex flex-wrap gap-2 mt-2">
          <button type="button" onClick={print} className="inline-flex items-center gap-1.5 bg-pink-600 text-white rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-pink-700"><Printer size={14} /> {t.as_ciPrint}</button>
          <button type="button" onClick={() => { navigator.clipboard?.writeText(url); toast(t.as_ciCopied) }} className="inline-flex items-center gap-1.5 border border-gray-300 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-white"><Copy size={14} /> {t.as_ciCopy}</button>
        </div>
      </div>
    </div>
  )
}
