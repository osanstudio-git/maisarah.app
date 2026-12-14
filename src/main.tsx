import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n'
import App from './App.tsx'

// After a new version is published, an already open tab may ask for a page file that no longer
// exists. Reload once to get the new version (not in a loop, and not when offline).
window.addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('maisarah_reloaded_at') || 0);
  if (navigator.onLine && Date.now() - last > 60_000) {
    sessionStorage.setItem('maisarah_reloaded_at', String(Date.now()));
    window.location.reload();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
