import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { applyCachedBranding } from './utils/applyBranding.js'
import { openDatePickerOnClick } from './utils/datePickerClick.js'

// Paint the salon's colours before anything loads (no pink flash)
applyCachedBranding(window.location.pathname.startsWith('/book') ? 'book' : 'staff')

// Whole date box opens the calendar, not just its icon
openDatePickerOnClick()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
