import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@contracts/realtime': fileURLToPath(
        new URL('./packages/realtime-contract/index.ts', import.meta.url),
      ),
      '@': fileURLToPath(new URL('./apps/shell/src', import.meta.url)),
    },
  },
})
