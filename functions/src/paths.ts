/**
 * Οι συλλογές δεδομένων στον server. Κάθε διαδρομή Firestore των functions και των scripts περνά από
 * εδώ, ώστε η δομή της βάσης να αλλάζει σε ένα σημείο (το ελέγχει το tests/paths.test.ts). Χωρίς
 * εξαρτήσεις, γιατί το διαβάζουν απευθείας και τα scripts.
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
  'nameIndex',
  'notificationLog',
  'notificationSettings',
  'userPrefs',
] as const;

export type DataCollection = (typeof DATA_COLLECTIONS)[number];

/**
 * Οι μόνες συλλογές του root που αγγίζει ο server: ο οργανισμός, η αντιστοίχιση κωδικού → οργανισμός και το
 * όριο προσπαθειών σύνδεσης. Όλα τα υπόλοιπα είναι μέσα στους οργανισμούς (το ελέγχει το tests/paths.test.ts).
 */
export const GLOBAL_COLLECTIONS = ['loginAttempts', 'orgCodes', 'organizations'] as const;

export type GlobalCollection = (typeof GLOBAL_COLLECTIONS)[number];

const segment = (value: string, what: string): string => {
  // Ένα τμήμα διαδρομής, ποτέ κενό: αλλιώς η διαδρομή θα έδειχνε αλλού (π.χ. «a/b») ή θα ήταν άκυρη.
  if (typeof value !== 'string' || value === '' || value.includes('/')) throw new Error(`Άκυρο ${what}: «${value}»`);
  return value;
};

export const globalCollectionPath = (name: GlobalCollection): string => name;

export const globalDocPath = (name: GlobalCollection, id: string): string => `${name}/${segment(id, 'id')}`;

/** Τα δεδομένα ενός οργανισμού: `organizations/{orgId}/…`. */
export const orgCollectionPath = (orgId: string, name: DataCollection): string => `organizations/${segment(orgId, 'orgId')}/${name}`;

export const orgDocPath = (orgId: string, name: DataCollection, id: string): string =>
  `${orgCollectionPath(orgId, name)}/${segment(id, 'id')}`;

/** Η διαδρομή ενός trigger ανά οργανισμό, π.χ. «organizations/{orgId}/movements/{movementId}». */
export const orgTriggerPath = (name: DataCollection, param: string): string => `organizations/{orgId}/${name}/{${param}}`;

/** Η δημόσια εγγραφή του πρώτου Διαχειριστή: φεύγει στο βήμα 7, μαζί με το `registerCode`. */
export const SETUP_DOC_PATH = 'meta/setup';

// ── Τα παλιά δεδομένα στο root: ΜΟΝΟ για τα scripts (functions/scripts), π.χ. τη μεταφορά του βήματος 8. ──
// Το functions/src δεν τα χρησιμοποιεί (το ελέγχει το tests/paths.test.ts).

export const dataCollectionPath = (name: DataCollection): string => name;

export const dataDocPath = (name: DataCollection, id: string): string => `${name}/${id}`;
