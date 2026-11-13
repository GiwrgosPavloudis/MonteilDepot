import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Δικός μας service worker (sw/sw.ts): precache όπως πριν + εμφάνιση Web Push ειδοποιήσεων.
      strategies: 'injectManifest',
      srcDir: 'sw',
      filename: 'sw.ts',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        // Το worker του pdf.js (~1.3MB) μπαίνει κι αυτό στην cache για εισαγωγή PDF χωρίς δίκτυο.
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      // Τα PNG παράγονται από το public/app-icon.svg (192/512 για Android, 180 για iPhone).
      includeAssets: ['app-icon.svg', 'apple-touch-icon.png', 'pwa-192.png', 'pwa-512.png'],
      manifest: {
        id: '/',
        name: 'Monteil Depot',
        short_name: 'Monteil Depot',
        description: 'Monteil Depot — αναφορές αποθέματος για εταιρεία καθαρισμού χώρων',
        lang: 'el',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#08090b',
        background_color: '#08090b',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // Το σχήμα χωράει στη ζώνη ασφαλείας 80%, άρα το ίδιο αρχείο κάνει και για maskable.
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
    }),
  ],
});
