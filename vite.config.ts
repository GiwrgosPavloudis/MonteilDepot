import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// Μεταβλητές που πρέπει να υπάρχουν σε production build: αλλιώς η εφαρμογή θα ξεκινούσε χωρίς Firebase.
// Το VITE_RECAPTCHA_SITE_KEY είναι το κλειδί reCAPTCHA Enterprise του App Check.
const REQUIRED_PRODUCTION_ENV = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_RECAPTCHA_SITE_KEY',
];

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  if (command === 'build' && mode === 'production') {
    const env = loadEnv(mode, process.cwd(), 'VITE_');
    const missing = REQUIRED_PRODUCTION_ENV.filter((key) => !env[key] && !process.env[key]);
    if (missing.length > 0) {
      throw new Error(`Το production build χρειάζεται: ${missing.join(', ')} (βλ. .env.example).`);
    }
  }
  return {
  build: {
    // Παλιά κινητά (Safari 15, παλιό Android WebView): το προεπιλεγμένο target του Vite είναι Safari 16.4+.
    target: ['es2020', 'safari15', 'chrome100'],
    cssTarget: ['safari15'],
  },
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
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
        // Το worker του pdf.js (~1.3MB) μπαίνει κι αυτό στην cache για εισαγωγή PDF χωρίς δίκτυο.
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      // Τα PNG παράγονται από το public/app-icon.svg με `node scripts/make-icons.mjs` (192/512 και maskable για Android, 180 για iPhone).
      includeAssets: ['app-icon.svg', 'favicon.svg', 'favicon-48.png', 'apple-touch-icon.png', 'pwa-192.png', 'pwa-512.png', 'pwa-maskable-512.png'],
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
        theme_color: '#000000',
        background_color: '#000000',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // Χωρίς στρογγυλεμένες γωνίες· το σήμα χωράει στη ζώνη ασφαλείας 80%.
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
    }),
  ],
};
});
