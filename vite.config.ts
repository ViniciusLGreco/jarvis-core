import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { localBridgePlugin } from './dev/vite-local-bridge.ts'

// https://vite.dev/config/
export default defineConfig({
  worker: { format: 'es' },
  plugins: [vue(), localBridgePlugin()],
  envDir: false,
  envPrefix: [],
  clearScreen: false,
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    cors: false,
    fs: {
      strict: true,
      allow: [fileURLToPath(new URL('.', import.meta.url))],
      deny: [
        '.env',
        '.env.*',
        '**/.git/**',
        '**/.secrets/**',
        '**/secrets/**',
        '*.{crt,pem,key}',
      ],
    },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
