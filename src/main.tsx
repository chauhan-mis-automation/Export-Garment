import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { logClientError } from './lib/admin'

// Module 20: error logs — app mein koi bhi crash Admin → Security → Error logs mein dikhega
window.addEventListener('error', (e) => logClientError(e.message || 'Error', e.error?.stack))
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason as { message?: string; stack?: string } | undefined
  logClientError(r?.message ?? String(e.reason), r?.stack)
})

// Number box par mouse-wheel se value chupke se na badle (page scroll karte waqt)
document.addEventListener(
  'wheel',
  () => {
    const el = document.activeElement
    if (el instanceof HTMLInputElement && el.type === 'number') el.blur()
  },
  { passive: true },
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
