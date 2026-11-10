import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { onAuthStateChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { dataCollection, dataDoc } from '../lib/firestorePaths';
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

  // Η συνεδρία είναι ο χρήστης του Firebase Auth.
  useEffect(() => {
    return onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setSessionUser(null);
        setOwnCode(null);
        setAuthResolved(true);
        return;
      }

      let label = 'Χρήστης';
      let role: Role = 'worker';
      let orgId: string | undefined;
      try {
        let token = await user.getIdTokenResult();
        if (typeof token.claims.label === 'string') label = token.claims.label;
        role = parseRole(token.claims.role);
        // Συσκευή από πριν τους οργανισμούς: ίσως το claim έχει μπει στο μεταξύ στον λογαριασμό.
        if (typeof token.claims.orgId !== 'string') token = await user.getIdTokenResult(true);
        if (typeof token.claims.orgId !== 'string') {
          setSessionNotice(SESSION_EXPIRED);
          await signOut(auth);
          return;
        }
        orgId = token.claims.orgId;
      } catch {
        // χωρίς δίκτυο δεν αποφασίζουμε: όνομα και ρόλος θα έρθουν από το έγγραφο του κωδικού
      }

      setSessionUser({ id: user.uid, label, role, orgId });
      setAuthResolved(true);
    });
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
  useEffect(() => {
    if (!sessionUser) return;

    return onSnapshot(
      dataDoc(db, 'accessCodes', sessionUser.id),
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
  }, [sessionUser?.id]);

  // Λίστα όλων των κωδικών, μόνο για Διαχειριστή.
  useEffect(() => {
    if (!sessionUser || !isAdmin) {
      setCodes([]);
      return;
    }

    return onSnapshot(
      dataCollection(db, 'accessCodes'),
      (snap) => {
        const loaded = snap.docs.map((docSnap) => toAccessCode(docSnap.id, docSnap.data()));
        setCodes(loaded.sort((a, b) => a.createdAt - b.createdAt));
      },
      (err) => console.warn('Firestore access codes sync error:', err)
    );
  }, [sessionUser?.id, isAdmin]);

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
