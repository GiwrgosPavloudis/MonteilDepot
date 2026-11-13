/**
 * Διαγραφή ενός οργανισμού: όλα τα έγγραφα κάτω από `organizations/{orgId}`, ο ίδιος ο οργανισμός, το
 * `orgCodes/{κωδικός}`, ο μετρητής αποτυχιών του κωδικού στο `loginAttempts`, οι χρήστες Auth του και τα αρχεία του
 * στο Storage. Τη χρησιμοποιούν το script `delete-organization` και το σενάριο browser `delete-org`.
 *
 * Φορτώνεται και απευθείας από το Node (χωρίς build), γι' αυτό τα σχετικά imports έχουν κατάληξη `.ts` και από
 * το firebase-admin παίρνει μόνο τύπους: τη βάση, το Auth και τον κάδο τα δίνει ο καλών.
 *
 * Σειρά, ώστε μια διακοπή να μπορεί να συνεχιστεί με το ίδιο `--org`:
 *   1. `active: false`: καμία νέα σύνδεση.
 *   2. Οι χρήστες Auth: ακυρώνονται και τα refresh tokens.
 *   3. Τα αρχεία στο Storage.
 *   4. Όλο το δέντρο κάτω από τον οργανισμό, και ξανά μέχρι να μείνει άδειο (μια ανοιχτή συσκευή μπορεί να
 *      προλάβει μια εγγραφή όσο ισχύει ακόμη το token της).
 *   5. Τελευταία, σε ένα batch: ο οργανισμός, το `orgCodes` και το `loginAttempts` του κωδικού. Μέχρι εδώ ο
 *      κωδικός οργανισμού βρίσκει ακόμη τον οργανισμό.
 */
import type { Auth } from 'firebase-admin/auth';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';

import { orgAttemptKey } from './codes.ts';
import { globalDocPath, orgStoragePrefix } from './paths.ts';

/** Ό,τι χρειάζεται από τον κάδο του Storage (ένα `Bucket` του firebase-admin). */
export interface OrgFiles {
  getFiles: (options: { prefix: string }) => Promise<[Array<{ name: string }>, ...unknown[]]>;
  deleteFiles: (options: { prefix: string; force?: boolean }) => Promise<unknown>;
}

export interface Target {
  db: Firestore;
  auth: Auth;
  files: OrgFiles;
}

export interface DeletionPlan {
  orgId: string;
  /** Ο παλιός κωδικός οργανισμού (κανονικοποιημένος, όπως το id στο `orgCodes`)· '' για οργανισμούς χωρίς `orgCodes`. */
  orgCode: string;
  /** Το όνομα του οργανισμού, όπως το πληκτρολογεί ο χρήστης για επιβεβαίωση. */
  name: string;
  /** Αν υπάρχει ακόμη το έγγραφο `organizations/{orgId}`. */
  orgExists: boolean;
  /** Έγγραφα κάτω από τον οργανισμό, ανά συλλογή πρώτου επιπέδου (μαζί με όσα είναι σε υποσυλλογές τους). */
  byCollection: Record<string, number>;
  documents: number;
  /** Οι χρήστες Auth του οργανισμού: τα id του `accessCodes` και όσοι έχουν claim `orgId` γι' αυτόν. */
  users: string[];
  files: string[];
}

export interface DeletionResult {
  documents: number;
  users: number;
  files: number;
}

/** Η επιβεβαίωση στην παραγωγή: ακριβώς το όνομα του οργανισμού (χωρίς τα κενά στις άκρες). */
export const confirmsName = (typed: unknown, name: string): boolean =>
  typeof typed === 'string' && name.trim() !== '' && typed.trim() === name.trim();

const orgRef = (db: Firestore, orgId: string) => db.doc(globalDocPath('organizations', orgId));

/** Όλα τα έγγραφα κάτω από ένα έγγραφο, σε κάθε βάθος (και «κενά» έγγραφα που έχουν μόνο υποσυλλογές). */
const subtree = async (ref: DocumentReference): Promise<DocumentReference[]> => {
  const found: DocumentReference[] = [];
  for (const collection of await ref.listCollections()) {
    for (const doc of await collection.listDocuments()) {
      found.push(doc, ...(await subtree(doc)));
    }
  }
  return found;
};

const listAuthUsers = async (auth: Auth, orgId: string, accessCodeIds: string[]): Promise<string[]> => {
  const users = new Set<string>();
  // Τα id του accessCodes υπάρχουν ως χρήστες Auth μόνο αν δεν έχουν ήδη σβηστεί.
  for (const uid of accessCodeIds) {
    if (await auth.getUser(uid).then(() => true, () => false)) users.add(uid);
  }
  // Και όσοι έχουν claim του οργανισμού χωρίς έγγραφο (π.χ. κομμένο create-organization).
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const user of page.users) if (user.customClaims?.orgId === orgId) users.add(user.uid);
    pageToken = page.pageToken;
  } while (pageToken);
  return [...users].sort();
};

/** Τι θα σβηστεί, χωρίς να γράψει τίποτα (και για το `--dry-run`). */
export const planOrgDeletion = async (target: Target, org: { orgId: string; orgCode: string }): Promise<DeletionPlan> => {
  const { db, auth, files } = target;
  const ref = orgRef(db, org.orgId);
  const snap = await ref.get();
  const docs = await subtree(ref);
  const prefix = `${ref.path}/`;
  const byCollection: Record<string, number> = {};
  for (const doc of docs) {
    const top = doc.path.slice(prefix.length).split('/')[0];
    byCollection[top] = (byCollection[top] ?? 0) + 1;
  }
  const accessCodeIds = docs.filter((doc) => doc.parent.path === `${ref.path}/accessCodes`).map((doc) => doc.id);
  const [found] = await files.getFiles({ prefix: orgStoragePrefix(org.orgId) });
  return {
    orgId: org.orgId,
    orgCode: org.orgCode,
    name: String(snap.get('name') ?? ''),
    orgExists: snap.exists,
    byCollection,
    documents: docs.length,
    users: await listAuthUsers(auth, org.orgId, accessCodeIds),
    files: found.map((file) => file.name).sort(),
  };
};

const MAX_ROUNDS = 3;

/** Σβήνει τον οργανισμό (σειρά: βλ. πάνω). Στο τέλος ξαναμετρά και πετά σφάλμα αν έμεινε κάτι. */
export const deleteOrganization = async (
  target: Target,
  org: { orgId: string; orgCode: string },
  log: (line: string) => void = () => {}
): Promise<DeletionResult> => {
  const { db, auth, files } = target;
  const ref = orgRef(db, org.orgId);
  const plan = await planOrgDeletion(target, org);

  // 1. Καμία νέα σύνδεση (η σύνδεση απορρίπτει ανενεργό οργανισμό).
  if (plan.orgExists) await ref.update({ active: false });
  log('Ο οργανισμός έγινε ανενεργός.');

  // 2. Χρήστες Auth.
  for (const uid of plan.users) {
    await auth.deleteUser(uid).catch((err: { code?: string }) => {
      if (err?.code !== 'auth/user-not-found') throw err;
    });
  }
  log(`Χρήστες Auth: ${plan.users.length}.`);

  // 3. Storage.
  await files.deleteFiles({ prefix: orgStoragePrefix(org.orgId), force: true });
  log(`Αρχεία Storage: ${plan.files.length}.`);

  // 4. Το δέντρο κάτω από τον οργανισμό, μέχρι να μείνει άδειο.
  let documents = 0;
  for (let round = 1; ; round += 1) {
    const docs = await subtree(ref);
    if (docs.length === 0) break;
    if (round > MAX_ROUNDS) throw new Error(`Έμειναν ${docs.length} έγγραφα κάτω από τον οργανισμό μετά από ${MAX_ROUNDS} γύρους.`);
    const writer = db.bulkWriter();
    // Τα βαθύτερα πρώτα, ώστε να μη μείνουν «κενά» έγγραφα με υποσυλλογές αν κοπεί στη μέση.
    for (const doc of [...docs].sort((a, b) => b.path.split('/').length - a.path.split('/').length)) void writer.delete(doc);
    await writer.close();
    documents += docs.length;
  }
  log(`Έγγραφα: ${documents}.`);

  // 5. Ο οργανισμός και, αν υπάρχουν (παλιοί οργανισμοί), ο κωδικός του και ο μετρητής αποτυχιών, μαζί.
  const codes = new Set(org.orgCode ? [org.orgCode] : []);
  const ownCode = (await ref.get()).get('code');
  if (typeof ownCode === 'string' && ownCode) codes.add(ownCode);
  const batch = db.batch();
  for (const code of codes) {
    const codeRef = db.doc(globalDocPath('orgCodes', code));
    // Μόνο αν ο κωδικός δείχνει πράγματι σε αυτόν τον οργανισμό· αν δεν υπάρχει, τίποτα.
    if ((await codeRef.get()).get('orgId') === org.orgId) batch.delete(codeRef);
    batch.delete(db.doc(globalDocPath('loginAttempts', orgAttemptKey(code))));
  }
  batch.delete(ref);
  await batch.commit();
  log('Ο οργανισμός και ο κωδικός του (αν υπήρχε) σβήστηκαν.');

  // 6. Τελικός έλεγχος.
  const left = await planOrgDeletion(target, org);
  const leftCode = org.orgCode ? await db.doc(globalDocPath('orgCodes', org.orgCode)).get() : null;
  const remaining = [
    left.orgExists && 'ο οργανισμός',
    leftCode?.exists && leftCode.get('orgId') === org.orgId && 'ο κωδικός οργανισμού',
    left.documents > 0 && `${left.documents} έγγραφα`,
    left.users.length > 0 && `${left.users.length} χρήστες Auth`,
    left.files.length > 0 && `${left.files.length} αρχεία`,
  ].filter(Boolean);
  if (remaining.length > 0) throw new Error(`Η διαγραφή δεν ολοκληρώθηκε. Έμειναν: ${remaining.join(', ')}.`);

  return { documents, users: plan.users.length, files: plan.files.length };
};
