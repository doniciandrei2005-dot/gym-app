import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        name: 'Gym',
        short_name: 'Gym',
        description: 'Training, body and recovery tracker',
        start_url: '/',
        display: 'standalone',
        background_color: '#0e1013',
        theme_color: '#0e1013',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // usda-foods.json (~260 KB compressed) and the barcode reader's .wasm (~1 MB) are precached, so search
        // and scanning (of foods already saved) work offline.
        globPatterns: ['**/*.{js,css,html,png,svg,webp,json,wasm}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
        // Never cache API calls: data always comes live from Supabase (offline queue comes in step 4).
        navigateFallbackDenylist: [/^\/api/],
        // Rest-over notifications (push) are handled by this small extra file.
        importScripts: ['push-sw.js'],
      },
    }),
  ],
});
