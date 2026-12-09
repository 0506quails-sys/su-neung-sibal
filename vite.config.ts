import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { buildPwa } from './pwa/build.ts'

export default defineConfig(({ command, isPreview }) => ({
  plugins: [react(), buildPwa()],
  base: command === 'build' || isPreview ? '/su-neung-sibal/' : '/',
  server: { host: '0.0.0.0', port: 3000, strictPort: true },
  preview: { host: '0.0.0.0' },
}))
