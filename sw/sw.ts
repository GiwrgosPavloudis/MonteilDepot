/// <reference lib="webworker" />
/**
 * Service worker της εφαρμογής (vite-plugin-pwa, strategy `injectManifest`):
 * - precache + offline άνοιγμα (όπως πριν με το generateSW),
 * - εμφάνιση Web Push ειδοποιήσεων Διαχειριστών (Firebase Cloud Messaging, data messages).
 *
 * Δεν φορτώνουμε το SDK του FCM εδώ: τα μηνύματα έρχονται ως data (`title`, `body`, `tag`,
 * `url` — βλ. functions/src/notifications.ts) και τα εμφανίζουμε εμείς. Στο iPhone κάθε push
 * ΠΡΕΠΕΙ να εμφανίζει ειδοποίηση, οπότε δεν υπάρχει περίπτωση «σιωπηλού» μηνύματος.
 */
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare let self: ServiceWorkerGlobalScope;

// Αυτόματη ενημέρωση (registerType: 'autoUpdate').
self.skipWaiting();
clientsClaim();

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// SPA: κάθε πλοήγηση ανοίγει το index.html από την cache (και χωρίς δίκτυο).
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

interface PushPayload {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
}

/** FCM: `{ data: {...} }` (data message) ή `{ notification: {...} }`· δεχόμαστε και τα δύο. */
const readPayload = (event: PushEvent): PushPayload => {
  try {
    const json = event.data?.json() as { data?: PushPayload; notification?: PushPayload } | undefined;
    return { ...(json?.notification ?? {}), ...(json?.data ?? {}) };
  } catch {
    return { body: event.data?.text() };
  }
};

self.addEventListener('push', (event) => {
  const payload = readPayload(event);
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Monteil Depot', {
      body: payload.body || '',
      tag: payload.tag,
      icon: '/pwa-192.png',
      badge: '/pwa-192.png',
      lang: 'el',
      data: { url: payload.url || '/' },
    })
  );
});

// Πάτημα στην ειδοποίηση: φέρνει μπροστά την ανοιχτή εφαρμογή (στη σωστή καρτέλα) ή την ανοίγει.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Μόνο URL του δικού μας origin· οτιδήποτε άλλο (απόλυτο URL, javascript:, κ.λπ.) γίνεται «/».
  const requested = (event.notification.data as { url?: string } | undefined)?.url || '/';
  let target = new URL('/', self.location.origin);
  try {
    const parsed = new URL(requested, self.location.origin);
    if (parsed.origin === self.location.origin) target = parsed;
  } catch {
    // άκυρο URL: μένει το «/»
  }
  const url = target.href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (existing) {
        await existing.focus();
        existing.postMessage({ type: 'open-url', url });
        return;
      }
      await self.clients.openWindow(url);
    })()
  );
});
