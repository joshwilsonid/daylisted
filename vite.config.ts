import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { daylistedApi } from './server/viteApiPlugin.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), daylistedApi()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
})
