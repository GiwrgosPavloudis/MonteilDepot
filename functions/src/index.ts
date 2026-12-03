/**
 * Διαχείριση χρηστών ενός οργανισμού (callables, μόνο Διαχειριστής).
 *
 * Η σύνδεση γίνεται με email + κωδικό απευθείας στο Firebase Auth (`signInWithEmailAndPassword`): ο server δεν
 * ελέγχει κωδικούς. Κάθε χρήστης είναι λογαριασμός Auth με claim `{ orgId }` και έγγραφο `accessCodes/{uid}` στον
 * οργανισμό του. Τα rules ελέγχουν ότι το έγγραφο υπάρχει, άρα η διαγραφή του κόβει αμέσως την πρόσβαση.
 *
 * Ρόλοι: `admin` (Διαχειριστής) και `worker` (Εργάτης) — βλ. shared.ts. Ο ρόλος διαβάζεται από το έγγραφο σε
 * κάθε αίτημα (όχι από το token).
 *
 * Συλλογή που γράφει μόνο ο server, μέσα στο organizations/{orgId}/:
 *   accessCodes/{uid}   { label, email, role, createdAt, orgId } — ο καθένας το δικό του, ο admin όλα
 *
 * Global (έξω από τους οργανισμούς): `organizations/{id}` { name, active, createdAt } — τον φτιάχνει μόνο το script
 * create-organization (βλ. create-org.ts).
 *
 * Ο οργανισμός μιας callable είναι πάντα αυτός του token (`requireMember`): ένα id από το αίτημα ψάχνεται μόνο
 * μέσα σε αυτόν. Οι κωδικοί δεν αποθηκεύονται πουθενά από εμάς: τους κρατά το Firebase Auth. Ξεχασμένος κωδικός →
 * email επαναφοράς, ή «Νέος κωδικός» από τον Διαχειριστή.
 */
import { getAuth } from 'firebase-admin/auth';
import { HttpsError } from 'firebase-functions/v2/https';

import { cleanLabel, normalizeEmail, passwordProblem } from './org-logic.js';
import { db, onAppCheckedCall, parseRole, requireAdmin } from './shared.js';
import type { Role, Store } from './shared.js';

// Ειδοποιήσεις Διαχειριστών (άμεσο «Τελείωσε», ημερήσια σύνοψη, δοκιμές).
export * from './notifications.js';
// Κατανάλωση ανά εργασία: σύνολα, ένδειξη ανωμαλίας, ιστορικό τοποθεσίας.
export * from './jobs.js';
// Οριστική διαγραφή έργου χωρίς συνδεδεμένες εγγραφές.
export * from './locations.js';
// Αίτηση εγγραφής χωρίς σύνδεση (signupRequests, όριο ανά IP).
export * from './signup.js';
// Email στον ιδιοκτήτη για κάθε νέα αίτηση εγγραφής.
export * from './signup-notify.js';
// Κουμπιά «Έγκριση»/«Απόρριψη» του email: σελίδα επιβεβαίωσης (GET) και ενέργεια (POST).
export * from './signup-decision.js';
// Email επαναφοράς κωδικού με δικό μας σύνδεσμο (/auth/action), χωρίς σύνδεση.
export * from './password-reset.js';
// Blocking function: καμία δημιουργία χρήστη από client (μόνο μέσω αίτησης).
export * from './block-signup.js';

const cleanEmail = (value: unknown) => {
  const email = normalizeEmail(value);
  if (!email) throw new HttpsError('invalid-argument', 'Εισάγετε έγκυρο email.');
  return email;
};

const cleanPassword = (value: unknown) => {
  const problem = passwordProblem(value);
  if (problem) throw new HttpsError('invalid-argument', problem);
  return value as string;
};

/** Το `auth/email-already-exists` γίνεται σαφές μήνυμα· κάθε άλλο σφάλμα περνά όπως είναι. */
const rethrowAuthError = (err: unknown): never => {
  if ((err as { code?: string } | null)?.code === 'auth/email-already-exists') {
    throw new HttpsError('already-exists', 'Το email χρησιμοποιείται ήδη');
  }
  throw err;
};

export const createAccessCode = onAppCheckedCall('createAccessCode', {}, async (request) => {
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
export const resetAccessCode = onAppCheckedCall('resetAccessCode', {}, async (request) => {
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
export const setAccessCodeRole = onAppCheckedCall('setAccessCodeRole', {}, async (request) => {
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

export const setAccessCodeEmail = onAppCheckedCall('setAccessCodeEmail', {}, async (request) => {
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

export const deleteAccessCode = onAppCheckedCall('deleteAccessCode', {}, async (request) => {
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
