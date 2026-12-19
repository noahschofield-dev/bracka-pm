import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerLicense } from '@syncfusion/ej2-base'
import './styles/global.scss'
import App from './App.tsx'
import { applyPalette, readPalette } from './features/preferences/palettes'

// Must run before any Syncfusion component renders.
registerLicense(import.meta.env.VITE_SYNCFUSION_LICENSE_KEY ?? '')

// Before the first render, so the app never shows in the wrong colours.
applyPalette(readPalette())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
