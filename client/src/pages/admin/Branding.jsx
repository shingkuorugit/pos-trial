import { useEffect, useMemo, useRef, useState } from 'react'
import { Palette, Type, Image as ImageIcon, MessageSquareText, Wand2, Loader2, Check, ExternalLink, RotateCcw, Monitor, CalendarCheck, Plus, Home } from 'lucide-react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { fill } from '../../utils/adminTranslations.js'
import SaveBar, { useSaveStatus } from '../../components/SaveBar.jsx'
import Switch from '../../components/Switch.jsx'
import { toast } from '../../components/Toast.jsx'
import {
  BRAND_FONTS, COLOR_PRESETS, TEXT_LIMITS, brandCssVars, brandFromSettings, brandPalette, fontById, normalizeHex,
} from '../../utils/branding.mjs'
import { notifyBrandChanged } from '../../utils/applyBranding.js'
import { ACCEPTED_TYPES } from '../../utils/imageResize.mjs'

/** The fields this page edits (the logo saves on its own, straight away). */
function draftFrom(s) {
  const b = brandFromSettings(s)
  return { color: b.color, font: b.font, staff: b.staff, headline: b.headline, welcome: b.welcome, footer: b.footer }
}
const TO_KEY = { color: 'brand_color', font: 'brand_font', staff: 'brand_staff', headline: 'book_headline', welcome: 'book_welcome', footer: 'book_footer' }

/** One stylesheet with every font on the list, so each tile shows in its own font. */
function useAllFonts() {
  useEffect(() => {
    const href = `https://fonts.googleapis.com/css2?${BRAND_FONTS.map(f => `family=${f.google}`).join('&')}&display=swap`
    if (document.querySelector(`link[href="${href}"]`)) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    document.head.appendChild(link)
  }, [])
}

/** Anything the logo uploader can't take (SVG, GIF) → a PNG, drawn on a canvas. */
async function toUploadableFile(blob) {
  if (ACCEPTED_TYPES.includes(blob.type)) return new File([blob], 'logo', { type: blob.type })
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('unreadable'))
      i.src = url
    })
    const w0 = img.naturalWidth || 600, h0 = img.naturalHeight || 300
    const scale = 600 / Math.max(w0, h0)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w0 * scale))
    canvas.height = Math.max(1, Math.round(h0 * scale))
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    const png = await new Promise(r => canvas.toBlob(r, 'image/png'))
    if (!png) throw new Error('unreadable')
    return new File([png], 'logo.png', { type: 'image/png' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

function Card({ icon: Icon, title, hint, children, right }) {
  return (
    <section className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Icon size={16} /> {title}</h2>
          {hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

export default function Branding() {
  const { t } = useLanguage()
  useAllFonts()
  const [loading, setLoading] = useState(true)
  const [salonName, setSalonName] = useState('')
  const [baseline, setBaseline] = useState(null)
  const [draft, setDraft] = useState(null)
  const [logoUrl, setLogoUrl] = useState('')
  const [saveState, runSave] = useSaveStatus()

  const [siteUrl, setSiteUrl] = useState('')
  const [scan, setScan] = useState({ busy: false, error: '', result: null })
  const [logoBusy, setLogoBusy] = useState('') // '' | 'upload' | <url being copied>
  const logoInput = useRef(null)

  useEffect(() => {
    db.getSettings().then(s => {
      const d = draftFrom(s)
      setBaseline(d); setDraft(d)
      setSalonName(String(s.salon_name ?? '').trim())
      setLogoUrl(brandFromSettings(s).logoUrl)
      setSiteUrl(String(s.salon_website_url ?? '').trim())
      setLoading(false)
    })
  }, [])

  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }))
  const changedKeys = useMemo(
    () => (draft && baseline ? Object.keys(TO_KEY).filter(k => draft[k] !== baseline[k]) : []),
    [draft, baseline],
  )
  const dirty = changedKeys.length > 0

  async function save() {
    await runSave(async () => {
      const row = {}
      for (const k of changedKeys) row[TO_KEY[k]] = k === 'staff' ? String(draft.staff) : String(draft[k] ?? '').trim()
      await db.updateSettings(row)
      setBaseline(draft)
      notifyBrandChanged() // staff app repaints in the new look
    })
  }

  // ── Website reader ──
  async function runScan(e) {
    e?.preventDefault()
    if (!siteUrl.trim()) return
    setScan({ busy: true, error: '', result: null })
    try {
      const result = await db.siteLook('scan', siteUrl.trim())
      setScan({ busy: false, error: '', result })
    } catch (err) {
      setScan({ busy: false, error: err.message || t.br_scanFailed, result: null })
    }
  }

  // ── Logo (saved straight away, shared with client emails) ──
  async function uploadLogo(file) {
    const url = await db.uploadSalonLogo(file)
    setLogoUrl(url)
    notifyBrandChanged()
    toast(t.br_logoSaved)
  }
  async function pickLogo(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLogoBusy('upload')
    try { await uploadLogo(file) } catch (err) { toast(err.message, 'error') } finally { setLogoBusy('') }
  }
  async function copyLogo(url) {
    setLogoBusy(url)
    try {
      const { type, data } = await db.siteLook('image', url)
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      await uploadLogo(await toUploadableFile(new Blob([bytes], { type })))
    } catch (err) {
      toast(err.message === 'unreadable' ? t.br_logoFormat : (err.message || t.br_logoFormat), 'error')
    } finally { setLogoBusy('') }
  }
  async function removeLogo() {
    setLogoBusy('upload')
    try { await db.updateSettings({ salon_logo_url: '' }); setLogoUrl(''); notifyBrandChanged(); toast(t.sb_saved) }
    catch (err) { toast(err.message, 'error') } finally { setLogoBusy('') }
  }

  if (loading || !draft) {
    return <div className="flex items-center justify-center gap-2 py-20 text-gray-400"><Loader2 className="animate-spin" size={18} /></div>
  }

  const pal = draft.color ? brandPalette(draft.color) : null
  const res = scan.result

  return (
    <div className="max-w-6xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t.br_title}</h1>
          <p className="text-sm text-gray-500 mt-1 max-w-2xl">{t.br_intro}</p>
        </div>
        <a href="/book" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-pink-700 hover:underline shrink-0">
          {t.br_seeLive} <ExternalLink size={14} />
        </a>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] items-start">
        <div className="flex flex-col gap-5 min-w-0">

          {/* ── Copy from website ── */}
          <Card icon={Wand2} title={t.br_scanTitle} hint={t.br_scanHint}>
            <form onSubmit={runScan} className="flex flex-wrap gap-2">
              <input value={siteUrl} onChange={e => setSiteUrl(e.target.value)} placeholder={t.br_scanPh} inputMode="url" autoCapitalize="off"
                className="flex-1 min-w-[200px] border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400" />
              <button type="submit" disabled={scan.busy || !siteUrl.trim()}
                className="inline-flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 disabled:opacity-40 whitespace-nowrap">
                {scan.busy ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />} {scan.busy ? t.br_scanning : t.br_scanBtn}
              </button>
            </form>
            {scan.error && <p className="text-sm text-red-600 mt-3">{scan.error}</p>}

            {res && (
              <div className="mt-4 flex flex-col gap-4 border-t border-gray-100 pt-4">
                {res.colors.length ? (
                  <div>
                    <p className="text-xs font-semibold text-gray-600 mb-2">{t.br_scanColors}</p>
                    <div className="flex flex-wrap gap-2">
                      {res.colors.map(hex => (
                        <button key={hex} type="button" onClick={() => set('color', hex)} title={hex}
                          className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs font-mono ${draft.color === hex ? 'border-gray-900 ring-2 ring-gray-900/10' : 'border-gray-200 hover:border-gray-400'}`}>
                          <span className="w-6 h-6 rounded-md border border-black/10" style={{ background: hex }} />
                          {hex}
                          {draft.color === hex && <Check size={13} />}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : <p className="text-sm text-gray-500">{t.br_scanNothing}</p>}

                {res.fonts.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-gray-600 mb-2">{t.br_scanFonts}</p>
                    <div className="flex flex-wrap gap-2">
                      {res.fonts.map(f => {
                        const ours = fontById(f.id)
                        return (
                          <button key={f.name} type="button" onClick={() => set('font', f.id)}
                            className={`text-left rounded-lg border px-3 py-1.5 text-sm ${draft.font === f.id ? 'border-gray-900 bg-gray-50' : 'border-gray-200 hover:border-gray-400'}`}
                            style={{ fontFamily: `"${ours.family}"` }}>
                            {f.exact ? fill(t.br_fontExact, { name: ours.family }) : fill(t.br_fontClosest, { found: f.name, name: ours.family })}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {res.logos.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-gray-600 mb-2">{t.br_scanLogos}</p>
                    <div className="flex flex-wrap gap-3">
                      {res.logos.map(url => (
                        <div key={url} data-logo className="w-36 rounded-lg border border-gray-200 p-2 flex flex-col items-center gap-2">
                          <div className="h-16 w-full flex items-center justify-center bg-[repeating-conic-gradient(#f3f4f6_0_25%,#fff_0_50%)] bg-[length:12px_12px] rounded">
                            <img src={url} alt="" referrerPolicy="no-referrer" className="max-h-14 max-w-full object-contain"
                              onError={e => { e.currentTarget.closest('[data-logo]')?.remove() }} />
                          </div>
                          <button type="button" onClick={() => copyLogo(url)} disabled={!!logoBusy}
                            className="w-full inline-flex items-center justify-center gap-1 text-xs font-medium border border-gray-300 rounded-md py-1 hover:bg-gray-50 disabled:opacity-40">
                            {logoBusy === url && <Loader2 size={12} className="animate-spin" />} {t.br_useLogo}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(res.siteName || res.description) && (
                  <div>
                    <p className="text-xs font-semibold text-gray-600 mb-2">{t.br_scanText}</p>
                    {res.siteName && (
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span className="text-sm font-semibold text-gray-800">{res.siteName}</span>
                        <button type="button" onClick={() => set('headline', res.siteName.slice(0, TEXT_LIMITS.headline))} className="text-xs text-pink-700 hover:underline">{t.br_useHeadline}</button>
                      </div>
                    )}
                    {res.description && (
                      <div>
                        <p className="text-sm text-gray-600">{res.description}</p>
                        <button type="button" onClick={() => set('welcome', res.description.slice(0, TEXT_LIMITS.welcome))} className="text-xs text-pink-700 hover:underline mt-1">{t.br_useWelcome}</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* ── Colour ── */}
          <Card icon={Palette} title={t.br_colorTitle} hint={t.br_colorHint}>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => set('color', '')} title={t.br_colorDefault}
                className={`flex items-center gap-2 rounded-full border pl-1 pr-3 py-1 text-xs ${!draft.color ? 'border-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
                <span className="w-6 h-6 rounded-full" style={{ background: '#db2777' }} /> {t.br_colorDefault}
              </button>
              {COLOR_PRESETS.filter(c => c !== '#db2777').map(c => (
                <button key={c} type="button" onClick={() => set('color', c)} aria-label={c} title={c}
                  className={`w-8 h-8 rounded-full border-2 ${draft.color === c ? 'border-gray-900' : 'border-white shadow-[0_0_0_1px_rgba(0,0,0,0.1)]'}`}
                  style={{ background: c }} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-4">
              <input type="color" value={draft.color || '#db2777'} onChange={e => set('color', e.target.value)}
                className="w-11 h-11 rounded-lg border border-gray-300 cursor-pointer bg-white p-1" aria-label={t.br_colorTitle} />
              <label className="text-sm text-gray-600 flex items-center gap-2">
                {t.br_colorHex}
                <HexInput value={draft.color} onChange={v => set('color', v)} />
              </label>
            </div>
            {pal?.adjusted && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-3">{t.br_colorAdjusted}</p>}
          </Card>

          {/* ── Font ── */}
          <Card icon={Type} title={t.br_fontTitle}>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[{ id: '', family: null }, ...BRAND_FONTS].map(f => (
                <button key={f.id || 'default'} type="button" onClick={() => set('font', f.id)}
                  className={`text-left rounded-lg border px-3 py-2 ${draft.font === f.id ? 'border-gray-900 bg-gray-50' : 'border-gray-200 hover:border-gray-400'}`}
                  style={f.family ? { fontFamily: `"${f.family}"` } : { fontFamily: 'system-ui, -apple-system, sans-serif' }}>
                  <span className="block text-lg leading-tight text-gray-900">Aa Gel Nails</span>
                  <span className="block text-xs text-gray-500 mt-0.5 truncate">{f.family ?? t.br_fontDefault}</span>
                </button>
              ))}
            </div>
          </Card>

          {/* ── Logo ── */}
          <Card icon={ImageIcon} title={t.br_logoTitle} hint={t.br_logoHint}>
            <div className="flex flex-wrap items-center gap-3">
              {logoUrl && <img src={logoUrl} alt="" className="h-14 max-w-[180px] object-contain rounded border border-gray-200 bg-white p-1" />}
              <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickLogo} />
              <button type="button" onClick={() => logoInput.current?.click()} disabled={!!logoBusy}
                className="inline-flex items-center gap-1.5 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-40">
                {logoBusy === 'upload' ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />} {logoUrl ? t.br_logoReplace : t.br_logoUpload}
              </button>
              {logoUrl && (
                <button type="button" onClick={removeLogo} disabled={!!logoBusy} className="text-sm text-gray-500 hover:text-red-600 disabled:opacity-40">{t.br_logoRemove}</button>
              )}
            </div>
          </Card>

          {/* ── Booking page text ── */}
          <Card icon={MessageSquareText} title={t.br_textTitle} hint={t.br_textHint}>
            <div className="flex flex-col gap-4">
              <TextField label={t.br_headline} value={draft.headline} max={TEXT_LIMITS.headline} placeholder={t.br_headlinePh} onChange={v => set('headline', v)} />
              <TextField label={t.br_welcome} value={draft.welcome} max={TEXT_LIMITS.welcome} placeholder={t.br_welcomePh} onChange={v => set('welcome', v)} multiline />
              <TextField label={t.br_footer} value={draft.footer} max={TEXT_LIMITS.footer} placeholder={t.br_footerPh} onChange={v => set('footer', v)} multiline />
            </div>
          </Card>

          {/* ── Staff app ── */}
          <Card icon={Monitor} title={t.br_whereTitle} hint={t.br_whereHint}
            right={<Switch on={draft.staff} onChange={v => set('staff', v)} />} />

          {(draft.color || draft.font) && (
            <button type="button" onClick={() => setDraft(d => ({ ...d, color: '', font: '' }))}
              className="self-start inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
              <RotateCcw size={14} /> {t.br_reset}
            </button>
          )}
        </div>

        {/* ── Live preview ── */}
        <div className="lg:sticky lg:top-4">
          <BrandPreview brand={draft} logoUrl={logoUrl} salonName={salonName} t={t} />
        </div>
      </div>

      <SaveBar dirty={dirty} saving={saveState.saving} saved={saveState.saved} error={saveState.error}
        count={changedKeys.length} onSave={save} onDiscard={() => setDraft(baseline)} />
    </div>
  )
}

/** Colour-code box: accepts #abc / #aabbcc, keeps what's typed until it's valid. */
function HexInput({ value, onChange }) {
  const [text, setText] = useState(value || '')
  const [prev, setPrev] = useState(value)
  if (value !== prev) { setPrev(value); setText(value || '') }
  return (
    <input value={text} maxLength={7} placeholder="#db2777" spellCheck={false}
      onChange={e => {
        setText(e.target.value)
        const hex = normalizeHex(e.target.value)
        if (hex) onChange(hex)
        else if (!e.target.value.trim()) onChange('')
      }}
      className="w-28 font-mono border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400" />
  )
}

function TextField({ label, value, max, placeholder, onChange, multiline }) {
  const cls = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400'
  return (
    <label className="block">
      <span className="flex justify-between text-sm font-medium text-gray-700 mb-1">
        {label} <span className="text-xs font-normal text-gray-400">{value.length}/{max}</span>
      </span>
      {multiline
        ? <textarea rows={2} value={value} maxLength={max} placeholder={placeholder} onChange={e => onChange(e.target.value)} className={cls} />
        : <input value={value} maxLength={max} placeholder={placeholder} onChange={e => onChange(e.target.value)} className={cls} />}
    </label>
  )
}

/**
 * A small mock of the booking page (and the staff app) in the draft look.
 * The brand's CSS variables are set on this box only, so the real page around
 * it keeps the saved look until Save.
 */
function BrandPreview({ brand, logoUrl, salonName, t }) {
  const vars = brandCssVars(brand)
  const style = { ...vars, fontFamily: vars['--brand-font'] ?? 'system-ui, -apple-system, sans-serif' }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t.br_preview}</p>
      <div style={style} className="rounded-2xl border border-gray-200 bg-gray-50 overflow-hidden shadow-sm">
        <div className="bg-white border-b border-gray-200 px-4 h-14 flex items-center gap-2">
          {logoUrl && <img src={logoUrl} alt="" className="h-8 max-w-[80px] object-contain" />}
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-pink-600 uppercase tracking-wide truncate">{salonName || 'Nail Salon'}</p>
            <p className="text-sm font-bold text-gray-900 -mt-0.5">{t.br_pvBook}</p>
          </div>
        </div>
        <div className="p-4">
          <div className="flex gap-1.5 mb-4">
            {[0, 1, 2, 3].map(i => <span key={i} className={`h-1.5 flex-1 rounded-full ${i === 0 ? 'bg-pink-600' : 'bg-gray-200'}`} />)}
          </div>
          {(brand.headline || brand.welcome) && (
            <div className="mb-4">
              {brand.headline && <p className="text-lg font-bold text-pink-700 break-words">{brand.headline}</p>}
              {brand.welcome && <p className="text-xs text-gray-600 mt-0.5 whitespace-pre-line break-words line-clamp-3">{brand.welcome}</p>}
            </div>
          )}
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t.br_pvCategory}</p>
          <div className="flex flex-col gap-2">
            <div className="bg-pink-50 border-2 border-pink-500 rounded-xl px-3 py-2.5 flex items-center justify-between">
              <div><p className="text-sm font-semibold text-gray-900">{t.br_pvService1}</p><p className="text-xs text-gray-500">45 min</p></div>
              <span className="w-6 h-6 rounded-full bg-pink-600 text-white flex items-center justify-center"><Check size={14} /></span>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl px-3 py-2.5 flex items-center justify-between">
              <div><p className="text-sm font-semibold text-gray-900">{t.br_pvService2}</p><p className="text-xs text-gray-500">30 min</p></div>
              <span className="text-sm font-semibold text-pink-700">$30</span>
            </div>
          </div>
          <div className="flex gap-2 mt-3">
            <span className="px-3 py-1 rounded-full text-xs font-medium bg-pink-600 text-white">{t.br_pvAny}</span>
            <span className="px-3 py-1 rounded-full text-xs font-medium bg-white border border-gray-200 text-gray-700">Linh</span>
          </div>
          <button type="button" tabIndex={-1} className="w-full mt-4 bg-pink-600 hover:bg-pink-700 text-white rounded-xl py-2.5 text-sm font-semibold">{t.br_pvContinue}</button>
          {brand.footer && <p className="mt-4 text-center text-[11px] text-gray-500 whitespace-pre-line break-words line-clamp-3">{brand.footer}</p>}
        </div>
      </div>

      {brand.staff && (
        <>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mt-2">{t.br_previewStaff}</p>
          <div style={style} className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-sm flex">
            <div className="w-32 border-r border-gray-100 p-2 flex flex-col gap-1 text-xs">
              <span className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-pink-50 text-pink-700 font-medium"><Home size={13} /> {t.br_pvToday}</span>
              <span className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-gray-600"><CalendarCheck size={13} /> {t.nav_calendar}</span>
            </div>
            <div className="flex-1 p-3 flex flex-col gap-2 items-start">
              <span className="inline-flex items-center gap-1 bg-pink-600 text-white px-3 py-1.5 rounded-lg text-xs font-medium"><Plus size={13} /> {t.br_pvNewSlip}</span>
              <span className="text-xs text-pink-700 underline">{salonName || 'Nail Salon'}</span>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
