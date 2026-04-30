import { createContext, useContext, useState } from 'react'
import { en, vi } from '../utils/translations.js'

const LanguageContext = createContext()

export function LanguageProvider({ children }) {
  const [lang, setLang] = useState(() => localStorage.getItem('lang') || 'en')

  function toggle() {
    setLang(l => {
      const next = l === 'en' ? 'vi' : 'en'
      localStorage.setItem('lang', next)
      return next
    })
  }

  const t = lang === 'vi' ? vi : en

  return (
    <LanguageContext.Provider value={{ lang, toggle, t }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  return useContext(LanguageContext)
}
