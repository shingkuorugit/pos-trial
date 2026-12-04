import { useLanguage } from '../context/LanguageContext'

/**
 * Tiếng Việt / English switch, remembered per device.
 *  big     — one large button (top of the checkout; touch-friendly)
 *  compact — one button showing the language you would switch TO (app header)
 */
export default function LanguageToggle({ variant = 'compact', className = '' }) {
  const { lang, toggle, t } = useLanguage()

  if (variant === 'big') {
    // One button showing the language you would switch TO.
    return (
      <button type="button" onClick={toggle} title={t.wk_langTitle}
        className={`min-h-11 px-4 rounded-xl border-2 border-gray-200 bg-white text-base font-bold text-gray-700 select-none hover:bg-gray-100 active:bg-gray-100 ${className}`}>
        {lang === 'en' ? t.wk_langVi : t.wk_langEn}
      </button>
    )
  }

  return (
    <button
      type="button" onClick={toggle}
      title={t.wk_langTitle}
      className={`text-sm font-semibold px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 transition-colors select-none ${className}`}
    >
      {lang === 'en' ? t.wk_langVi : t.wk_langEn}
    </button>
  )
}
