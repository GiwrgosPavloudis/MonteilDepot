// Πού γράφει ένα script: emulator ή παραγωγή, και τίποτα ασαφές. Το χρησιμοποιούν το create-organization, το
// set-role και τα σενάρια browser (tests/e2e/orgs.mjs).
//
//   Emulator:  FIRESTORE_EMULATOR_HOST και FIREBASE_AUTH_EMULATOR_HOST, και τα δύο. Με ένα μόνο, το άλλο θα έγραφε
//              στην παραγωγή: το script αρνείται. Project: GCLOUD_PROJECT, αλλιώς demo-stocktracer.
//   Παραγωγή:  κανένα από τα δύο, και ρητό GCLOUD_PROJECT (όχι demo-…), με GOOGLE_APPLICATION_CREDENTIALS.
import './require-node.mjs';

export const DEMO_PROJECT = 'demo-stocktracer';

/**
 * Αποφασίζει από τις μεταβλητές περιβάλλοντος, χωρίς να συνδεθεί πουθενά. Πετά σφάλμα αν δεν είναι σαφές.
 *
 * `{ storage: true }` (scripts που αγγίζουν και το Storage): στον emulator χρειάζεται και το
 * FIREBASE_STORAGE_EMULATOR_HOST, και στην παραγωγή δεν επιτρέπεται. Ο κάδος: FIREBASE_STORAGE_BUCKET, αλλιώς ο
 * προεπιλεγμένος του project (`<project>.firebasestorage.app`· στον emulator `<project>.appspot.com`).
 */
export const resolveTarget = (env = process.env, { storage = false } = {}) => {
  const firestore = env.FIRESTORE_EMULATOR_HOST?.trim();
  const auth = env.FIREBASE_AUTH_EMULATOR_HOST?.trim();
  const storageHost = env.FIREBASE_STORAGE_EMULATOR_HOST?.trim();
  const project = env.GCLOUD_PROJECT?.trim();
  const bucketName = env.FIREBASE_STORAGE_BUCKET?.trim();

  if (firestore || auth || (storage && storageHost)) {
    if (!firestore || !auth) {
      throw new Error(
        'Για τον emulator χρειάζονται και τα δύο: FIRESTORE_EMULATOR_HOST και FIREBASE_AUTH_EMULATOR_HOST. ' +
          'Με ένα μόνο, το άλλο θα έγραφε στην παραγωγή.'
      );
    }
    if (storage && !storageHost) {
      throw new Error('Για τον emulator χρειάζεται και το FIREBASE_STORAGE_EMULATOR_HOST: αλλιώς το Storage θα ήταν της παραγωγής.');
    }
    const name = project || DEMO_PROJECT;
    const bucket = storage ? bucketName || `${name}.appspot.com` : undefined;
    const hosts = `Firestore ${firestore}, Auth ${auth}${storage ? `, Storage ${storageHost}` : ''}`;
    return { emulator: true, project: name, bucket, description: `emulator (${hosts}), project ${name}` };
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
  const bucket = storage ? bucketName || `${project}.firebasestorage.app` : undefined;
  return { emulator: false, project, bucket, description: `ΠΑΡΑΓΩΓΗ, project ${project}${bucket ? `, κάδος ${bucket}` : ''}` };
};

/**
 * Το υποχρεωτικό `--org <οργανισμός>` των scripts που γράφουν σε έναν οργανισμό: το id του οργανισμού (νέοι
 * οργανισμοί) ή ο παλιός κωδικός οργανισμού (όσοι έχουν ακόμη `orgCodes`). Επιστρέφει `key` (όπως δόθηκε, χωρίς
 * κενά στις άκρες· τα id έχουν κεφαλαία), `orgCode` (ο κανονικοποιημένος παλιός κωδικός, ή '' αν δεν μοιάζει με
 * κωδικό) και τα υπόλοιπα ορίσματα. null αν λείπει.
 */
export const takeOrgArg = async (args) => {
  const { isValidOrgCode, isValidOrgId, normalizeOrgCode } = await import('../src/org-logic.ts');
  const at = args.indexOf('--org');
  if (at < 0) return null;
  const key = String(args[at + 1] ?? '').trim();
  const orgCode = normalizeOrgCode(key);
  if (!key || !(isValidOrgId(key) || (orgCode && isValidOrgCode(orgCode)))) return null;
  return { key, orgCode: orgCode && isValidOrgCode(orgCode) ? orgCode : '', rest: args.filter((_, i) => i !== at && i !== at + 1) };
};

/**
 * Το id του οργανισμού: πρώτα ως παλιός κωδικός (`orgCodes`, που μπορεί να μην υπάρχει), μετά ως id του
 * `organizations/{id}`. Αλλιώς σφάλμα.
 */
export const findOrg = async (db, key) => {
  const { globalDocPath } = await import('../src/paths.ts');
  const { isValidOrgCode, isValidOrgId, normalizeOrgCode } = await import('../src/org-logic.ts');
  const code = normalizeOrgCode(key);
  if (code && isValidOrgCode(code)) {
    const snap = await db.doc(globalDocPath('orgCodes', code)).get();
    if (snap.exists && snap.get('orgId')) return String(snap.get('orgId'));
  }
  if (isValidOrgId(key) && (await db.doc(globalDocPath('organizations', key)).get()).exists) return key;
  throw new Error(`Δεν βρέθηκε οργανισμός «${key}» (ούτε ως κωδικός ούτε ως id).`);
};

/**
 * Ο παλιός κωδικός οργανισμού, μόνο αν υπάρχει πράγματι στο `orgCodes` και δείχνει σε αυτόν τον οργανισμό. Αλλιώς '':
 * οι νέοι οργανισμοί δεν έχουν κωδικό, και ένα id που μοιάζει με κωδικό δεν είναι κωδικός.
 */
export const existingOrgCode = async (db, orgCode, orgId) => {
  if (!orgCode) return '';
  const { globalDocPath } = await import('../src/paths.ts');
  const snap = await db.doc(globalDocPath('orgCodes', orgCode)).get();
  return snap.exists && snap.get('orgId') === orgId ? orgCode : '';
};

/** Τα id όλων των οργανισμών (για scripts που δουλεύουν σε όλους, π.χ. migrate-emails --export). */
export const listOrgIds = async (db) => {
  const { globalCollectionPath } = await import('../src/paths.ts');
  return (await db.collection(globalCollectionPath('organizations')).listDocuments()).map((ref) => ref.id).sort();
};

/** Συνδέεται στο σημείο που αποφάσισε το `resolveTarget`. */
export const connect = async (target = resolveTarget()) => {
  const { initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = initializeApp({ projectId: target.project, storageBucket: target.bucket }, `stocktracer-script-${Date.now()}`);
  const connected = { ...target, db: getFirestore(app), auth: getAuth(app) };
  if (!target.bucket) return connected;
  // Μόνο όταν το ζητήσει το script: τα υπόλοιπα δεν φορτώνουν καν το Storage.
  const { getStorage } = await import('firebase-admin/storage');
  return { ...connected, files: getStorage(app).bucket(target.bucket) };
};
