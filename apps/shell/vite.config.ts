import { fileURLToPath } from 'node:url'
import { VitePWA } from 'vite-plugin-pwa'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  server: {
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.chat-data/**'],
    },
    proxy: {
      '/profile-remote/': {
        target: 'http://127.0.0.1:4174',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/profile-remote/, ''),
      },
      '/api': { target: 'http://127.0.0.1:3001', ws: true },
    },
  },
  plugins: [
    react(),
    VitePWA({
      injectRegister: false,
      registerType: 'prompt',
      manifest: {
        id: '/',
        start_url: '/',
        scope: '/',
        lang: 'ru',
        name: 'Web Telegram',
        short_name: 'Web Telegram',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#24263f',
        icons: [
          {
            src: '/icons/plane-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/plane-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/plane-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css,png,svg,webmanifest}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/profile-remote\//,
          /^\/runtime-config\.json$/,
          /^\/api(?:\/|$)/,
        ],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin &&
              (url.pathname === '/runtime-config.json' ||
                url.pathname === '/profile-remote/remoteEntry.js'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'profile-entry-v1',
              networkTimeoutSeconds: 4,
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.startsWith('/profile-remote/assets/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'profile-assets-v1',
              expiration: { maxEntries: 60, maxAgeSeconds: 604800 },
            },
          },
        ],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@contracts/realtime': fileURLToPath(
        new URL('../../packages/realtime-contract/index.ts', import.meta.url),
      ),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
