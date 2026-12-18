import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Forward API calls to the Node server so the browser only talks to one origin
    // (keeps auth cookies same-origin, no CORS needed in development).
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
})
