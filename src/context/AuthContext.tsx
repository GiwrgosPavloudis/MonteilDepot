import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import {
  browserSessionPersistence,
  indexedDBLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { clearIndexedDbPersistence, onSnapshot, terminate, waitForPendingWrites } from 'firebase/firestore';
import { dataCollection, dataDoc, isValidOrgId, signupRequestDoc } from '../lib/firestorePaths';
import { httpsCallable } from 'firebase/functions';

import { auth, db, functions } from '../lib/firebase';
import { describeAuthError, INVALID_EMAIL_MESSAGE } from '../lib/authErrors';
import { parseRole } from '../lib/roles';
import type { AccessCode, Role, SessionUser, SignupStatus } from '../types';

type Result = { success: boolean; message?: string };

export interface SignupInput {
  orgName: string;
  name: string;
  email: string;
  password: string;
  remember: boolean;
}

interface AuthContextType {
  currentUser: SessionUser | null;
  /** Ο τρέχων χρήστης είναι Διαχειριστής (για το UI· ο server ελέγχει ξεχωριστά). */
  isAdmin: boolean;
  /** Όλοι οι κωδικοί — μόνο για Διαχειριστή. Για Εργάτη είναι κενή λίστα. */
  codes: AccessCode[];
  loading: boolean;
  /** `remember` (προεπιλογή true): η συνεδρία μένει στη συσκευή (local) ή κλείνει με το tab (session). */
  login: (email: string, password: string, remember?: boolean) => Promise<Result>;
  /** Αίτηση εγγραφής (`requestSignup`) και μετά σύνδεση με την ίδια ροή του login. */
  signup: (input: SignupInput) => Promise<Result>;
  /** Η τελευταία επιλογή «Να παραμείνω συνδεδεμένος» (για το checkbox). Μόνο true/false, ποτέ email ή κωδικός. */
  rememberMe: boolean;
  /**
   * Συνδεδεμένος λογαριασμός χωρίς οργανισμό (claim `orgId`): η κατάσταση της αίτησής του. `null` όταν υπάρχει
   * οργανισμός, όταν δεν έχει συνδεθεί κανείς, ή όσο δεν έχει έρθει ακόμη η αίτηση από τον server.
   */
  signupStatus: SignupStatus | null;
  /** Ο λόγος απόρριψης (μόνο με `signupStatus === 'rejected'`), αλλιώς κενό. */
  rejectReason: string;
  /** Το όνομα του οργανισμού της αίτησης (για την οθόνη αναμονής). */
  signupOrgName: string;
  /** Στέλνει email επαναφοράς κωδικού (Firebase Auth). */
  resetPassword: (email: string) => Promise<Result>;
  /** Γιατί γύρισε ο χρήστης στη σύνδεση (π.χ. παλιά συνεδρία). */
  sessionNotice: string;
  logout: () => void;
  addCode: (label: string, email: string, password: string, role: Role) => Promise<Result & { entry?: AccessCode }>;
  removeCode: (id: string) => Promise<Result>;
  /** Αλλαγή ρόλου υπάρχοντος χρήστη (μόνο Διαχειριστής — ελέγχεται στον server). */
  changeRole: (id: string, role: Role) => Promise<Result>;
  /**
   * «Νέος κωδικός» για υπάρχοντα χρήστη (μόνο Διαχειριστής — ελέγχεται στον server). Ο παλιός
   * δεν ανακτάται ποτέ, και οι ανοιχτές συνεδρίες του χρήστη ακυρώνονται.
   */
  resetCode: (id: string, password: string) => Promise<Result>;
  /** Αλλαγή email υπάρχοντος χρήστη (μόνο Διαχειριστής — ελέγχεται στον server). */
  setEmail: (id: string, email: string) => Promise<Result>;
}

const OWN_CODE_WAIT_MS = 10_000;
const NO_ACCESS = 'Ο λογαριασμός δεν έχει πρόσβαση';
// Μετά την έγκριση το claim μπορεί να αργήσει λίγο να φανεί στο token: λίγες επαναλήψεις πριν την αποσύνδεση.
const ACTIVATE_ATTEMPTS = 4;
const ACTIVATE_RETRY_MS = 2_000;
// Πόσο περιμένουμε τις εκκρεμείς εγγραφές πριν την αποσύνδεση χωρίς «Να παραμείνω συνδεδεμένος».
const FLUSH_BEFORE_LOGOUT_MS = 3_000;

const REMEMBER_KEY = 'rememberMe';
// Το email της τελευταίας σύνδεσης, για να το προσυμπληρώνει η LoginScreen. Γράφεται ΜΟΝΟ με remember = true· με
// remember = false (ή στην αποσύνδεση ενός τέτοιου χρήστη) σβήνεται. Το κλειδί είναι το παλιό (πριν γραφόταν το όνομα).
const LAST_EMAIL_KEY = 'stocktracer_last_name';

const storeLastEmail = (email: string | null) => {
  try {
    if (email) localStorage.setItem(LAST_EMAIL_KEY, email);
    else localStorage.removeItem(LAST_EMAIL_KEY);
  } catch {
    // Χωρίς storage απλώς δεν θυμόμαστε το email.
  }
};

// Μόνο η επιλογή (true/false), ποτέ email ή κωδικός. Χωρίς localStorage (ιδιωτικό παράθυρο κ.λπ.) μένει το
// προεπιλεγμένο: η συνεδρία μένει.
const readRemember = (): boolean => {
  try {
    return localStorage.getItem(REMEMBER_KEY) !== 'false';
  } catch {
    return true;
  }
};

const writeRemember = (remember: boolean) => {
  try {
    localStorage.setItem(REMEMBER_KEY, remember ? 'true' : 'false');
  } catch {
    // Η προτίμηση δεν αποθηκεύεται· η σύνδεση συνεχίζει κανονικά.
  }
};

const parseSignupStatus = (value: unknown): SignupStatus => (value === 'approved' || value === 'rejected' ? value : 'pending');

/** Περιμένει να σταλούν οι εκκρεμείς εγγραφές (μέχρι το όριο). false = δεν στάλθηκαν. */
const flushPendingWrites = async (): Promise<boolean> =>
  Promise.race([
    waitForPendingWrites(db).then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), FLUSH_BEFORE_LOGOUT_MS)),
  ]).catch(() => false);

/**
 * Σβήνει την τοπική cache της Firestore (IndexedDB) μετά την αποσύνδεση. Η Firestore πρέπει πρώτα να τερματιστεί,
 * άρα μετά χρειάζεται επαναφόρτωση της σελίδας.
 */
const wipeLocalCache = async () => {
  let terminated = false;
  try {
    await terminate(db);
    terminated = true;
    await clearIndexedDbPersistence(db);
  } catch (err) {
    console.warn('Local cache wipe failed:', err);
  }
  if (terminated) window.location.reload();
};


// Η σύνδεση γίνεται απευθείας με Firebase Auth (email + κωδικός)· οι callables του server (functions/src/index.ts) είναι
// μόνο για τη διαχείριση χρηστών από τον Διαχειριστή. Η συνεδρία μένει στο IndexedDB της συσκευής χωρίς λήξη, μέχρι
// την αποσύνδεση ή τη διαγραφή του χρήστη.
// Δημιουργούνται στην κλήση: χωρίς ρυθμίσεις Firebase το App δεν ανοίγει καν αυτό το context.
const callable = <Request, Response>(name: string) => (data: Request) => httpsCallable<Request, Response>(functions, name)(data);

const callables = {
  create: callable<{ label: string; email: string; password: string; role: Role }, AccessCode>('createAccessCode'),
  remove: callable<{ id: string }, { ok: boolean }>('deleteAccessCode'),
  setRole: callable<{ id: string; role: Role }, { id: string; role: Role }>('setAccessCodeRole'),
  reset: callable<{ uid: string; password: string }, { ok: boolean }>('resetAccessCode'),
  setEmail: callable<{ uid: string; email: string }, { id: string; email: string }>('setAccessCodeEmail'),
  // Χωρίς σύνδεση: φτιάχνει λογαριασμό Auth χωρίς claims και αίτηση σε αναμονή (functions/src/signup.ts).
  signup: callable<{ orgName: string; name: string; email: string; password: string }, { ok: boolean }>('requestSignup'),
  // Χωρίς σύνδεση: email επαναφοράς με δικό μας σύνδεσμο (functions/src/password-reset.ts). Πάντα ok για έγκυρο email.
  passwordReset: callable<{ email: string }, { ok: boolean }>('requestPasswordReset'),
};

// Οι Cloud Functions στέλνουν ήδη ελληνικά μηνύματα για τα αναμενόμενα σφάλματα.
const EXPECTED_ERRORS = new Set([
  'invalid-argument',
  'permission-denied',
  'already-exists',
  'failed-precondition',
  'resource-exhausted',
  'unauthenticated',
  'not-found',
]);

const describeError = (err: unknown) => {
  if (err instanceof FirebaseError && EXPECTED_ERRORS.has(err.code.replace(/^functions\//, ''))) {
    // Το SDK κολλά τον κωδικό HTTP στο τέλος του μηνύματος («… [400]»).
    return err.message.replace(/\s*\[\d{3}\]$/, '');
  }
  console.warn('Auth request failed:', err);
  return 'Δεν ήταν δυνατή η σύνδεση με τον server. Ελέγξτε το internet.';
};

// Ό,τι βλέπει το UI: ποτέ κωδικός ή hash.
const toAccessCode = (id: string, data: Record<string, unknown>): AccessCode => ({
  id,
  label: String(data.label || 'Κωδικός'),
  email: typeof data.email === 'string' && data.email ? data.email : undefined,
  role: parseRole(data.role),
  createdAt: Number(data.createdAt || 0),
});

const cleanLabel = (label: string) => label.replace(/\s+/g, ' ').trim();

/**
 * Τα claims του token που κρατά η συσκευή, χωρίς δίκτυο και χωρίς έλεγχο λήξης. Μόνο για να ξέρει
 * το UI τον οργανισμό, το όνομα και τον ρόλο offline: κάθε αίτημα το κρίνουν ξανά τα rules.
 */
const cachedClaims = (user: User): Record<string, unknown> | null => {
  try {
    const json = user.toJSON() as { stsTokenManager?: { accessToken?: unknown } };
    const token = json.stsTokenManager?.accessToken;
    if (typeof token !== 'string') return null;
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
};

// «ΝΙΚΟΣ», «Νίκος» και «νικοσ» είναι το ίδιο όνομα. Ίδια λογική με το normalizeLabel του functions/src/org-logic.ts.
const normalizeLabel = (label: string) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('el')
    .replace(/ς/g, 'σ')
    .replace(/\s+/g, ' ')
    .trim();

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cleanEmail = (email: string) => email.trim().toLowerCase();
const passwordError = (password: string) =>
  password.length < MIN_PASSWORD_LENGTH
    ? `Ο κωδικός πρέπει να έχει τουλάχιστον ${MIN_PASSWORD_LENGTH} χαρακτήρες.`
    : password.length > MAX_PASSWORD_LENGTH
      ? `Ο κωδικός πρέπει να έχει το πολύ ${MAX_PASSWORD_LENGTH} χαρακτήρες.`
      : null;

const validateNewCode = (label: string, email: string, password: string, codes: AccessCode[]): string | null => {
  if (!label) return 'Εισάγετε όνομα.';
  if (!EMAIL_PATTERN.test(email)) return 'Εισάγετε έγκυρο email.';
  const weak = passwordError(password);
  if (weak) return weak;
  const name = normalizeLabel(label);
  if (codes.some((entry) => normalizeLabel(entry.label) === name)) {
    return 'Υπάρχει ήδη χρήστης με αυτό το όνομα.';
  }
  return null;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Μόνο για Διαχειριστή (τα rules δεν επιτρέπουν σε Εργάτη).
  const [codes, setCodes] = useState<AccessCode[]>([]);
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  // Το έγγραφο του δικού μας κωδικού (όνομα + ρόλος), η πηγή αλήθειας για τον ρόλο.
  const [ownCode, setOwnCode] = useState<AccessCode | null>(null);

  // Μέχρι να απαντήσει το Firebase Auth δεν ξέρουμε αν είμαστε συνδεδεμένοι.
  const [authResolved, setAuthResolved] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');
  // Online: ο χρήστης δεν θεωρείται συνδεδεμένος μέχρι το πρώτο snapshot του δικού του accessCodes/{uid}, ώστε να
  // μη φανεί ποτέ προσωρινά «Χρήστης»/Εργάτης. Offline δεν περιμένουμε: μένουν τα στοιχεία του token της συσκευής.
  const [ownCodePending, setOwnCodePending] = useState(false);
  const [rememberMe, setRememberMe] = useState(readRemember);
  // Λογαριασμός συνδεδεμένος χωρίς claim orgId: το uid του, ώστε να παρακολουθούμε την αίτησή του (signupRequests).
  const [signupUid, setSignupUid] = useState<string | null>(null);
  const [signupStatus, setSignupStatus] = useState<SignupStatus | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [signupOrgName, setSignupOrgName] = useState('');
  // Η `resolve` του πρώτου effect, για να ξαναδιαβάσει τα claims μετά την έγκριση.
  const resolveRef = useRef<((user: User) => Promise<void>) | null>(null);

  // Όνομα και ρόλος από τον κωδικό (Firestore cache). Ο ρόλος στο token μένει μόνο ως αρχική
  // τιμή μέχρι να φορτώσει το έγγραφο.
  const currentUser = useMemo<SessionUser | null>(() => {
    if (!sessionUser) return null;
    return ownCode ? { ...sessionUser, label: ownCode.label, role: ownCode.role } : sessionUser;
  }, [sessionUser, ownCode]);

  const isAdmin = currentUser?.role === 'admin';
  // Λογαριασμός χωρίς οργανισμό: περιμένουμε την πρώτη απάντηση για την αίτησή του (αλλιώς θα έβγαινε στιγμιαία η σύνδεση).
  const loading = !authResolved || ownCodePending || (signupUid !== null && signupStatus === null);

  // Η συνεδρία είναι ο χρήστης του Firebase Auth. Όλα τα δεδομένα είναι μέσα στον οργανισμό του
  // token: χωρίς οργανισμό δεν υπάρχει συνεδρία.
  useEffect(() => {
    let retryOnline: (() => void) | null = null;
    const stopRetry = () => {
      if (retryOnline) window.removeEventListener('online', retryOnline);
      retryOnline = null;
    };

    const resolve = async (user: User) => {
      let claims: Record<string, unknown> | null;
      try {
        claims = (await user.getIdTokenResult()).claims;
        // Συσκευή από πριν τους οργανισμούς: ίσως το claim έχει μπει στο μεταξύ στον λογαριασμό.
        if (!isValidOrgId(claims.orgId)) claims = (await user.getIdTokenResult(true)).claims;
        if (!isValidOrgId(claims.orgId)) {
          // Λογαριασμός χωρίς οργανισμό: είτε αίτηση εγγραφής σε αναμονή είτε χωρίς πρόσβαση (το κρίνει ο listener
          // του signupRequests). Καμία συνεδρία οργανισμού, άρα κανένας listener σε organizations/.
          setSessionUser(null);
          setOwnCode(null);
          setOwnCodePending(false);
          setSignupUid(user.uid);
          setAuthResolved(true);
          return;
        }
      } catch {
        // Χωρίς δίκτυο: το token της συσκευής, έστω ληγμένο, λέει ποιος είναι ο οργανισμός.
        claims = cachedClaims(user);
      }

      if (!isValidOrgId(claims?.orgId)) {
        // Παλιά συνεδρία χωρίς δίκτυο: δεν αποσυνδέουμε (δεν μπορούμε να ξέρουμε). Ο χρήστης μένει μέσα
        // χωρίς δεδομένα (`orgId: ''`: κανένας listener, καμία διαδρομή), και ξαναδοκιμάζουμε μόλις
        // επανέλθει η σύνδεση.
        if (!retryOnline) {
          retryOnline = () => {
            stopRetry();
            if (auth.currentUser?.uid === user.uid) void resolve(user);
          };
          window.addEventListener('online', retryOnline);
        }
        setSessionUser({ id: user.uid, label: 'Χρήστης', role: 'worker', orgId: '' });
        setAuthResolved(true);
        return;
      }

      // Στην ίδια παρτίδα με το setSessionUser: κανένα render χωρίς αναμονή.
      setSignupUid(null);
      setSignupStatus(null);
      setRejectReason('');
      setSignupOrgName('');
      setOwnCodePending(navigator.onLine);
      setSessionUser({
        id: user.uid,
        label: typeof claims.label === 'string' ? claims.label : 'Χρήστης',
        role: parseRole(claims.role),
        orgId: claims.orgId,
      });
      setAuthResolved(true);
    };

    resolveRef.current = resolve;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      stopRetry();
      if (!user) {
        setSessionUser(null);
        setOwnCode(null);
        setOwnCodePending(false);
        setSignupUid(null);
        setSignupStatus(null);
        setRejectReason('');
        setSignupOrgName('');
        setAuthResolved(true);
        return;
      }
      void resolve(user);
    });
    return () => {
      stopRetry();
      unsubscribe();
      resolveRef.current = null;
    };
  }, []);

  // Λογαριασμός χωρίς οργανισμό: παρακολουθούμε ΜΟΝΟ τη δική του αίτηση (signupRequests/{uid}). Όταν εγκριθεί,
  // ανανεώνουμε το token ώστε να έρθει το claim orgId και να φορτώσει κανονικά η εφαρμογή. Χωρίς αίτηση δεν
  // έχει πρόσβαση πουθενά: αποσύνδεση.
  useEffect(() => {
    if (!signupUid) return;
    let cancelled = false;
    let activating = false;

    const activate = async () => {
      if (activating) return;
      activating = true;
      for (let attempt = 0; attempt < ACTIVATE_ATTEMPTS && !cancelled; attempt += 1) {
        const user = auth.currentUser;
        if (!user || user.uid !== signupUid) return;
        try {
          const { claims } = await user.getIdTokenResult(true);
          if (isValidOrgId(claims.orgId)) {
            await resolveRef.current?.(user);
            return;
          }
        } catch (err) {
          console.warn('Token refresh after approval failed:', err);
        }
        await new Promise((resolve) => setTimeout(resolve, ACTIVATE_RETRY_MS));
      }
      if (!cancelled) {
        setSessionNotice('Η αίτησή σου εγκρίθηκε, αλλά η πρόσβαση δεν είναι έτοιμη ακόμη. Συνδέσου ξανά.');
        void signOut(auth);
      }
    };

    const unsubscribe = onSnapshot(
      signupRequestDoc(db, signupUid),
      (snap) => {
        if (!snap.exists()) {
          // Από την cache δεν ξέρουμε ακόμη· περιμένουμε τον server.
          if (snap.metadata.fromCache) return;
          setSessionNotice(NO_ACCESS);
          void signOut(auth);
          return;
        }
        const data = snap.data();
        const status = parseSignupStatus(data.status);
        setSignupStatus(status);
        setSignupOrgName(typeof data.orgName === 'string' ? data.orgName : '');
        setRejectReason(status === 'rejected' && typeof data.rejectReason === 'string' ? data.rejectReason : '');
        if (status === 'approved') void activate();
      },
      (err) => {
        console.warn('Signup request sync error:', err);
        if (err.code === 'permission-denied') {
          setSessionNotice(NO_ACCESS);
          void signOut(auth);
        }
      }
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [signupUid]);

  // Το δικό μας έγγραφο κωδικού — ρόλος, όνομα, και αποσύνδεση αν διαγραφεί.
  const orgId = sessionUser?.orgId ?? null;
  useEffect(() => {
    if (!sessionUser || !orgId) return;

    // Αν ο server δεν απαντήσει και δεν υπάρχει cache, η αναμονή δεν κρατά την οθόνη για πάντα.
    const giveUp = setTimeout(() => setOwnCodePending(false), OWN_CODE_WAIT_MS);
    const unsubscribe = onSnapshot(
      dataDoc(db, orgId, 'accessCodes', sessionUser.id),
      (snap) => {
        if (snap.exists()) {
          setOwnCode(toAccessCode(snap.id, snap.data()));
          setOwnCodePending(false);
        } else if (!snap.metadata.fromCache) {
          // Ο κωδικός μας διαγράφηκε από άλλη συσκευή (ή δεν υπάρχει): αποσύνδεση.
          void signOut(auth);
        }
      },
      (err) => {
        console.warn('Own access code sync error:', err);
        if (err.code === 'permission-denied') void signOut(auth);
        else setOwnCodePending(false);
      }
    );
    return () => {
      clearTimeout(giveUp);
      unsubscribe();
    };
  }, [sessionUser?.id, orgId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Λίστα όλων των κωδικών, μόνο για Διαχειριστή.
  useEffect(() => {
    if (!sessionUser || !orgId || !isAdmin) {
      setCodes([]);
      return;
    }

    return onSnapshot(
      dataCollection(db, orgId, 'accessCodes'),
      (snap) => {
        const loaded = snap.docs.map((docSnap) => toAccessCode(docSnap.id, docSnap.data()));
        setCodes(loaded.sort((a, b) => a.createdAt - b.createdAt));
      },
      (err) => console.warn('Firestore access codes sync error:', err)
    );
  }, [sessionUser?.id, orgId, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const login = async (email: string, password: string, remember = true): Promise<Result> => {
    const address = cleanEmail(email);
    if (!address || !password) return { success: false, message: 'Εισάγετε email και κωδικό.' };
    setSessionNotice('');

    try {
      // ΠΡΙΝ τη σύνδεση: ο τρόπος αποθήκευσης της συνεδρίας ισχύει για αυτή τη σύνδεση. Με remember = false η
      // συνεδρία (και το token με τα claims που διαβάζει το cachedClaims) μένει στο sessionStorage και χάνεται με
      // το tab· η εφαρμογή δεν γράφει η ίδια claims πουθενά.
      await setPersistence(auth, remember ? indexedDBLocalPersistence : browserSessionPersistence);
      writeRemember(remember);
      setRememberMe(remember);
      await signInWithEmailAndPassword(auth, address, password);
      storeLastEmail(remember ? address : null);
      return { success: true };
    } catch (err) {
      return { success: false, message: describeAuthError(err) };
    }
  };

  const signup = async ({ orgName, name, email, password, remember }: SignupInput): Promise<Result> => {
    const company = cleanLabel(orgName);
    const person = cleanLabel(name);
    const address = cleanEmail(email);
    if (company.length < 2 || company.length > 80) return { success: false, message: 'Το όνομα της εταιρείας πρέπει να έχει από 2 έως 80 χαρακτήρες.' };
    if (person.length < 2 || person.length > 60) return { success: false, message: 'Το όνομα πρέπει να έχει από 2 έως 60 χαρακτήρες.' };
    if (!EMAIL_PATTERN.test(address)) return { success: false, message: 'Εισάγετε έγκυρο email.' };
    const weak = passwordError(password);
    if (weak) return { success: false, message: weak };
    setSessionNotice('');

    try {
      await callables.signup({ orgName: company, name: person, email: address, password });
    } catch (err) {
      return { success: false, message: describeError(err) };
    }

    // Ο λογαριασμός υπάρχει πια: σύνδεση με την ίδια ροή του login.
    const result = await login(address, password, remember);
    return result.success ? result : { success: false, message: `Η αίτηση στάλθηκε, αλλά η σύνδεση απέτυχε. ${result.message ?? ''}`.trim() };
  };

  const resetPassword = async (email: string): Promise<Result> => {
    const address = cleanEmail(email);
    if (!EMAIL_PATTERN.test(address)) return { success: false, message: INVALID_EMAIL_MESSAGE };

    try {
      // Ο server απαντά το ίδιο για γνωστό και άγνωστο email, ώστε να μη φαίνεται ποιος έχει λογαριασμό.
      await callables.passwordReset({ email: address });
    } catch (err) {
      return { success: false, message: describeError(err) };
    }
    return { success: true };
  };

  const logout = () => {
    if (!rememberMe) storeLastEmail(null);
    void (async () => {
      // Χωρίς «Να παραμείνω συνδεδεμένος» η συσκευή δεν κρατά δεδομένα οργανισμού μετά την αποσύνδεση: σβήνεται η
      // cache της Firestore. Πρώτα στέλνονται οι εκκρεμείς εγγραφές (μετά την αποσύνδεση θα απορρίπτονταν)· αν δεν
      // προλάβουν (χωρίς δίκτυο) η cache μένει, γιατί προέχει να μη χαθούν αναφορές που δεν στάλθηκαν.
      const wipe = !rememberMe && sessionUser !== null;
      const flushed = wipe ? await flushPendingWrites() : false;
      await signOut(auth);
      if (wipe && flushed) await wipeLocalCache();
    })();
  };

  const addCode = async (
    label: string,
    email: string,
    password: string,
    role: Role
  ): Promise<Result & { entry?: AccessCode }> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }
    const name = cleanLabel(label);
    const address = cleanEmail(email);

    const invalid = validateNewCode(name, address, password, codes);
    if (invalid) return { success: false, message: invalid };

    try {
      const { data } = await callables.create({ label: name, email: address, password, role });
      return { success: true, entry: data };
    } catch (err) {
      return { success: false, message: describeError(err) };
    }
  };

  const removeCode = async (id: string): Promise<Result> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }

    try {
      await callables.remove({ id });
    } catch (err) {
      return { success: false, message: describeError(err) };
    }
    if (sessionUser?.id === id) logout();
    return { success: true };
  };

  const changeRole = async (id: string, role: Role): Promise<Result> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }

    try {
      await callables.setRole({ id, role });
      return { success: true };
    } catch (err) {
      return { success: false, message: describeError(err) };
    }
  };

  const resetCode = async (id: string, password: string): Promise<Result> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }
    const weak = passwordError(password);
    if (weak) return { success: false, message: weak };

    try {
      await callables.reset({ uid: id, password });
      return { success: true };
    } catch (err) {
      return { success: false, message: describeError(err) };
    }
  };

  const setEmail = async (id: string, email: string): Promise<Result> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }
    const address = cleanEmail(email);
    if (!EMAIL_PATTERN.test(address)) return { success: false, message: 'Εισάγετε έγκυρο email.' };

    try {
      await callables.setEmail({ uid: id, email: address });
      return { success: true };
    } catch (err) {
      return { success: false, message: describeError(err) };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAdmin,
        codes,
        resetCode,
        setEmail,
        loading,
        login,
        signup,
        rememberMe,
        signupStatus,
        rejectReason,
        signupOrgName,
        resetPassword,
        sessionNotice,
        logout,
        addCode,
        removeCode,
        changeRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
