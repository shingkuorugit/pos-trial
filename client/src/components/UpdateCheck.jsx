import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { BUILD_SHA } from '../version.js'

/**
 * Under the version line in Settings → Salon: checks /version.json (written by
 * vite.config.js on every build) and offers a refresh when a newer deploy is live
 * but this tab is still running the old one. Checks on open, every 5 minutes and
 * when the tab comes back. Shows nothing in local dev (no build stamp).
 */
export default function UpdateCheck() {
  const { t } = useLanguage()
  const [latest, setLatest] = useState(null)

  useEffect(() => {
    let alive = true
    const check = () => fetch('/version.json', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(v => { if (alive && v?.version) setLatest(v) })
      .catch(() => {})
    check()
    const id = setInterval(check, 5 * 60000)
    window.addEventListener('focus', check)
    return () => { alive = false; clearInterval(id); window.removeEventListener('focus', check) }
  }, [])

  if (!latest || !BUILD_SHA) return null
  const when = latest.builtAt ? new Date(latest.builtAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''

  return (
    <div className="mt-2 flex justify-center text-xs">
      {latest.version !== BUILD_SHA ? (
        <button type="button" onClick={() => window.location.reload()}
          className="inline-flex items-center gap-1.5 rounded-full bg-pink-50 border border-pink-200 text-pink-700 px-3 py-1 font-medium hover:bg-pink-100">
          <RefreshCw size={12} /> {fill(t.set_versionNewer, { v: latest.version, date: when })}
        </button>
      ) : (
        <p className="text-green-600">{t.set_versionLatest}</p>
      )}
    </div>
  )
}
