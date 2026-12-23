import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { daylistedApi } from './server/viteApiPlugin.ts'

// Server-only settings the API routes read from process.env. They come from the
// shell or from .env.local (git-ignored). None start with VITE_, so Vite never
// sends them to the browser.
const SERVER_ENV = ['ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL', 'OPENAI_API_KEY', 'OPENAI_MODEL'] as const

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '')
  for (const name of SERVER_ENV) {
    if (!process.env[name] && fileEnv[name]) process.env[name] = fileEnv[name]
  }

  return {
    plugins: [react(), tailwindcss(), daylistedApi()],
    server: {
      host: '127.0.0.1',
      port: 5173,
    },
    preview: {
      host: '127.0.0.1',
      port: 4173,
    },
  }
})
