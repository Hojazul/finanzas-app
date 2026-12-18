import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { appStartElapsed, observeLongTasks, recordSample } from './lib/perf.js'

// La app maneja su propio scroll por sección: el navegador no debe restaurar
// la posición anterior al recargar.
if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual'
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
)

// Fase 0: línea base. "app.ready" = desde que arranca el bundle hasta el
// primer frame pintado con la app montada.
requestAnimationFrame(() => {
  requestAnimationFrame(() => recordSample('app.ready', appStartElapsed()))
  observeLongTasks()
})
