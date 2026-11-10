import { collection, doc } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { ref } from 'firebase/storage';
import type { FirebaseStorage } from 'firebase/storage';

/**
 * Οι συλλογές δεδομένων της εφαρμογής. Κάθε διαδρομή Firestore και Storage του client περνά από
 * εδώ, ώστε η δομή της βάσης να αλλάζει σε ένα σημείο (το ελέγχει το tests/paths.test.ts, μαζί με
 * το functions/src/paths.ts και τα firestore.rules).
 *
 * Όλα τα δεδομένα ζουν μέσα στον οργανισμό του χρήστη: `organizations/{orgId}/…`. Ο client δεν
 * διαβάζει ούτε γράφει τίποτα στο root (εξαίρεση μόνο το `meta/setup`, που φεύγει στο βήμα 7).
 */
export const DATA_COLLECTIONS = [
  'accessCodes',
  'itemPrices',
  'items',
  'jobConsumables',
  'jobCosts',
  'jobs',
  'locationStats',
  'locations',
  'movements',
  'notificationSettings',
  'userPrefs',
] as const;

export type DataCollection = (typeof DATA_COLLECTIONS)[number];

const ORGANIZATIONS = 'organizations';

/** Ίδιος έλεγχος με το `isValidOrgId` του server: ένα κομμάτι διαδρομής, ποτέ κενό. */
export const isValidOrgId = (orgId: unknown): orgId is string =>
  typeof orgId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(orgId) && !/^__.*__$/.test(orgId);

const requireOrg = (orgId: string) => {
  // Χωρίς οργανισμό δεν υπάρχει διαδρομή: καλύτερα σφάλμα παρά ανάγνωση/εγγραφή στο root.
  if (!isValidOrgId(orgId)) throw new Error(`Άκυρος οργανισμός: «${orgId}»`);
  return orgId;
};

// Μεταβατικό (βήμα 6): χωρίς orgId = root, μέχρι να περάσουν όλα τα σημεία στον οργανισμό.
export function dataCollection(db: Firestore, name: DataCollection): ReturnType<typeof collection>;
export function dataCollection(db: Firestore, orgId: string, name: DataCollection): ReturnType<typeof collection>;
export function dataCollection(db: Firestore, a: string, b?: DataCollection) {
  return b === undefined ? collection(db, a) : collection(db, ORGANIZATIONS, requireOrg(a), b);
}

export function dataDoc(db: Firestore, name: DataCollection, id: string): ReturnType<typeof doc>;
export function dataDoc(db: Firestore, orgId: string, name: DataCollection, id: string): ReturnType<typeof doc>;
export function dataDoc(db: Firestore, a: string, b: string, c?: string) {
  return c === undefined ? doc(db, a, b) : doc(db, ORGANIZATIONS, requireOrg(a), b, c);
}

/** Η φωτογραφία-απόδειξη μιας εργασίας στο Storage (ίδια διαδρομή με τα storage.rules). */
export const jobPhotoPath = (orgId: string, uid: string, jobId: string) =>
  `${ORGANIZATIONS}/${requireOrg(orgId)}/jobPhotos/${uid}/${jobId}/checkout.jpg`;

/**
 * Αναφορά Storage για αποθηκευμένη διαδρομή φωτογραφίας. Δέχεται μόνο διαδρομές μέσα στον
 * οργανισμό του χρήστη: μια ξένη ή παλιά διαδρομή (π.χ. στο root) δεν ζητιέται καν.
 */
export const jobPhotoRef = (storage: FirebaseStorage, orgId: string, path: string) => {
  const prefix = `${ORGANIZATIONS}/${requireOrg(orgId)}/jobPhotos/`;
  if (!path.startsWith(prefix) || path.includes('..')) throw new Error('Η φωτογραφία δεν ανήκει στον οργανισμό.');
  return ref(storage, path);
};
