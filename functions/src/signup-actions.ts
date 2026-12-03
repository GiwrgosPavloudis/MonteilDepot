/**
 * Η σύνδεση της έγκρισης/απόρριψης αιτήσεων (`approve-signup.ts`) με το Firestore και το Auth. ΜΙΑ υλοποίηση για το
 * script `signup-requests` (decidedBy `script`) και τη function των κουμπιών του email (`email-link`): η λογική δεν
 * αντιγράφεται. Η βάση και το Auth έρχονται από τον καλούντα· φορτώνεται και απευθείας από το Node (κατάληξη `.ts`).
 */
import type { Auth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import type { DocumentSnapshot, Firestore } from 'firebase-admin/firestore';

import type { ApproveDeps, AuthUserInfo, RejectDeps, SignupRequest } from './approve-signup.ts';
import { newOrgId } from './create-org.ts';
import { deleteOrganization } from './delete-org.ts';
import type { SendEmail } from './email.ts';
import { globalCollectionPath, globalDocPath } from './paths.ts';

export type DecidedBy = 'script' | 'email-link';

const millis = (value: unknown) => (typeof (value as { toMillis?: unknown } | null)?.toMillis === 'function' ? (value as { toMillis: () => number }).toMillis() : null);

export const toRequest = (snap: DocumentSnapshot): SignupRequest => {
  const data = snap.data() ?? {};
  return {
    uid: snap.id,
    orgName: String(data.orgName ?? ''),
    name: String(data.name ?? ''),
    email: String(data.email ?? ''),
    status: String(data.status ?? ''),
    createdAt: millis(data.createdAt),
    decidedAt: millis(data.decidedAt),
    orgId: typeof data.orgId === 'string' ? data.orgId : undefined,
    rejectReason: typeof data.rejectReason === 'string' ? data.rejectReason : undefined,
  };
};

export const toUserInfo = (user: { uid: string; email?: string; customClaims?: Record<string, unknown>; metadata: { creationTime: string } }): AuthUserInfo => ({
  uid: user.uid,
  email: user.email,
  claims: user.customClaims ?? {},
  createdAt: Number.isFinite(Date.parse(user.metadata.creationTime)) ? Date.parse(user.metadata.creationTime) : null,
});

export const createSignupActions = ({ db, auth, decidedBy }: { db: Firestore; auth: Auth; decidedBy: DecidedBy }) => {
  const requestRef = (id: string) => db.doc(globalDocPath('signupRequests', id));
  const getRequest = async (id: string) => {
    const snap = await requestRef(id).get();
    return snap.exists ? toRequest(snap) : null;
  };
  const listRequests = async () => (await db.collection(globalCollectionPath('signupRequests')).get()).docs.map(toRequest);

  /** Αλλάζει το status μόνο αν η αίτηση είναι ακόμη pending (transaction: δύο ταυτόχρονες αποφάσεις δεν περνούν). */
  const decide = (id: string, fields: Record<string, unknown>) =>
    db.runTransaction(async (tx) => {
      const ref = requestRef(id);
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get('status') !== 'pending') throw new Error('η αίτηση δεν είναι πια pending');
      tx.update(ref, { ...fields, decidedAt: FieldValue.serverTimestamp(), decidedBy });
    });

  const approveDeps = (sendEmail: SendEmail): ApproveDeps => ({
    getRequest,
    getUser: (id) => auth.getUser(id).then(toUserInfo, (err) => (err?.code === 'auth/user-not-found' ? null : Promise.reject(err))),
    createDoc: async (path, data) => void (await db.doc(path).create(data)),
    deleteDoc: async (path) => void (await db.doc(path).delete()),
    setClaims: (id, claims) => auth.setCustomUserClaims(id, claims),
    markApproved: (id, orgId) => decide(id, { status: 'approved', orgId }),
    // Ο οργανισμός μόλις φτιάχτηκε, άρα δεν έχει αρχεία: δεν χρειάζεται σύνδεση με το Storage.
    deleteOrganization: (orgId) => deleteOrganization({ db, auth, files: { getFiles: async () => [[]], deleteFiles: async () => undefined } }, { orgId }).then(() => undefined),
    sendEmail,
    now: Date.now,
    newOrgId,
  });

  const rejectDeps = (sendEmail: SendEmail): RejectDeps => ({
    getRequest,
    markRejected: (id, reason) => decide(id, { status: 'rejected', rejectReason: reason }),
    sendEmail,
  });

  return { requestRef, getRequest, listRequests, decide, approveDeps, rejectDeps };
};
