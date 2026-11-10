import { collection, doc } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';

/**
 * Οι συλλογές δεδομένων της εφαρμογής. Κάθε διαδρομή Firestore του client περνά από εδώ, ώστε η
 * δομή της βάσης να αλλάζει σε ένα σημείο (το ελέγχει το tests/paths.test.ts, μαζί με το
 * functions/src/paths.ts και τα firestore.rules).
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

export const dataCollection = (db: Firestore, name: DataCollection) => collection(db, name);

export const dataDoc = (db: Firestore, name: DataCollection, id: string) => doc(db, name, id);
