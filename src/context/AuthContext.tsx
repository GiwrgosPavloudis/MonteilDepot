import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { onAuthStateChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { dataCollection, dataDoc, isValidOrgId } from '../lib/firestorePaths';
import { httpsCallable } from 'firebase/functions';

import { auth, db, functions } from '../lib/firebase';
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
  loginWithCode: (orgCode: string, label: string, code: string) => Promise<Result>;
  /** Γιατί γύρισε ο χρήστης στη σύνδεση (π.χ. παλιά συνεδρία). */
  sessionNotice: string;
  logout: () => void;
  addCode: (label: string, code: string, role: Role) => Promise<Result & { entry?: AccessCode }>;
  /** Εγγραφή από την οθόνη σύνδεσης: δημιουργεί τον πρώτο κωδικό και συνδέει αμέσως. */
  registerCode: (orgCode: string, label: string, code: string) => Promise<Result>;
  /** Δεν έχει γίνει η αρχική εγκατάσταση. Μόνο για εμφάνιση: αποφασίζει ο server. */
  canRegister: boolean;
  removeCode: (id: string) => Promise<Result>;
  /** Αλλαγή ρόλου υπάρχοντος χρήστη (μόνο Διαχειριστής — ελέγχεται στον server). */
  changeRole: (id: string, role: Role) => Promise<Result>;
  /**
   * «Νέος κωδικός» για υπάρχοντα χρήστη (μόνο Διαχειριστής — ελέγχεται στον server). Ο παλιός
   * δεν ανακτάται ποτέ: αποθηκεύεται μόνο ως hash.
   */
  resetCode: (id: string, code: string) => Promise<Result>;
}

export const CODE_LENGTH = 4;
const SESSION_EXPIRED = 'Η συνεδρία σου δεν ισχύει πια. Συνδέσου ξανά.';

// Οι κωδικοί ελέγχονται στον server (functions/src/index.ts) και η συνεδρία είναι Firebase Auth, που
// μένει στο IndexedDB της συσκευής χωρίς λήξη, μέχρι την αποσύνδεση ή τη διαγραφή του κωδικού.
// Δημιουργούνται στην κλήση: χωρίς ρυθμίσεις Firebase το App δεν ανοίγει καν αυτό το context.
const callable = <Request, Response>(name: string) => (data: Request) => httpsCallable<Request, Response>(functions, name)(data);

const callables = {
  login: callable<{ orgCode: string; label: string; code: string }, { token: string }>('loginWithCode'),
  register: callable<{ orgCode: string; label: string; code: string }, { token: string }>('registerCode'),
  create: callable<{ label: string; code: string; role: Role }, AccessCode>('createAccessCode'),
  remove: callable<{ id: string }, { ok: boolean }>('deleteAccessCode'),
  setRole: callable<{ id: string; role: Role }, { id: string; role: Role }>('setAccessCodeRole'),
  reset: callable<{ id: string; code: string }, { ok: boolean }>('resetAccessCode'),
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

const validateNewCode = (label: string, code: string, codes: AccessCode[]): string | null => {
  if (!label) return 'Εισάγετε όνομα.';
  if (code.length !== CODE_LENGTH) return `Ο κωδικός πρέπει να έχει ${CODE_LENGTH} ψηφία.`;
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
  // `meta/setup` υπάρχει ή όχι. null = δεν το ξέρουμε ακόμη (π.χ. χωρίς σύνδεση).
  const [setupDone, setSetupDone] = useState<boolean | null>(null);
  const canRegister = setupDone === false;
  const [sessionNotice, setSessionNotice] = useState('');

  // Όνομα και ρόλος από τον κωδικό (Firestore cache). Ο ρόλος στο token μένει μόνο ως αρχική
  // τιμή μέχρι να φορτώσει το έγγραφο.
  const currentUser = useMemo<SessionUser | null>(() => {
    if (!sessionUser) return null;
    return ownCode ? { ...sessionUser, label: ownCode.label, role: ownCode.role } : sessionUser;
  }, [sessionUser, ownCode]);

  const isAdmin = currentUser?.role === 'admin';
  const loading = !authResolved;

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

  // Έχει γίνει η αρχική εγκατάσταση; Το διαβάζουν όλοι, και πριν συνδεθούν (rules).
  // Έγγραφο που «δεν υπάρχει» στην cache δεν αποδεικνύει τίποτα: μετρά μόνο η απάντηση του server.
  useEffect(() => {
    if (sessionUser) return;
    return onSnapshot(
      doc(db, 'meta', 'setup'),
      (snap) => {
        if (snap.exists()) setSetupDone(true);
        else if (!snap.metadata.fromCache) setSetupDone(false);
      },
      (err) => console.warn('Setup state sync error:', err)
    );
  }, [sessionUser]);

  // Το δικό μας έγγραφο κωδικού — ρόλος, όνομα, και αποσύνδεση αν διαγραφεί.
  const orgId = sessionUser?.orgId ?? null;
  useEffect(() => {
    if (!sessionUser || !orgId) return;

    return onSnapshot(
      dataDoc(db, orgId, 'accessCodes', sessionUser.id),
      (snap) => {
        if (snap.exists()) {
          setOwnCode(toAccessCode(snap.id, snap.data()));
        } else if (!snap.metadata.fromCache) {
          // Ο κωδικός μας διαγράφηκε από άλλη συσκευή.
          void signOut(auth);
        }
      },
      (err) => {
        console.warn('Own access code sync error:', err);
        if (err.code === 'permission-denied') void signOut(auth);
      }
    );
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

  const logout = () => {
    void signOut(auth);
  };

  const addCode = async (
    label: string,
    code: string,
    role: Role
  ): Promise<Result & { entry?: AccessCode }> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }
    const name = cleanLabel(label);
    const cleanCode = code.replace(/\D/g, '');

    const invalid = validateNewCode(name, cleanCode, codes);
    if (invalid) return { success: false, message: invalid };

    try {
      const { data } = await callables.create({ label: name, code: cleanCode, role });
      return { success: true, entry: data };
    } catch (err) {
      return { success: false, message: describeError(err) };
    }
  };

  // Μόνο ο πρώτος κωδικός, που γίνεται Διαχειριστής· τους επόμενους τους προσθέτει εκείνος από
  // τους Κωδικούς. Το αποφασίζει ο server.
  const registerCode = async (orgCode: string, label: string, code: string): Promise<Result> => {
    const name = cleanLabel(label);
    const cleanCode = code.replace(/\D/g, '');

    // Χωρίς σύνδεση δεν βλέπουμε τη λίστα· τη μοναδικότητα του ονόματος την ελέγχει ο server.
    const invalid = validateNewCode(name, cleanCode, []);
    if (invalid) return { success: false, message: invalid };

    try {
      const { data } = await callables.register({ orgCode: orgCode.trim(), label: name, code: cleanCode });
      await signInWithCustomToken(auth, data.token);
      return { success: true };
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

  const resetCode = async (id: string, code: string): Promise<Result> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }
    const cleanCode = code.replace(/\D/g, '');
    if (cleanCode.length !== CODE_LENGTH) {
      return { success: false, message: `Ο κωδικός πρέπει να έχει ${CODE_LENGTH} ψηφία.` };
    }

    try {
      await callables.reset({ id, code: cleanCode });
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
        loading,
        loginWithCode,
        sessionNotice,
        logout,
        addCode,
        registerCode,
        canRegister,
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
