import { initializeApp, getApps, getApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import { CustomProvider, getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import type { Functions } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import type { FirebaseStorage } from 'firebase/storage';


// Read config from Vite environment variables
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
};

const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.projectId &&
  firebaseConfig.apiKey !== 'YOUR_API_KEY'
);

// Πρέπει να ταιριάζει με το setGlobalOptions στο functions/src/index.ts.
const FUNCTIONS_REGION = 'europe-west1';

// VITE_FIREBASE_EMULATORS=true: τοπική δοκιμή με `firebase emulators:start`.
// Ποτέ σε production build (ούτε κατά λάθος: το `.env.emulator` φορτώνεται μόνο με `--mode emulator`).
const useEmulators = import.meta.env.VITE_FIREBASE_EMULATORS === 'true' && !import.meta.env.PROD;
// Θύρες των emulators (προεπιλογή: firebase.json). Αλλάζουν μόνο για δεύτερο σετ emulators δίπλα
// στο κανονικό, π.χ. για αυτόματες δοκιμές χωρίς να πειραχτούν τα τοπικά δεδομένα.
const emulatorPort = (value: string | undefined, fallback: number) => Number(value) || fallback;
const FIRESTORE_PORT = emulatorPort(import.meta.env.VITE_EMULATOR_FIRESTORE_PORT, 8080);
const AUTH_PORT = emulatorPort(import.meta.env.VITE_EMULATOR_AUTH_PORT, 9099);
const FUNCTIONS_PORT = emulatorPort(import.meta.env.VITE_EMULATOR_FUNCTIONS_PORT, 5001);
const STORAGE_PORT = emulatorPort(import.meta.env.VITE_EMULATOR_STORAGE_PORT, 9190);

// App Check (reCAPTCHA Enterprise).
// - Παραγωγή: ReCaptchaEnterpriseProvider με το VITE_RECAPTCHA_SITE_KEY (υποχρεωτικό στο build, βλ. vite.config.ts).
// - Emulators: οι emulators δεν έχουν backend App Check, άρα ένα debug token δεν μπορεί να ανταλλαχθεί (θα ζητούσε το
//   πραγματικό Google API και το script του reCAPTCHA). Ο provider δίνει ανυπόγραφο δοκιμαστικό token, που ο Functions
//   emulator δέχεται μόνο σε λειτουργία δοκιμών (FIREBASE_DEBUG_FEATURES=skipTokenVerification, βλ. tests/e2e/app-check.mjs).
// - Τοπική ανάπτυξη απέναντι σε πραγματικό project: μόνο σε dev server και μόνο αν οριστεί ρητά `VITE_APPCHECK_DEBUG_TOKEN`
//   (`true` = νέο token που τυπώνεται στην κονσόλα του browser, ή σταθερό UUID που έχει καταχωρηθεί στο Console).
const RECAPTCHA_SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY || '';
const APPCHECK_DEBUG_TOKEN: string | boolean | undefined = (() => {
  if (import.meta.env.PROD || useEmulators) return undefined;
  const fromEnv = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN;
  if (!fromEnv) return undefined;
  return fromEnv === 'true' ? true : fromEnv;
})();

const emulatorToken = () => {
  const encode = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const appId = firebaseConfig.appId || '1:000000000000:web:demo';
  const now = Math.floor(Date.now() / 1000);
  const payload = { app_id: appId, sub: appId, aud: [`projects/${firebaseConfig.projectId}`], iss: 'https://firebaseappcheck.googleapis.com/000000000000', iat: now, exp: now + 3600 };
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.`;
};

const appCheckProvider = () =>
  useEmulators
    ? new CustomProvider({ getToken: async () => ({ token: emulatorToken(), expireTimeMillis: Date.now() + 55 * 60 * 1000 }) })
    : new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY);

/**
 * Πρέπει να τρέξει ΠΡΙΝ από κάθε κλήση σε Firestore, Storage ή Functions: τα SDK παίρνουν το provider τη στιγμή που
 * δημιουργούνται. Αποτυχία (adblocker, χωρίς κλειδί, reCAPTCHA εκτός δικτύου) δεν ρίχνει την εφαρμογή: μόνο προειδοποίηση·
 * τα αιτήματα φεύγουν χωρίς token και τα απορρίπτει ο server μόνο αν έχει ενεργοποιηθεί το enforcement.
 */
const setupAppCheck = (firebaseApp: FirebaseApp) => {
  if (!useEmulators && !RECAPTCHA_SITE_KEY) {
    console.warn('App Check: λείπει το VITE_RECAPTCHA_SITE_KEY· τα αιτήματα θα φεύγουν χωρίς token.');
    return;
  }
  try {
    if (APPCHECK_DEBUG_TOKEN !== undefined) {
      (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = APPCHECK_DEBUG_TOKEN;
    }
    const appCheck = initializeAppCheck(firebaseApp, { provider: appCheckProvider(), isTokenAutoRefreshEnabled: true });
    // Αν δεν δοθεί token, το SDK ρίχνει σφάλμα στην ανάγνωση· το γράφουμε μία φορά, χωρίς να μπλοκάρει κανέναν.
    getToken(appCheck).catch((error: unknown) => console.warn('App Check: δεν δόθηκε token.', error));
  } catch (error) {
    console.warn('App Check: αποτυχία αρχικοποίησης.', error);
  }
};

/** Έλεγχος πριν το init: ανιχνεύει μόνο το σενάριο όπου το IndexedDB λείπει ή η πρόσβαση πετά σφάλμα. */
const hasIndexedDb = (): boolean => {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
};

// Χωρίς ρυθμίσεις το App δείχνει μόνο μήνυμα (`firebaseReady`), οπότε κανείς δεν τα διαβάζει κενά.
let app!: FirebaseApp;
let db!: Firestore;
let auth!: Auth;
let functions!: Functions;
let storage!: FirebaseStorage;
let firebaseReady = false;

if (isFirebaseConfigured) {
  try {
    const alreadyInitialized = getApps().length > 0;
    const firebaseApp = alreadyInitialized ? getApp() : initializeApp(firebaseConfig);
    if (!alreadyInitialized) setupAppCheck(firebaseApp);
    let firestore: Firestore;
    try {
      firestore = initializeFirestore(firebaseApp, {
        // Τα προαιρετικά πεδία (description, supplier, note) έρχονται ως undefined·
        // χωρίς αυτό η Firestore απορρίπτει ολόκληρη την εγγραφή.
        ignoreUndefinedProperties: true,
        // Χωρίς IndexedDB (ιδιωτική περιήγηση, αποκλεισμένα δεδομένα) η cache μένει στη μνήμη: δουλεύει, αλλά χωρίς offline.
        localCache: hasIndexedDb()
          ? persistentLocalCache({ tabManager: persistentMultipleTabManager() })
          : memoryLocalCache(),
      });
      if (useEmulators) connectFirestoreEmulator(firestore, '127.0.0.1', FIRESTORE_PORT);
    } catch {
      // If already initialized
      firestore = getFirestore(firebaseApp);
    }

    const firebaseAuth = getAuth(firebaseApp);
    const firebaseFunctions = getFunctions(firebaseApp, FUNCTIONS_REGION);
    const firebaseStorage = getStorage(firebaseApp);
    // Λήψη φωτογραφίας (getBlob): χωρίς δίκτυο το μήνυμα «δεν φορτώνει» να φαίνεται σε δευτερόλεπτα,
    // όχι μετά από 2 λεπτά επαναλήψεων. Το ανέβασμα έχει δικό του όριο (maxUploadRetryTime).
    firebaseStorage.maxOperationRetryTime = 5_000;
    if (useEmulators) {
      connectAuthEmulator(firebaseAuth, `http://127.0.0.1:${AUTH_PORT}`, { disableWarnings: true });
      connectFunctionsEmulator(firebaseFunctions, '127.0.0.1', FUNCTIONS_PORT);
      connectStorageEmulator(firebaseStorage, '127.0.0.1', STORAGE_PORT);
    }

    app = firebaseApp;
    db = firestore;
    auth = firebaseAuth;
    functions = firebaseFunctions;
    storage = firebaseStorage;
    firebaseReady = true;
  } catch (error) {
    console.warn('Firebase initialization error:', error);
  }
}

export { app, db, auth, functions, storage, firebaseReady };
