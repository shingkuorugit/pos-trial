import { useEffect, useRef, useState, useCallback } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'

/**
 * Floating save bar pinned to the bottom of the browser on settings pages, so
 * Save is always one tap away. Always visible: greyed with "All changes saved"
 * when clean, pink once something changed. Warns before leaving with unsaved
 * edits. Renders its own spacer so page content isn't hidden behind it.
 */
export default function SaveBar({ dirty, saving, saved, error, onSave, onDiscard, count }) {
  const { t } = useLanguage()

  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const status = error
    ? <span className="text-red-600">{error}</span>
    : dirty
      ? <span className="text-gray-900 font-semibold">{count > 1 ? fill(t.sb_unsavedN, { n: count }) : t.sb_unsaved}</span>
      : saved
        ? <span className="text-green-700 inline-flex items-center gap-1"><Check size={14} /> {t.sb_saved}</span>
        : <span className="text-gray-400">{t.sb_allSaved}</span>

  return (
    <>
      <div className="h-20" aria-hidden />
      <div style={{ left: 'var(--app-sidebar-w, 0px)' }} className={`fixed bottom-0 right-0 z-30 border-t shadow-[0_-2px_8px_rgba(0,0,0,0.06)] transition-colors ${dirty ? 'bg-pink-50 border-pink-200' : 'bg-white border-gray-200'}`}>
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <p className="text-sm min-w-0 truncate">{status}</p>
          <div className="flex items-center gap-2 shrink-0">
            {onDiscard && dirty && (
              <button type="button" onClick={onDiscard} disabled={saving}
                className="border border-gray-300 bg-white text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50">
                {t.sb_discard}
              </button>
            )}
            <button type="button" onClick={onSave} disabled={!dirty || saving}
              className="flex items-center gap-2 bg-pink-600 text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 disabled:bg-gray-300 disabled:cursor-not-allowed">
              {saving && <Loader2 size={15} className="animate-spin" />} {t.sb_save}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

/** Saving state for SaveBar: run(fn) shows spinner → "Saved" (or the error). */
export function useSaveStatus() {
  const [status, setStatus] = useState({ saving: false, saved: false, error: '' })
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const run = useCallback(async fn => {
    setStatus({ saving: true, saved: false, error: '' })
    try {
      await fn()
      setStatus({ saving: false, saved: true, error: '' })
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setStatus(s => ({ ...s, saved: false })), 2500)
      return true
    } catch (err) {
      setStatus({ saving: false, saved: false, error: err?.message || String(err) })
      return false
    }
  }, [])
  const clearError = useCallback(() => setStatus(s => (s.error ? { ...s, error: '' } : s)), [])
  return [status, run, clearError]
}

/**
 * Several independent sections on one page sharing one SaveBar. Each section
 * calls report(key, dirty, save) on every render (cheap: only re-renders when
 * its dirty flag flips); saveAll() runs the dirty sections' save() in order
 * and stops at the first error (save() throws to report one).
 */
export function useSaveGroup() {
  const savers = useRef({})
  const discarders = useRef({})
  const [dirtyMap, setDirtyMap] = useState({})
  const [status, run] = useSaveStatus()

  const report = useCallback((key, dirty, save, discard) => {
    savers.current[key] = save
    discarders.current[key] = discard
    setDirtyMap(m => (!!m[key] === !!dirty ? m : { ...m, [key]: !!dirty }))
  }, [])

  const keys = Object.keys(dirtyMap).filter(k => dirtyMap[k])
  const saveAll = () => run(async () => { for (const k of keys) await savers.current[k]?.() })
  const discardAll = () => { for (const k of keys) discarders.current[k]?.() }
  return { report, saveAll, discardAll, dirty: keys.length > 0, count: keys.length, ...status }
}
