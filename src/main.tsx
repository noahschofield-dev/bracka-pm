import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerLicense } from '@syncfusion/ej2-base'
import './styles/global.scss'
import App from './App.tsx'

// Must run before any Syncfusion component renders.
registerLicense(import.meta.env.VITE_SYNCFUSION_LICENSE_KEY ?? '')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
