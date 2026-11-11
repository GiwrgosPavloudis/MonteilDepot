/**
 * Κοινά για όλες τις functions: αρχικοποίηση, ρόλοι, έλεγχος ταυτότητας, δεδομένα ανά οργανισμό.
 * Ο ρόλος διαβάζεται από το έγγραφο του κωδικού σε κάθε κλήση — όχι από το token — ώστε να
 * ισχύει αμέσως. Κενός/άγνωστος ρόλος = `worker`. Τα ίδια ισχύουν στα firestore.rules.
 *
 * Ο οργανισμός έρχεται **μόνο από το token** (`requireMember`), ποτέ από το αίτημα. Κάθε ανάγνωση
 * και εγγραφή μιας callable περνά από το `Store` αυτού του οργανισμού.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { CollectionReference, DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError } from 'firebase-functions/v2/https';
import type { CallableRequest } from 'firebase-functions/v2/https';

import { isValidOrgId } from './org-logic.js';
import { globalCollectionPath, globalDocPath, orgCollectionPath, orgDocPath, SETUP_DOC_PATH } from './paths.js';
import type { DataCollection, GlobalCollection } from './paths.js';

initializeApp();
// Πρέπει να ταιριάζει με το FUNCTIONS_REGION στο src/lib/firebase.ts.
setGlobalOptions({ region: 'europe-west1', maxInstances: 5 });

export const db = getFirestore();

export const globalDoc = (name: GlobalCollection, id: string) => db.doc(globalDocPath(name, id));

export const globalCollection = (name: GlobalCollection) => db.collection(globalCollectionPath(name));

/** Η δημόσια εγγραφή του πρώτου Διαχειριστή (φεύγει στο βήμα 7). */
export const setupDoc = () => db.doc(SETUP_DOC_PATH);

/** Τα δεδομένα ενός οργανισμού. Ο server δεν διαβάζει ούτε γράφει δεδομένα στο root. */
export interface Store {
  orgId: string;
  collection: (name: DataCollection) => CollectionReference;
  doc: (name: DataCollection, id: string) => DocumentReference;
}

export const orgStore = (orgId: string): Store => ({
  orgId,
  collection: (name) => db.collection(orgCollectionPath(orgId, name)),
  doc: (name, id) => db.doc(orgDocPath(orgId, name, id)),
});

/**
 * Οι κωδικοί όλων των οργανισμών (και όσων έμειναν στο root): μόνο για το «υπάρχει κανένας χρήστης;» της πρώτης
 * εγγραφής. Φεύγει στο βήμα 7, μαζί με το `registerCode`.
 */
export const everyAccessCode = () => db.collectionGroup('accessCodes' satisfies DataCollection);

export type Role = 'admin' | 'worker';

export const parseRole = (value: unknown): Role => (value === 'admin' ? 'admin' : 'worker');

export interface Member {
  snap: DocumentSnapshot;
  orgId: string;
  store: Store;
}

export const requireMember = async (request: CallableRequest): Promise<Member> => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Η συνεδρία έληξε. Συνδεθείτε ξανά.');
  }
  // Ο οργανισμός έρχεται μόνο από το token, ποτέ από το αίτημα. Παλιά συνεδρία: χωρίς claim.
  const orgId = request.auth?.token.orgId;
  if (typeof orgId !== 'string' || !isValidOrgId(orgId)) {
    throw new HttpsError('permission-denied', 'Συνδέσου ξανά.');
  }
  const store = orgStore(orgId);
  const snap = await store.doc('accessCodes', uid).get();
  if (!snap.exists) {
    throw new HttpsError('permission-denied', 'Ο κωδικός σας δεν είναι πλέον ενεργός.');
  }
  if (snap.get('orgId') !== orgId) {
    throw new HttpsError('permission-denied', 'Συνδέσου ξανά.');
  }
  return { snap, orgId, store };
};

export const requireAdmin = async (request: CallableRequest): Promise<Member> => {
  const member = await requireMember(request);
  if (parseRole(member.snap.get('role')) !== 'admin') {
    throw new HttpsError('permission-denied', 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.');
  }
  return member;
};
