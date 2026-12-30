import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/globals.css'
import { env } from '@/lib/env'

// Drop a service worker / precache from an older build before rendering, so a
// fresh deployment always shows the new UI on the first reload.
const BUILD_KEY = 'salesmgt:build-version'
try {
  const previous = localStorage.getItem(BUILD_KEY)
  if (previous && previous !== __BUILD_VERSION__ && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.getRegistrations().then(async (regs) => {
      await Promise.all(regs.map((reg) => reg.unregister()))
      if ('caches' in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map((key) => caches.delete(key)))
      }
      localStorage.setItem(BUILD_KEY, __BUILD_VERSION__)
      window.location.reload()
    })
  } else {
    localStorage.setItem(BUILD_KEY, __BUILD_VERSION__)
  }
} catch {
  // Ignore storage errors (private mode / disabled storage).
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

requestAnimationFrame(() => {
  const splash = document.getElementById('app-splash')
  if (!splash) return
  splash.classList.add('app-splash--hidden')
  splash.addEventListener('transitionend', () => splash.remove(), { once: true })
  window.setTimeout(() => splash.remove(), 800)
})

if (env.enablePwa && 'serviceWorker' in navigator) {
  if (env.isDev) {
    // In development a service worker registered by a previous `preview`/deploy
    // on the same origin can serve a stale bundle. Drop it so HMR is always live.
    void navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => void reg.unregister())
    })
    if ('caches' in window) {
      void caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    }
  } else {
    void import('virtual:pwa-register').then(({ registerSW }) => {
      registerSW({ immediate: true })
    })
  }
}