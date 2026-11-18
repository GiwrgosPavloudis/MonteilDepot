import { initializeApp, getApps, getApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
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

// Χωρίς ρυθμίσεις το App δείχνει μόνο μήνυμα (`firebaseReady`), οπότε κανείς δεν τα διαβάζει κενά.
let app!: FirebaseApp;
let db!: Firestore;
let auth!: Auth;
let functions!: Functions;
let storage!: FirebaseStorage;
let firebaseReady = false;

if (isFirebaseConfigured) {
  try {
    const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    let firestore: Firestore;
    try {
      firestore = initializeFirestore(firebaseApp, {
        // Τα προαιρετικά πεδία (description, supplier, note) έρχονται ως undefined·
        // χωρίς αυτό η Firestore απορρίπτει ολόκληρη την εγγραφή.
        ignoreUndefinedProperties: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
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
