import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { onSnapshot } from 'firebase/firestore';
import { dataCollection, dataDoc, isValidOrgId } from '../lib/firestorePaths';
import { httpsCallable } from 'firebase/functions';

import { auth, db, functions } from '../lib/firebase';
import { describeAuthError, INVALID_EMAIL_MESSAGE } from '../lib/authErrors';
import { parseRole } from '../lib/roles';
import type { AccessCode, Role, SessionUser } from '../types';

type Result = { success: boolean; message?: string };

interface AuthContextType {
  currentUser: SessionUser | null;
  /** Ο τρέχων χρήστης είναι Διαχειριστής (για το UI· ο server ελέγχει ξεχωριστά). */
  isAdmin: boolean;
  /** Όλοι οι κωδικοί — μόνο για Διαχειριστή. Για Εργάτη είναι κενή λίστα. */
  codes: AccessCode[];
  loading: boolean;
  /** Προσωρινό: αφαιρείται όταν περάσει όλη η σύνδεση σε email/κωδικό. */
  loginWithCode: (orgCode: string, label: string, code: string) => Promise<Result>;
  login: (email: string, password: string) => Promise<Result>;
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
const SESSION_EXPIRED = 'Η συνεδρία σου δεν ισχύει πια. Συνδέσου ξανά.';

// Οι κωδικοί ελέγχονται στον server (functions/src/index.ts) και η συνεδρία είναι Firebase Auth, που
// μένει στο IndexedDB της συσκευής χωρίς λήξη, μέχρι την αποσύνδεση ή τη διαγραφή του κωδικού.
// Δημιουργούνται στην κλήση: χωρίς ρυθμίσεις Firebase το App δεν ανοίγει καν αυτό το context.
const callable = <Request, Response>(name: string) => (data: Request) => httpsCallable<Request, Response>(functions, name)(data);

const callables = {
  login: callable<{ orgCode: string; label: string; code: string }, { token: string }>('loginWithCode'),
  create: callable<{ label: string; email: string; password: string; role: Role }, AccessCode>('createAccessCode'),
  remove: callable<{ id: string }, { ok: boolean }>('deleteAccessCode'),
  setRole: callable<{ id: string; role: Role }, { id: string; role: Role }>('setAccessCodeRole'),
  reset: callable<{ uid: string; password: string }, { ok: boolean }>('resetAccessCode'),
  setEmail: callable<{ uid: string; email: string }, { id: string; email: string }>('setAccessCodeEmail'),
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

// «ΝΙΚΟΣ», «Νίκος» και «νικοσ» είναι το ίδιο όνομα. Ίδια λογική με το functions/src/index.ts.
const normalizeLabel = (label: string) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('el')
    .replace(/ς/g, 'σ')
    .replace(/\s+/g, ' ')
    .trim();

const MIN_PASSWORD_LENGTH = 8;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cleanEmail = (email: string) => email.trim().toLowerCase();
const passwordError = (password: string) =>
  password.length < MIN_PASSWORD_LENGTH ? `Ο κωδικός πρέπει να έχει τουλάχιστον ${MIN_PASSWORD_LENGTH} χαρακτήρες.` : null;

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

  // Όνομα και ρόλος από τον κωδικό (Firestore cache). Ο ρόλος στο token μένει μόνο ως αρχική
  // τιμή μέχρι να φορτώσει το έγγραφο.
  const currentUser = useMemo<SessionUser | null>(() => {
    if (!sessionUser) return null;
    return ownCode ? { ...sessionUser, label: ownCode.label, role: ownCode.role } : sessionUser;
  }, [sessionUser, ownCode]);

  const isAdmin = currentUser?.role === 'admin';
  const loading = !authResolved || ownCodePending;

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
          setSessionNotice(SESSION_EXPIRED);
          await signOut(auth);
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
      setOwnCodePending(navigator.onLine);
      setSessionUser({
        id: user.uid,
        label: typeof claims.label === 'string' ? claims.label : 'Χρήστης',
        role: parseRole(claims.role),
        orgId: claims.orgId,
      });
      setAuthResolved(true);
    };

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      stopRetry();
      if (!user) {
        setSessionUser(null);
        setOwnCode(null);
        setOwnCodePending(false);
        setAuthResolved(true);
        return;
      }
      void resolve(user);
    });
    return () => {
      stopRetry();
      unsubscribe();
    };
  }, []);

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

  const loginWithCode = async (orgCode: string, label: string, code: string): Promise<Result> => {
    const name = cleanLabel(label);
    const cleanCode = code.replace(/\D/g, '');
    if (!name) return { success: false, message: 'Εισάγετε το όνομά σας.' };
    setSessionNotice('');

    try {
      const { data } = await callables.login({ orgCode: orgCode.trim(), label: name, code: cleanCode });
      await signInWithCustomToken(auth, data.token);
      return { success: true };
    } catch (err) {
      return { success: false, message: describeError(err) };
    }
  };

  const login = async (email: string, password: string): Promise<Result> => {
    const address = cleanEmail(email);
    if (!address || !password) return { success: false, message: 'Εισάγετε email και κωδικό.' };
    setSessionNotice('');

    try {
      await signInWithEmailAndPassword(auth, address, password);
      return { success: true };
    } catch (err) {
      return { success: false, message: describeAuthError(err) };
    }
  };

  const resetPassword = async (email: string): Promise<Result> => {
    const address = cleanEmail(email);
    if (!EMAIL_PATTERN.test(address)) return { success: false, message: INVALID_EMAIL_MESSAGE };

    try {
      await sendPasswordResetEmail(auth, address);
    } catch (err) {
      // Άγνωστο email: ίδια απάντηση με την επιτυχία, ώστε να μη φαίνεται ποιος έχει λογαριασμό.
      if (!(err instanceof FirebaseError && err.code === 'auth/user-not-found')) {
        return { success: false, message: describeAuthError(err) };
      }
    }
    return { success: true };
  };

  const logout = () => {
    void signOut(auth);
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
        loginWithCode,
        login,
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
