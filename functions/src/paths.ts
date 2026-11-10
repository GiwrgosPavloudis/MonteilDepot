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

/** Έξω από κάθε οργανισμό: ο ίδιος ο οργανισμός και η αντιστοίχιση κωδικού → οργανισμός. */
export const GLOBAL_COLLECTIONS = ['orgCodes', 'organizations'] as const;

export type GlobalCollection = (typeof GLOBAL_COLLECTIONS)[number];

export const globalDocPath = (name: GlobalCollection, id: string): string => `${name}/${id}`;

/** Τα δεδομένα ενός οργανισμού: `organizations/{orgId}/…`. */
export const orgCollectionPath = (orgId: string, name: DataCollection): string => `organizations/${orgId}/${name}`;

export const orgDocPath = (orgId: string, name: DataCollection, id: string): string => `organizations/${orgId}/${name}/${id}`;

/** Η διαδρομή ενός trigger ανά οργανισμό, π.χ. «organizations/{orgId}/movements/{movementId}». */
export const orgTriggerPath = (name: DataCollection, param: string): string => `organizations/{orgId}/${name}/{${param}}`;

// ── Τα παλιά δεδομένα στο root: μόνο για τη μετάβαση (docs/ORGANIZATIONS_PLAN.md, βήματα 6–9) ──

export const dataCollectionPath = (name: DataCollection): string => name;

export const dataDocPath = (name: DataCollection, id: string): string => `${name}/${id}`;

/** Η διαδρομή ενός trigger στο root, π.χ. «movements/{movementId}». */
export const dataTriggerPath = (name: DataCollection, param: string): string => `${name}/{${param}}`;
