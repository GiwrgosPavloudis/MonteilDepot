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
  'notificationLog',
  'notificationSettings',
  'userPrefs',
] as const;

export type DataCollection = (typeof DATA_COLLECTIONS)[number];

/**
 * Οι συλλογές του root που αγγίζει ο server: ο οργανισμός, και η αίτηση εγγραφής (`signupAttempts`, `signupRequests`,
 * μόνο από το requestSignup· τα rules δεν τις ανοίγουν σε κανέναν client). Όλα τα υπόλοιπα είναι μέσα στους οργανισμούς (το
 * ελέγχει το tests/paths.test.ts).
 */
export const GLOBAL_COLLECTIONS = ['organizations', 'signupAttempts', 'signupRequests'] as const;

export type GlobalCollection = (typeof GLOBAL_COLLECTIONS)[number];

/**
 * Υπολείμματα της παλιάς σύνδεσης με κωδικό οργανισμού + 4ψήφιο, που ο κώδικας δεν γράφει ούτε διαβάζει πια. Τα
 * αγγίζει **μόνο** το script `cleanup-legacy` (functions/src/cleanup-legacy.ts), για να τα σβήσει από παλιές βάσεις.
 * Τα rules δεν έχουν match γι' αυτά: κανένας client δεν τα βλέπει.
 */
export const LEGACY_GLOBAL_COLLECTIONS = ['loginAttempts', 'orgCodes'] as const;
export const LEGACY_ORG_COLLECTIONS = ['nameIndex'] as const;

export type LegacyGlobalCollection = (typeof LEGACY_GLOBAL_COLLECTIONS)[number];
export type LegacyOrgCollection = (typeof LEGACY_ORG_COLLECTIONS)[number];

const segment = (value: string, what: string): string => {
  // Ένα τμήμα διαδρομής, ποτέ κενό: αλλιώς η διαδρομή θα έδειχνε αλλού (π.χ. «a/b») ή θα ήταν άκυρη.
  if (typeof value !== 'string' || value === '' || value.includes('/')) throw new Error(`Άκυρο ${what}: «${value}»`);
  return value;
};

export const globalCollectionPath = (name: GlobalCollection): string => name;

export const globalDocPath = (name: GlobalCollection, id: string): string => `${name}/${segment(id, 'id')}`;

export const legacyGlobalCollectionPath = (name: LegacyGlobalCollection): string => name;

/** Τα δεδομένα ενός οργανισμού: `organizations/{orgId}/…`. */
export const orgCollectionPath = (orgId: string, name: DataCollection): string => `organizations/${segment(orgId, 'orgId')}/${name}`;

export const orgDocPath = (orgId: string, name: DataCollection, id: string): string =>
  `${orgCollectionPath(orgId, name)}/${segment(id, 'id')}`;

export const legacyOrgCollectionPath = (orgId: string, name: LegacyOrgCollection): string =>
  `organizations/${segment(orgId, 'orgId')}/${name}`;

/** Όλα τα αρχεία ενός οργανισμού στο Storage (φωτογραφίες εργασιών): `organizations/{orgId}/`. */
export const orgStoragePrefix = (orgId: string): string => `organizations/${segment(orgId, 'orgId')}/`;

/** Η διαδρομή ενός trigger ανά οργανισμό, π.χ. «organizations/{orgId}/movements/{movementId}». */
export const orgTriggerPath = (name: DataCollection, param: string): string => `organizations/{orgId}/${name}/{${param}}`;

/** Η διαδρομή ενός trigger σε συλλογή του root (μόνο για την ειδοποίηση νέας αίτησης), π.χ. «signupRequests/{uid}». */
export const globalTriggerPath = (name: GlobalCollection, param: string): string => `${name}/{${param}}`;
