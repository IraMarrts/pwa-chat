import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { federation } from '@module-federation/vite'

const root = fileURLToPath(new URL('.', import.meta.url))
export default defineConfig({
  root,
  base: './',
  plugins: [
    federation({
      name: 'profile',
      filename: 'remoteEntry.js',
      manifest: true,
      dts: false,
      exposes: {
        './ProfilePage': fileURLToPath(
          new URL('./src/ProfilePage.tsx', import.meta.url),
        ),
      },
      shared: {
        react: { singleton: true, requiredVersion: '^19.1.0', import: false },
        'react-dom': {
          singleton: true,
          requiredVersion: '^19.1.0',
          import: false,
        },
      },
    }),
  ],
  build: { target: 'es2022' },
  server: { port: 4174, strictPort: true },
  preview: { host: '127.0.0.1', port: 4174, strictPort: true, cors: true },
})
