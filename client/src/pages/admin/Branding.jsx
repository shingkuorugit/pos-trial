import { useEffect, useMemo, useRef, useState } from 'react'
import { Palette, Type, Image as ImageIcon, MessageSquareText, Wand2, Loader2, Check, ExternalLink, RotateCcw, Monitor, CalendarCheck, Plus, Home, LayoutTemplate, Sparkles } from 'lucide-react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { fill } from '../../utils/adminTranslations.js'
import SaveBar, { useSaveStatus } from '../../components/SaveBar.jsx'
import Switch from '../../components/Switch.jsx'
import { toast } from '../../components/Toast.jsx'
import {
  BRAND_FONTS, HEADING_FONTS, BOOK_STYLES, BUTTONS, SHAPES, COLOR_PRESETS, TEXT_LIMITS,
  brandCssVars, brandFromSettings, brandPalette, bookThemeProps, fontById, normalizeHex,
} from '../../utils/branding.mjs'
import { notifyBrandChanged } from '../../utils/applyBranding.js'
import { ACCEPTED_TYPES } from '../../utils/imageResize.mjs'
import { BookGlow, BookTopBar, AccentText } from '../book/BookTheme.jsx'

/** The fields this page edits (the logo saves on its own, straight away). */
function draftFrom(s) {
  const b = brandFromSettings(s)
  return {
    color: b.color, font: b.font, staff: b.staff, headline: b.headline, welcome: b.welcome, footer: b.footer,
    style: b.style, headingFont: b.headingFont, button: b.button, shape: b.shape, bg: b.bg, glow: b.glow,
    accent: b.accent, topbar: b.topbar, logoBig: b.logoBig,
  }
}
const TO_KEY = {
  color: 'brand_color', font: 'brand_font', staff: 'brand_staff', headline: 'book_headline', welcome: 'book_welcome', footer: 'book_footer',
  style: 'book_style', headingFont: 'book_heading_font', button: 'book_button', shape: 'book_shape', bg: 'book_bg',
  glow: 'book_glow', accent: 'book_accent', topbar: 'book_topbar', logoBig: 'book_logo_big',
}
/** A draft value → the text stored in app_settings. */
function toSetting(k, v) {
  if (k === 'staff' || k === 'logoBig') return String(!!v)
  if (k === 'glow') return JSON.stringify(v ?? [])
  return String(v ?? '').trim()
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const CREAM = '#f7f5f2'

/** One stylesheet with every font on the list, so each tile shows in its own font. */
function useAllFonts() {
  useEffect(() => {
    const href = `https://fonts.googleapis.com/css2?${HEADING_FONTS.map(f => `family=${f.google}`).join('&')}&display=swap`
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
  const [autoMsg, setAutoMsg] = useState('')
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

  /**
   * Use a ready-made booking page look, fitted to the brand colour and to what
   * the website reader found (glow + highlight colours, title font). `exact`
   * also copies the site's own button colour, corners and background.
   */
  function applyStyle(id, color, site = scan.result?.style ?? null, exact = false) {
    const st = BOOK_STYLES.find(x => x.id === id) ?? BOOK_STYLES[0]
    const v = st.make(color, site)
    const fromSite = exact && site ? { button: site.button, shape: site.shape, bg: site.bg || v.bg } : {}
    setDraft(d => ({ ...d, style: st.id, ...v, ...fromSite }))
  }

  function applyGlow(on) {
    const site = scan.result?.style?.glow
    set('glow', on ? (site?.length ? site : BOOK_STYLES.find(x => x.id === 'editorial').make(draft.color, null).glow) : [])
  }
  const changedKeys = useMemo(
    () => (draft && baseline ? Object.keys(TO_KEY).filter(k => !same(draft[k], baseline[k])) : []),
    [draft, baseline],
  )
  const dirty = changedKeys.length > 0

  async function save() {
    await runSave(async () => {
      const row = {}
      for (const k of changedKeys) row[TO_KEY[k]] = toSetting(k, draft[k])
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
    setAutoMsg('')
    try {
      const result = await db.siteLook('scan', siteUrl.trim())
      setScan({ busy: false, error: '', result })
      // Use the site's main colour + text font, then the closest booking page look
      const color = result.colors?.[0] || draft.color
      const font = result.fonts?.[0]?.id ?? draft.font
      setDraft(d => ({ ...d, color, font }))
      if (result.style) {
        applyStyle(result.style.preset, color, result.style, true)
        setAutoMsg(fill(t.br_autoPicked, { style: t[`br_st_${result.style.preset}`] }))
      }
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

          {/* ── Booking page style ── */}
          <Card icon={LayoutTemplate} title={t.br_styleTitle} hint={t.br_styleHint}>
            {autoMsg && (
              <p className="flex items-start gap-2 text-sm bg-green-50 border border-green-200 text-green-800 rounded-lg px-3 py-2 mb-3">
                <Sparkles size={15} className="shrink-0 mt-0.5" /> {autoMsg}
              </p>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {BOOK_STYLES.map(st => (
                <StyleTile key={st.id} id={st.id} color={draft.color} site={scan.result?.style ?? null}
                  selected={draft.style === st.id} name={t[`br_st_${st.id}`]} desc={t[`br_std_${st.id}`]}
                  onPick={() => { applyStyle(st.id, draft.color); setAutoMsg('') }} />
              ))}
            </div>

            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mt-5 mb-3">{t.br_fineTune}</p>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="block text-sm font-medium text-gray-700 mb-1">{t.br_headingFont}</span>
                <select value={draft.headingFont} onChange={e => set('headingFont', e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-400">
                  <option value="">{t.br_headingSame}</option>
                  {HEADING_FONTS.map(f => <option key={f.id} value={f.id}>{f.family}</option>)}
                </select>
              </label>
              <Segmented label={t.br_buttons} value={draft.button} onChange={v => set('button', v)}
                options={BUTTONS.map(b => ({ value: b, label: t[`br_btn_${b}`] }))} />
              <Segmented label={t.br_shape} value={draft.shape} onChange={v => set('shape', v)}
                options={SHAPES.map(b => ({ value: b, label: t[`br_shape_${b}`] }))} />
              <div>
                <span className="block text-sm font-medium text-gray-700 mb-1">{t.br_bg}</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[['', t.br_bg_default, '#f9fafb'], ['#ffffff', t.br_bg_white, '#ffffff'], [CREAM, t.br_bg_cream, CREAM]].map(([v, label, sw]) => (
                    <button key={label} type="button" onClick={() => set('bg', v)}
                      className={`flex items-center gap-1.5 rounded-full border pl-1 pr-2.5 py-1 text-xs ${draft.bg === v ? 'border-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
                      <span className="w-5 h-5 rounded-full border border-black/10" style={{ background: sw }} /> {label}
                    </button>
                  ))}
                  <input type="color" value={draft.bg || '#f9fafb'} onChange={e => set('bg', e.target.value)} aria-label={t.br_bg}
                    className="w-8 h-8 rounded-full border border-gray-300 cursor-pointer bg-white p-0.5" />
                </div>
              </div>
              <div>
                <span className="flex items-center justify-between text-sm font-medium text-gray-700 mb-1">
                  {t.br_glow}
                  <Switch on={draft.glow.length > 0} onChange={on => applyGlow(on)} />
                </span>
                {draft.glow.length > 0 && (
                  <div className="flex gap-2">
                    {draft.glow.map((c, i) => (
                      <input key={i} type="color" value={c} aria-label={`${t.br_glow} ${i + 1}`}
                        onChange={e => set('glow', draft.glow.map((x, j) => (j === i ? e.target.value : x)))}
                        className="w-9 h-9 rounded-lg border border-gray-300 cursor-pointer bg-white p-0.5" />
                    ))}
                  </div>
                )}
              </div>
              <div>
                <span className="block text-sm font-medium text-gray-700 mb-1">{t.br_accent}</span>
                <div className="flex items-center gap-2">
                  <input type="color" value={draft.accent || '#f472b6'} onChange={e => set('accent', e.target.value)} aria-label={t.br_accent}
                    className="w-9 h-9 rounded-lg border border-gray-300 cursor-pointer bg-white p-0.5" />
                  <span className="text-xs text-gray-500">{t.br_accentHint}</span>
                </div>
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-4">
              <TextField label={t.br_topbar} hint={t.br_topbarHint} value={draft.topbar} max={TEXT_LIMITS.topbar} placeholder={t.br_topbarPh} onChange={v => set('topbar', v)} />
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-gray-700">{t.br_logoBig}</p>
                  <p className="text-xs text-gray-500">{t.br_logoBigHint}</p>
                </div>
                <Switch on={draft.logoBig} onChange={v => set('logoBig', v)} disabled={!logoUrl} />
              </div>
            </div>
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
              <TextField label={t.br_headline} hint={t.br_headlineHint} value={draft.headline} max={TEXT_LIMITS.headline} placeholder={t.br_headlinePh} onChange={v => set('headline', v)} />
              <TextField label={t.br_welcome} value={draft.welcome} max={TEXT_LIMITS.welcome} placeholder={t.br_welcomePh} onChange={v => set('welcome', v)} multiline />
              <TextField label={t.br_footer} value={draft.footer} max={TEXT_LIMITS.footer} placeholder={t.br_footerPh} onChange={v => set('footer', v)} multiline />
            </div>
          </Card>

          {/* ── Staff app ── */}
          <Card icon={Monitor} title={t.br_whereTitle} hint={t.br_whereHint}
            right={<Switch on={draft.staff} onChange={v => set('staff', v)} />} />

          {(draft.color || draft.font || draft.style !== 'classic') && (
            <button type="button" onClick={() => { setDraft(d => ({ ...d, color: '', font: '', style: 'classic', ...BOOK_STYLES[0].make() })); setAutoMsg('') }}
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

function TextField({ label, hint, value, max, placeholder, onChange, multiline }) {
  const cls = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400'
  return (
    <label className="block">
      <span className="flex justify-between text-sm font-medium text-gray-700 mb-1">
        {label} <span className="text-xs font-normal text-gray-400">{value.length}/{max}</span>
      </span>
      {hint && <span className="block text-xs text-gray-500 -mt-0.5 mb-1">{hint}</span>}
      {multiline
        ? <textarea rows={2} value={value} maxLength={max} placeholder={placeholder} onChange={e => onChange(e.target.value)} className={cls} />
        : <input value={value} maxLength={max} placeholder={placeholder} onChange={e => onChange(e.target.value)} className={cls} />}
    </label>
  )
}

/** Segmented choice (a row of buttons). */
function Segmented({ label, value, options, onChange }) {
  return (
    <div>
      <span className="block text-sm font-medium text-gray-700 mb-1">{label}</span>
      <div className="inline-flex rounded-lg border border-gray-300 overflow-hidden">
        {options.map(o => (
          <button key={o.value} type="button" onClick={() => onChange(o.value)}
            className={`px-3 py-1.5 text-xs font-medium border-r border-gray-300 last:border-r-0 ${value === o.value ? 'bg-gray-900 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** One ready-made look, drawn in that look (with the salon's colour). */
function StyleTile({ id, color, site, selected, name, desc, onPick }) {
  const st = BOOK_STYLES.find(x => x.id === id)
  const look = { ...st.make(color, site), color }
  const theme = bookThemeProps(look)
  return (
    <button type="button" onClick={onPick}
      className={`text-left rounded-xl border-2 overflow-hidden ${selected ? 'border-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
      <div {...theme} style={{ ...brandCssVars({ color }), ...theme.style }} className={`${theme.className} relative h-24 overflow-hidden px-3 py-2.5`}>
        <BookGlow colors={look.glow} />
        <div className="relative z-10">
          <h1 className="text-xl leading-none text-gray-900">Aa <span className="book-accent">Nails</span></h1>
          <span className="book-btn inline-block mt-2.5 bg-pink-600 text-white rounded-xl px-3 py-1 text-[11px] font-semibold">Book</span>
        </div>
      </div>
      <div className="px-3 py-2 bg-white border-t border-gray-100">
        <p className="text-sm font-semibold text-gray-900 flex items-center gap-1">{selected && <Check size={13} />} {name}</p>
        <p className="text-[11px] text-gray-500 leading-snug">{desc}</p>
      </div>
    </button>
  )
}

/**
 * A small mock of the booking page (and the staff app) in the draft look.
 * The brand's CSS variables + booking style are set on this box only, so the
 * real page around it keeps the saved look until Save.
 */
function BrandPreview({ brand, logoUrl, salonName, t }) {
  const vars = brandCssVars(brand)
  const fontFamily = vars['--brand-font'] ?? 'system-ui, -apple-system, sans-serif'
  const theme = bookThemeProps(brand)
  const bigLogo = brand.logoBig && logoUrl
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t.br_preview} · {t.br_previewBook}</p>
      <div {...theme} style={{ ...vars, ...theme.style, fontFamily }} className={`${theme.className} relative rounded-2xl border border-gray-200 overflow-hidden shadow-sm`}>
        <BookGlow colors={brand.glow} />
        <BookTopBar text={brand.topbar} small />
        <div className={`book-header relative z-10 bg-white border-b border-gray-200 px-4 flex items-center gap-2 ${bigLogo ? 'h-16' : 'h-14'}`}>
          {logoUrl && <img src={logoUrl} alt="" className={`object-contain ${bigLogo ? 'h-10 max-w-[130px]' : 'h-8 max-w-[80px]'}`} />}
          <div className="min-w-0">
            {!bigLogo && <p className="text-[11px] font-semibold text-pink-600 uppercase tracking-wide truncate">{salonName || 'Nail Salon'}</p>}
            <p className="book-heading text-sm text-gray-900 -mt-0.5">{t.br_pvBook}</p>
          </div>
        </div>
        <div className="relative z-10 p-4">
          <div className="flex gap-1.5 mb-4">
            {[0, 1, 2, 3].map(i => <span key={i} className={`h-1.5 flex-1 rounded-full ${i === 0 ? 'bg-gray-900' : 'bg-gray-200'}`} />)}
          </div>
          {(brand.headline || brand.welcome) && (
            <div className="mb-4">
              {brand.headline && <h1 className="text-2xl leading-tight text-gray-900 break-words"><AccentText text={brand.headline} /></h1>}
              {brand.welcome && <p className="text-xs text-gray-600 mt-1 whitespace-pre-line break-words line-clamp-3">{brand.welcome}</p>}
            </div>
          )}
          <div className="flex gap-1.5 mb-3">
            <span className="px-3 py-1 rounded-full text-xs font-medium bg-gray-900 text-white">{t.br_pvCategory}</span>
            <span className="px-3 py-1 rounded-full text-xs font-medium bg-white border border-gray-200 text-gray-700">Pedicure</span>
          </div>
          <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
            <div className="px-3 py-2.5 flex items-center justify-between">
              <div><p className="text-sm font-medium text-gray-900">{t.br_pvService1}</p><p className="text-xs text-gray-500">45min · <span className="text-pink-700">$45.00</span></p></div>
              <span className="w-6 h-6 rounded-full bg-pink-600 text-white flex items-center justify-center"><Check size={14} /></span>
            </div>
            <div className="px-3 py-2.5 flex items-center justify-between">
              <div><p className="text-sm font-medium text-gray-900">{t.br_pvService2}</p><p className="text-xs text-gray-500">30min · <span className="text-pink-700">$30.00</span></p></div>
              <span className="w-6 h-6 rounded-full border border-gray-300 text-gray-400 flex items-center justify-center"><Plus size={14} /></span>
            </div>
          </div>
          <button type="button" tabIndex={-1} className="w-full mt-4 bg-pink-600 hover:bg-pink-700 text-white rounded-xl py-2.5 text-sm font-semibold">{t.br_pvContinue}</button>
          {brand.footer && <p className="mt-4 text-center text-[11px] text-gray-500 whitespace-pre-line break-words line-clamp-3">{brand.footer}</p>}
        </div>
      </div>

      {brand.staff && (
        <>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mt-2">{t.br_previewStaff}</p>
          <div style={{ ...vars, fontFamily }} className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-sm flex">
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
