import { Link, useLocation } from 'react-router-dom'

/**
 * Tabs that link between closely related pages (e.g. Reports → Sales /
 * Bookings / Close history / Slip report), so they share one nav item.
 * tabs: [{ to, label, match? }] — `match(location)` overrides the active test
 * (default: same pathname and, if `to` has a ?query, the same query).
 */
export default function PageTabs({ tabs, className = '' }) {
  const location = useLocation()
  const isActive = tab => {
    if (tab.match) return tab.match(location)
    const [path, query] = tab.to.split('?')
    if (location.pathname !== path) return false
    if (!query) return true
    const want = new URLSearchParams(query)
    const have = new URLSearchParams(location.search)
    return [...want.entries()].every(([k, v]) => have.get(k) === v)
  }
  return (
    <div className={`flex gap-1 overflow-x-auto border-b border-gray-200 mb-6 ${className}`} role="tablist">
      {tabs.map(tab => {
        const active = isActive(tab)
        return (
          <Link key={tab.to} to={tab.to} role="tab" aria-selected={active}
            className={`px-4 py-2 -mb-px text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              active ? 'border-pink-600 text-pink-700' : 'border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300'
            }`}>
            {tab.label}
          </Link>
        )
      })}
    </div>
  )
}
