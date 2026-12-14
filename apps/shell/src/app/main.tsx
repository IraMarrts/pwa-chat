import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PwaStatus } from '@/app/providers/PwaStatus'
import { App } from '@/app/router/App'
import '@/app/styles/global.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PwaStatus />
    <App />
  </StrictMode>,
)
