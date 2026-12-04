import { List, Grid3x3, LayoutGrid, Square } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { VIEWS } from '../../utils/viewSize.mjs'

const ICONS = { list: List, small: Grid3x3, medium: LayoutGrid, large: Square }

/** List / Small / Medium / Large tile size — four icon buttons, remembered per device. */
export default function ViewSwitch({ view, onChange }) {
  const { t } = useLanguage()
  const label = { list: t.wk_viewList, small: t.wk_viewSmall, medium: t.wk_viewMedium, large: t.wk_viewLarge }
  return (
    <div role="group" aria-label={t.wk_viewTitle} className="inline-flex rounded-xl border-2 border-gray-200 bg-white overflow-hidden">
      {VIEWS.map(v => {
        const Icon = ICONS[v]
        return (
          <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={view === v} aria-label={label[v]} title={label[v]}
            className={`w-10 min-h-11 flex items-center justify-center select-none ${view === v ? 'bg-pink-600 text-white' : 'text-gray-600 hover:bg-gray-100 active:bg-gray-100'}`}>
            <Icon size={20} />
          </button>
        )
      })}
    </div>
  )
}
