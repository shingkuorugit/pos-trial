import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { applyCachedBranding } from './utils/applyBranding.js'

// Paint the salon's colours before anything loads (no pink flash)
applyCachedBranding(window.location.pathname.startsWith('/book') ? 'book' : 'staff')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
