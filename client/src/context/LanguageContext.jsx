import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { en, vi } from '../utils/translations.js'
import { svcName as pickSvcName } from '../utils/serviceName.mjs'

const LanguageContext = createContext()

function readLang() {
  try { return localStorage.getItem('lang') === 'vi' ? 'vi' : 'en' } catch { return 'en' }
}

export function LanguageProvider({ children }) {
  // Remembered per device (localStorage), so the reception iPad stays in its language.
  const [lang, setLangState] = useState(readLang)

  const setLang = useCallback(next => {
    const v = next === 'vi' ? 'vi' : 'en'
    setLangState(v)
    try { localStorage.setItem('lang', v) } catch { /* private mode: works for this session only */ }
  }, [])
  const toggle = useCallback(() => setLang(lang === 'en' ? 'vi' : 'en'), [lang, setLang])

  useEffect(() => { document.documentElement.lang = lang }, [lang])

  const t = lang === 'vi' ? vi : en
  const svcName = useCallback(s => pickSvcName(s, lang), [lang])

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggle, t, svcName }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  return useContext(LanguageContext)
}
