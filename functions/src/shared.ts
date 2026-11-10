/**
 * Κοινά για όλες τις functions: αρχικοποίηση, ρόλοι, έλεγχος ταυτότητας.
 * Ο ρόλος διαβάζεται από το έγγραφο του κωδικού σε κάθε κλήση — όχι από το token — ώστε να
 * ισχύει αμέσως. Κενός/άγνωστος ρόλος = `worker`. Τα ίδια ισχύουν στα firestore.rules.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError } from 'firebase-functions/v2/https';
import type { CallableRequest } from 'firebase-functions/v2/https';

import { dataCollectionPath, dataDocPath, globalDocPath } from './paths.js';
import type { DataCollection, GlobalCollection } from './paths.js';

initializeApp();
// Πρέπει να ταιριάζει με το FUNCTIONS_REGION στο src/lib/firebase.ts.
setGlobalOptions({ region: 'europe-west1', maxInstances: 5 });

export const db = getFirestore();

export const dataCollection = (name: DataCollection) => db.collection(dataCollectionPath(name));

export const dataDoc = (name: DataCollection, id: string) => db.doc(dataDocPath(name, id));

export const globalDoc = (name: GlobalCollection, id: string) => db.doc(globalDocPath(name, id));

export type Role = 'admin' | 'worker';

export const parseRole = (value: unknown): Role => (value === 'admin' ? 'admin' : 'worker');

export const requireMember = async (request: CallableRequest) => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Η συνεδρία έληξε. Συνδεθείτε ξανά.');
  }
  const snap = await dataDoc('accessCodes', uid).get();
  if (!snap.exists) {
    throw new HttpsError('permission-denied', 'Ο κωδικός σας δεν είναι πλέον ενεργός.');
  }
  // Ο οργανισμός έρχεται μόνο από το token, ποτέ από το αίτημα. Παλιά συνεδρία: χωρίς claim.
  const orgId = request.auth?.token.orgId;
  if (typeof orgId !== 'string' || snap.get('orgId') !== orgId) {
    throw new HttpsError('permission-denied', 'Συνδέσου ξανά.');
  }
  return snap;
};

export const requireAdmin = async (request: CallableRequest) => {
  const snap = await requireMember(request);
  if (parseRole(snap.get('role')) !== 'admin') {
    throw new HttpsError('permission-denied', 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.');
  }
  return snap;
};
