/**
 * Έλεγχος κωδικών πρόσβασης στον server.
 *
 * Ο client δεν διαβάζει ποτέ κωδικούς πριν συνδεθεί: στέλνει όνομα + κωδικό εδώ και,
 * αν είναι σωστά, παίρνει custom token για το Firebase Auth. Κάθε κωδικός είναι
 * ένας χρήστης Auth με uid = id του εγγράφου στο `accessCodes`, ώστε τα rules να
 * ελέγχουν ότι ο κωδικός υπάρχει ακόμα (η διαγραφή του κόβει αμέσως την πρόσβαση).
 *
 * Ρόλοι: `admin` (Διαχειριστής) και `worker` (Εργάτης) — βλ. shared.ts.
 *
 * Συλλογές που γράφει μόνο ο server, μέσα στο organizations/{orgId}/:
 *   accessCodes/{uid}     { label, email?, role, createdAt, orgId } — ο καθένας το δικό του, ο admin όλα
 *   nameIndex/{nameKey}   { codeId, salt, hash }      — μοναδικά ονόματα μέσα στον οργανισμό + έλεγχος στο login
 *
 * Ο οργανισμός μιας callable είναι πάντα αυτός του token (`requireMember`): ένα id από το αίτημα
 * ψάχνεται μόνο μέσα σε αυτόν. Στο root δεν γράφεται ούτε διαβάζεται κανένας κωδικός.
 *
 * Ο κωδικός **δεν αποθηκεύεται πουθενά σε καθαρό κείμενο**: μόνο scrypt hash με τυχαίο salt
 * ανά χρήστη, στο `nameIndex` που δεν διαβάζει κανένας client. Ξεχασμένος κωδικός → «Νέος κωδικός»
 * από τον Διαχειριστή.
 *
 * Global (έξω από τους οργανισμούς):
 *   loginAttempts/{key}   { failures, windowStart, lockedUntil }
 *   organizations/{id}    { name, code, active }      — ο οργανισμός (τον φτιάχνει μόνο το script
 *                                                       create-organization, βλ. create-org.ts)
 *   orgCodes/{κωδικός}    { orgId }                   — κωδικός οργανισμού → οργανισμός
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import type { DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import type { CallableRequest } from 'firebase-functions/v2/https';

import { CODE_LENGTH, cleanCode, cleanLabel, HASH_BYTES, nameKey, orgAttemptKey, scryptAsync } from './codes.js';
import { isValidOrgCode, MIN_PASSWORD_LENGTH, normalizeEmail, normalizeOrgCode } from './org-logic.js';
import { db, globalCollection, globalDoc, orgStore, parseRole, requireAdmin } from './shared.js';
import type { Role, Store } from './shared.js';

// Ειδοποιήσεις Διαχειριστών (άμεσο «Τελείωσε», ημερήσια σύνοψη, δοκιμές).
export * from './notifications.js';
// Κατανάλωση ανά εργασία: σύνολα, ένδειξη ανωμαλίας, ιστορικό τοποθεσίας.
export * from './jobs.js';

// Ανά IP: 5 λάθη μέσα σε 15 λεπτά κλειδώνουν για 5 λεπτά.
const IP_LIMIT = { maxFailures: 5, windowMs: 15 * 60_000, lockMs: 5 * 60_000 };
// Ανά οργανισμό: δίχτυ ασφαλείας αν κάποιος αλλάζει IP για να μαντέψει κωδικούς. Ένας οργανισμός
// δεν κλειδώνει τους άλλους.
const ORG_LIMIT = { maxFailures: 60, windowMs: 60 * 60_000, lockMs: 15 * 60_000 };

type Limit = typeof IP_LIMIT;

const loginAttempts = globalCollection('loginAttempts');

// Id που δεν υπάρχει ποτέ: κάθε βήμα της σύνδεσης γίνεται πάντα, ώστε ο χρόνος απόκρισης να μη
// δείχνει αν ο οργανισμός ή το όνομα υπάρχουν.
const NO_DOC = '!none';
const WRONG_CREDENTIALS = 'Λάθος στοιχεία. Δοκιμάστε ξανά.';

const nameDoc = (store: Store, label: string) => store.doc('nameIndex', nameKey(label));

// Salt για όνομα που δεν υπάρχει: το scrypt τρέχει πάντα, για ίδιο χρόνο σε κάθε αποτυχία.
const DUMMY_SALT = Buffer.alloc(16);

/**
 * Σύγκριση σταθερού χρόνου. Το scrypt τρέχει πάντα, και για όνομα που δεν υπάρχει, αλλιώς ο χρόνος θα
 * το πρόδιδε.
 */
const verifyCode = async (index: DocumentSnapshot, code: string) => {
  const salt = index.get('salt');
  const hash = index.get('hash');
  const hashed = typeof salt === 'string' && typeof hash === 'string';
  const actual = await scryptAsync(code, hashed ? Buffer.from(salt, 'hex') : DUMMY_SALT, HASH_BYTES);
  if (!hashed) return false;
  const expected = Buffer.from(hash, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

/**
 * Το orgId γράφεται και στον λογαριασμό Auth, ώστε να μένει σε κάθε ανανέωση του token. Ο χρήστης
 * Auth μπορεί να μην υπάρχει ακόμη: δημιουργείται με την πρώτη σύνδεση.
 */
const ensureOrgClaim = async (uid: string, orgId: string) => {
  const auth = getAuth();
  const user = await auth.getUser(uid).catch((err: { code?: string }) => {
    if (err.code === 'auth/user-not-found') return auth.createUser({ uid });
    throw err;
  });
  if (user.customClaims?.orgId !== orgId) await auth.setCustomUserClaims(uid, { ...user.customClaims, orgId });
};

// Ο ρόλος στο token είναι μόνο για το UI· τα δικαιώματα ελέγχονται από το έγγραφο.
const createSession = async (codeId: string, label: string, role: Role, orgId: string) => {
  await ensureOrgClaim(codeId, orgId);
  return getAuth().createCustomToken(codeId, { label, role, orgId });
};

/** Το orgId ενός ενεργού οργανισμού, αλλιώς null. Και οι δύο αναγνώσεις γίνονται πάντα. */
const resolveOrg = async (orgCode: string): Promise<string | null> => {
  const codeSnap = await globalDoc('orgCodes', isValidOrgCode(orgCode) ? orgCode : NO_DOC).get();
  const orgId = codeSnap.exists ? String(codeSnap.get('orgId')) : null;
  const org = await globalDoc('organizations', orgId ?? NO_DOC).get();
  return orgId !== null && org.exists && org.get('active') !== false ? orgId : null;
};

// Η IP αποθηκεύεται μόνο ως hash.
const ipKey = (request: CallableRequest) => {
  const ip = request.rawRequest.ip || 'unknown';
  return createHash('sha256').update(ip).digest('hex').slice(0, 32);
};

const lockMessage = (lockedUntil: number) => {
  const minutes = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 60_000));
  return `Πολλές προσπάθειες. Δοκιμάστε ξανά σε ${minutes} ${minutes === 1 ? 'λεπτό' : 'λεπτά'}.`;
};

const assertNotLocked = async (refs: DocumentReference[]) => {
  const snaps = await db.getAll(...refs);
  const lockedUntil = Math.max(0, ...snaps.map((snap) => Number(snap.get('lockedUntil') ?? 0)));
  if (lockedUntil > Date.now()) {
    throw new HttpsError('resource-exhausted', lockMessage(lockedUntil));
  }
};

/** Μετρά μια προσπάθεια. Επιστρέφει τη στιγμή ξεκλειδώματος αν μόλις κλείδωσε. */
const recordAttempt = (ref: DocumentReference, limit: Limit) =>
  db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();
    const windowStart = Number(snap.get('windowStart') ?? 0);
    const inWindow = now - windowStart <= limit.windowMs;
    const failures = inWindow ? Number(snap.get('failures') ?? 0) + 1 : 1;

    if (failures >= limit.maxFailures) {
      const lockedUntil = now + limit.lockMs;
      tx.set(ref, { failures: 0, windowStart: now, lockedUntil });
      return lockedUntil;
    }

    tx.set(ref, { failures, windowStart: inWindow ? windowStart : now, lockedUntil: 0 });
    return 0;
  });

export const loginWithCode = onCall(async (request) => {
  const orgCode = normalizeOrgCode(request.data?.orgCode);
  const label = cleanLabel(request.data?.label);
  const code = cleanCode(request.data?.code);
  const ipRef = loginAttempts.doc(`ip_${ipKey(request)}`);
  // Ο μετρητής ανά οργανισμό κρατιέται με το hash του κωδικού που γράφτηκε, ώστε άγνωστος και
  // υπαρκτός οργανισμός να περνούν από τον ίδιο δρόμο.
  const orgRef = loginAttempts.doc(orgAttemptKey(orgCode));

  await assertNotLocked([ipRef, orgRef]);

  // Όλα τα βήματα γίνονται πάντα, για ίδια απάντηση και ίδιο χρόνο σε κάθε αποτυχία. Με άγνωστο
  // οργανισμό οι αναγνώσεις γίνονται σε οργανισμό που δεν υπάρχει.
  const orgId = await resolveOrg(orgCode);
  const store = orgStore(orgId ?? NO_DOC);
  const indexSnap = await nameDoc(store, label).get();
  const codeMatches = (await verifyCode(indexSnap, code)) && code.length === CODE_LENGTH;
  const codeSnap = await store.doc('accessCodes', String(indexSnap.get('codeId') ?? NO_DOC)).get();

  if (orgId === null || !codeMatches || !codeSnap.exists || codeSnap.get('orgId') !== orgId) {
    const [ipLock, orgLock] = await Promise.all([
      recordAttempt(ipRef, IP_LIMIT),
      recordAttempt(orgRef, ORG_LIMIT),
    ]);
    const lockedUntil = Math.max(ipLock, orgLock);
    throw new HttpsError('permission-denied', lockedUntil ? lockMessage(lockedUntil) : WRONG_CREDENTIALS);
  }

  await ipRef.delete();
  return {
    token: await createSession(
      codeSnap.id,
      String(codeSnap.get('label') ?? label),
      parseRole(codeSnap.get('role')),
      orgId
    ),
  };
});

const cleanEmail = (value: unknown) => {
  const email = normalizeEmail(value);
  if (!email) throw new HttpsError('invalid-argument', 'Εισάγετε έγκυρο email.');
  return email;
};

const cleanPassword = (value: unknown) => {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD_LENGTH) {
    throw new HttpsError('invalid-argument', `Ο κωδικός πρέπει να έχει τουλάχιστον ${MIN_PASSWORD_LENGTH} χαρακτήρες.`);
  }
  return value;
};

/** Το `auth/email-already-exists` γίνεται σαφές μήνυμα· κάθε άλλο σφάλμα περνά όπως είναι. */
const rethrowAuthError = (err: unknown): never => {
  if ((err as { code?: string } | null)?.code === 'auth/email-already-exists') {
    throw new HttpsError('already-exists', 'Το email χρησιμοποιείται ήδη');
  }
  throw err;
};

export const createAccessCode = onCall(async (request) => {
  const admin = await requireAdmin(request);

  const label = cleanLabel(request.data?.label);
  if (!label) {
    throw new HttpsError('invalid-argument', 'Εισάγετε όνομα.');
  }
  const email = cleanEmail(request.data?.email);
  const password = cleanPassword(request.data?.password);
  const rawRole = request.data?.role;
  if (rawRole !== 'admin' && rawRole !== 'worker') {
    throw new HttpsError('invalid-argument', 'Άκυρος ρόλος.');
  }
  const role: Role = rawRole;

  const auth = getAuth();
  const user = await auth.createUser({ email, password, displayName: label }).catch(rethrowAuthError);
  const createdAt = Date.now();
  try {
    // Ίδια μορφή claims με το create-org.ts: μόνο ο οργανισμός.
    await auth.setCustomUserClaims(user.uid, { orgId: admin.orgId });
    await admin.store.doc('accessCodes', user.uid).create({ label, email, role, createdAt, orgId: admin.orgId });
  } catch (err) {
    // Ο λογαριασμός Auth δεν πρέπει να μείνει χωρίς έγγραφο.
    await auth.deleteUser(user.uid).catch(() => undefined);
    throw err;
  }

  return { id: user.uid, label, email, role, createdAt };
});

/** Το id του χρήστη από το αίτημα (`key`): ψάχνεται μόνο μέσα στον οργανισμό του Διαχειριστή. */
const requestedId = (data: unknown, key: 'id' | 'uid' = 'id') => {
  const id = (data as Record<string, unknown> | undefined)?.[key];
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && !id.includes('/') ? id : '';
};

const NOT_FOUND = 'Ο χρήστης δεν υπάρχει πλέον.';

/**
 * «Νέος κωδικός» για υπάρχοντα χρήστη (μόνο Διαχειριστής). Ο παλιός δεν ανακτάται· ο Διαχειριστής
 * ορίζει τον νέο και τον δίνει στον χρήστη. Οι ανοιχτές συνεδρίες του χρήστη ακυρώνονται.
 */
export const resetAccessCode = onCall(async (request) => {
  const { store } = await requireAdmin(request);

  const uid = requestedId(request.data, 'uid');
  if (!uid) {
    throw new HttpsError('invalid-argument', 'Λείπει ο χρήστης.');
  }
  const password = cleanPassword(request.data?.password);

  // Ο χρήστης πρέπει να ανήκει στον οργανισμό του Διαχειριστή (το store είναι μόνο αυτού).
  const target = await store.doc('accessCodes', uid).get();
  if (!target.exists) {
    throw new HttpsError('not-found', NOT_FOUND);
  }

  const auth = getAuth();
  await auth.updateUser(uid, { password });
  await auth.revokeRefreshTokens(uid);

  return { ok: true };
});

/** Οι Διαχειριστές του οργανισμού: ο κανόνας «τουλάχιστον ένας» μετρά μόνο μέσα σε αυτόν. */
const adminsOf = (store: Store) => store.collection('accessCodes').where('role', '==', 'admin');

/** Αλλαγή ρόλου υπάρχοντος κωδικού. Ισχύει αμέσως (τα rules διαβάζουν τον ρόλο από το έγγραφο). */
export const setAccessCodeRole = onCall(async (request) => {
  const { store, snap } = await requireAdmin(request);

  const id = requestedId(request.data);
  const role = request.data?.role === 'admin' || request.data?.role === 'worker' ? (request.data.role as Role) : null;
  if (!id || !role) {
    throw new HttpsError('invalid-argument', 'Λείπει ο χρήστης ή ο ρόλος.');
  }
  if (id === snap.id && role !== 'admin') {
    throw new HttpsError('failed-precondition', 'Δεν μπορείτε να υποβαθμίσετε τον εαυτό σας.');
  }

  await db.runTransaction(async (tx) => {
    const [target, admins] = await Promise.all([tx.get(store.doc('accessCodes', id)), tx.get(adminsOf(store))]);
    if (!target.exists) {
      throw new HttpsError('not-found', NOT_FOUND);
    }
    if (role === 'worker' && parseRole(target.get('role')) === 'admin' && admins.size <= 1) {
      throw new HttpsError('failed-precondition', 'Πρέπει να μείνει τουλάχιστον ένας Διαχειριστής.');
    }
    tx.update(target.ref, { role });
  });

  return { id, role };
});

export const setAccessCodeEmail = onCall(async (request) => {
  const { store } = await requireAdmin(request);

  const uid = requestedId(request.data, 'uid');
  if (!uid) {
    throw new HttpsError('invalid-argument', 'Λείπει ο χρήστης.');
  }
  const email = cleanEmail(request.data?.email);

  const ref = store.doc('accessCodes', uid);
  const target = await ref.get();
  if (!target.exists) {
    throw new HttpsError('not-found', NOT_FOUND);
  }

  const auth = getAuth();
  const previous = (await auth.getUser(uid)).email;
  await auth.updateUser(uid, { email }).catch(rethrowAuthError);
  try {
    await ref.update({ email });
  } catch (err) {
    // Το Auth και το έγγραφο πρέπει να έχουν το ίδιο email.
    if (previous) await auth.updateUser(uid, { email: previous }).catch(() => undefined);
    throw err;
  }

  return { id: uid, email };
});

export const deleteAccessCode = onCall(async (request) => {
  const { store, snap } = await requireAdmin(request);

  const id = requestedId(request.data);
  if (!id) {
    throw new HttpsError('invalid-argument', 'Λείπει ο κωδικός προς διαγραφή.');
  }
  if (id === snap.id) {
    throw new HttpsError('failed-precondition', 'Δεν μπορείτε να διαγράψετε τον εαυτό σας.');
  }

  const deleted = await db.runTransaction(async (tx) => {
    const [target, admins] = await Promise.all([tx.get(store.doc('accessCodes', id)), tx.get(adminsOf(store))]);
    // Χρήστης άλλου οργανισμού δεν υπάρχει εδώ: τίποτα δεν σβήνεται, ούτε ο λογαριασμός Auth.
    if (!target.exists) return false;
    // Χωρίς Διαχειριστή δεν μπορεί κανείς να φτιάξει ή να σβήσει κωδικούς.
    if (parseRole(target.get('role')) === 'admin' && admins.size <= 1) {
      throw new HttpsError(
        'failed-precondition',
        'Δεν μπορείτε να διαγράψετε τον τελευταίο Διαχειριστή.'
      );
    }
    // Παλιός χρήστης με 4ψήφιο: το nameIndex φεύγει μόνο αν δείχνει σε αυτόν (οι νέοι δεν έχουν).
    const nameRef = nameDoc(store, String(target.get('label') ?? ''));
    const index = await tx.get(nameRef);
    if (index.exists && index.get('codeId') === id) tx.delete(nameRef);
    tx.delete(target.ref);
    // Τα «Συχνά» και οι ρυθμίσεις ειδοποιήσεων φεύγουν μαζί με τον κωδικό.
    tx.delete(store.doc('userPrefs', id));
    tx.delete(store.doc('notificationSettings', id));
    return true;
  });

  // Τα rules κόβουν ήδη την πρόσβαση (το έγγραφο δεν υπάρχει)· η διαγραφή του χρήστη Auth
  // ακυρώνει και τα refresh tokens, ώστε καμία συσκευή να μην μπορεί να ανανεώσει τη συνεδρία.
  if (deleted) {
    await getAuth()
      .deleteUser(id)
      .catch(() => undefined);
  }

  return { ok: true };
});
