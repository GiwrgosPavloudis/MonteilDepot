/**
 * Web Push (Firebase Cloud Messaging) για τους Διαχειριστές: εγγραφή/διαγραφή αυτής της συσκευής.
 * Τα tokens αποθηκεύονται στο notificationSettings/{uid}.tokens (μία εγγραφή ανά συσκευή) και
 * τα χρησιμοποιεί ο server (functions/src/notifications.ts). Τις ειδοποιήσεις τις εμφανίζει ο
 * service worker της εφαρμογής (sw/sw.ts).
 *
 * iPhone: λειτουργεί μόνο από iOS 16.4 και μόνο όταν η εφαρμογή έχει προστεθεί στην αρχική
 * οθόνη από το Safari και ανοίγει από εκεί· η άδεια ζητείται μόνο μετά από πάτημα κουμπιού.
 */
import { arrayRemove, arrayUnion, serverTimestamp, setDoc } from 'firebase/firestore';
import { dataDoc } from './firestorePaths';
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';

import { app, db, isFirebaseConfigured } from './firebase';

// Δημόσιο κλειδί Web Push (Firebase Console → Project settings → Cloud Messaging → Web Push certificates).
const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY || '';
// Ποιο token ανήκει σε αυτή τη συσκευή (για την ένδειξη «ενεργές σε αυτή τη συσκευή» και τη διαγραφή).
const DEVICE_TOKEN_KEY = 'stocktracer_push_token_v1';

export type PushSupport =
  | 'ready' // υποστηρίζεται — μπορεί να ζητηθεί άδεια
  | 'ios-install' // iPhone/iPad σε Safari: πρώτα «Προσθήκη στην οθόνη αφετηρίας»
  | 'unsupported' // ο browser δεν υποστηρίζει Web Push
  | 'not-configured'; // λείπει Firebase ή VAPID key

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  Boolean((navigator as { standalone?: boolean }).standalone);

export const getPushSupport = async (): Promise<PushSupport> => {
  if (!isFirebaseConfigured || !app || !db || !VAPID_KEY) return 'not-configured';
  // Στο iPhone το PushManager υπάρχει μόνο στην εγκατεστημένη εφαρμογή.
  if (isIos() && !isStandalone()) return 'ios-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'unsupported';
  }
  return (await isSupported().catch(() => false)) ? 'ready' : 'unsupported';
};

export const getPermission = (): NotificationPermission | 'unsupported' =>
  'Notification' in window ? Notification.permission : 'unsupported';

export const getDeviceToken = (): string | null => {
  try {
    return localStorage.getItem(DEVICE_TOKEN_KEY);
  } catch {
    return null;
  }
};

const serviceWorkerReady = (): Promise<ServiceWorkerRegistration> =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Ο service worker δεν είναι ενεργός (π.χ. σε λειτουργία ανάπτυξης).')), 10000)
    ),
  ]);

/** Ζητά άδεια (πρέπει να καλείται από πάτημα κουμπιού) και εγγράφει τη συσκευή. */
export const enablePush = async (uid: string): Promise<string> => {
  if (!app || !db) throw new Error('Δεν υπάρχει σύνδεση με Firebase.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Οι ειδοποιήσεις είναι μπλοκαρισμένες. Επιτρέψτε τες από τις ρυθμίσεις της συσκευής.'
        : 'Δεν δόθηκε άδεια για ειδοποιήσεις.'
    );
  }
  const token = await getToken(getMessaging(app), {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: await serviceWorkerReady(),
  });
  await setDoc(
    dataDoc(db, 'notificationSettings', uid),
    { tokens: arrayUnion(token), updatedAt: serverTimestamp() },
    { merge: true }
  );
  try {
    localStorage.setItem(DEVICE_TOKEN_KEY, token);
  } catch {
    // χωρίς localStorage απλώς δεν θυμόμαστε ότι αυτή η συσκευή είναι εγγεγραμμένη
  }
  return token;
};

/** Σταματά τις ειδοποιήσεις σε αυτή τη συσκευή (οι άλλες συσκευές του χρήστη δεν επηρεάζονται). */
export const disablePush = async (uid: string): Promise<void> => {
  const token = getDeviceToken();
  if (db && token) {
    await setDoc(
      dataDoc(db, 'notificationSettings', uid),
      { tokens: arrayRemove(token), updatedAt: serverTimestamp() },
      { merge: true }
    );
  }
  if (app) await deleteToken(getMessaging(app)).catch(() => undefined);
  try {
    localStorage.removeItem(DEVICE_TOKEN_KEY);
  } catch {
    // ignore
  }
};
