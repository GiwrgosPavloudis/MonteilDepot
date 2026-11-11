// Πού γράφει ένα script: emulator ή παραγωγή, και τίποτα ασαφές. Το χρησιμοποιούν το create-organization, το
// set-role και τα σενάρια browser (tests/e2e/orgs.mjs).
//
//   Emulator:  FIRESTORE_EMULATOR_HOST και FIREBASE_AUTH_EMULATOR_HOST, και τα δύο. Με ένα μόνο, το άλλο θα έγραφε
//              στην παραγωγή: το script αρνείται. Project: GCLOUD_PROJECT, αλλιώς demo-stocktracer.
//   Παραγωγή:  κανένα από τα δύο, και ρητό GCLOUD_PROJECT (όχι demo-…), με GOOGLE_APPLICATION_CREDENTIALS.
import './require-node.mjs';

export const DEMO_PROJECT = 'demo-stocktracer';

/** Αποφασίζει από τις μεταβλητές περιβάλλοντος, χωρίς να συνδεθεί πουθενά. Πετά σφάλμα αν δεν είναι σαφές. */
export const resolveTarget = (env = process.env) => {
  const firestore = env.FIRESTORE_EMULATOR_HOST?.trim();
  const auth = env.FIREBASE_AUTH_EMULATOR_HOST?.trim();
  const project = env.GCLOUD_PROJECT?.trim();

  if (firestore || auth) {
    if (!firestore || !auth) {
      throw new Error(
        'Για τον emulator χρειάζονται και τα δύο: FIRESTORE_EMULATOR_HOST και FIREBASE_AUTH_EMULATOR_HOST. ' +
          'Με ένα μόνο, το άλλο θα έγραφε στην παραγωγή.'
      );
    }
    const name = project || DEMO_PROJECT;
    return { emulator: true, project: name, description: `emulator (Firestore ${firestore}, Auth ${auth}), project ${name}` };
  }

  if (!project) {
    throw new Error(
      'Δεν είναι σαφές πού θα γράψει. Για τον emulator: FIRESTORE_EMULATOR_HOST και FIREBASE_AUTH_EMULATOR_HOST. ' +
        'Για την παραγωγή: GCLOUD_PROJECT=<project> (και GOOGLE_APPLICATION_CREDENTIALS).'
    );
  }
  if (project.startsWith('demo-')) {
    throw new Error(`Το project «${project}» είναι δοκιμαστικό (demo-): τρέχει μόνο με τους emulators.`);
  }
  return { emulator: false, project, description: `ΠΑΡΑΓΩΓΗ, project ${project}` };
};

/** Συνδέεται στο σημείο που αποφάσισε το `resolveTarget`. */
export const connect = async (target = resolveTarget()) => {
  const { initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = initializeApp({ projectId: target.project }, `stocktracer-script-${Date.now()}`);
  return { ...target, db: getFirestore(app), auth: getAuth(app) };
};
