import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { onAuthStateChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { dataCollection, dataDoc } from '../lib/firestorePaths';
import { httpsCallable } from 'firebase/functions';

import { auth, db, functions, isFirebaseConfigured } from '../lib/firebase';
import { hashCode, verifyCode } from '../lib/codeHash';
import type { CodeSecret } from '../lib/codeHash';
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
  loginWithCode: (label: string, code: string) => Promise<Result>;
  logout: () => void;
  addCode: (label: string, code: string, role: Role) => Promise<Result & { entry?: AccessCode }>;
  /** Εγγραφή από την οθόνη σύνδεσης: δημιουργεί τον πρώτο κωδικό και συνδέει αμέσως. */
  registerCode: (label: string, code: string) => Promise<Result>;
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

// v3: ο κωδικός μόνο ως hash (salt + hash, PBKDF2). Οι κωδικοί του v2 (καθαρό κείμενο) και του
// v1 (χωρίς ρόλο — ο παλαιότερος γίνεται Διαχειριστής) μεταφέρονται μία φορά και γίνονται hash.
const LOCAL_STORAGE_CODES_KEY = 'stocktracer_access_codes_v3';
const LEGACY_CODES_KEY_V2 = 'stocktracer_access_codes_v2';
const LEGACY_CODES_KEY_V1 = 'stocktracer_access_codes_v1';

/** Local mode: ο χρήστης + το hash του κωδικού. `code` υπάρχει μόνο μέχρι τη μεταφορά από v1/v2. */
type LocalCode = AccessCode & Partial<CodeSecret> & { code?: string };
// Η συνεδρία δεν λήγει: ο χρήστης μένει συνδεδεμένος στη συσκευή μέχρι να αποσυνδεθεί ο ίδιος
// (ή μέχρι να διαγραφεί ο κωδικός του). Firebase: η συνεδρία του Firebase Auth μένει στο
// IndexedDB της συσκευής χωρίς λήξη.
const LOCAL_STORAGE_SESSION_KEY = 'stocktracer_session_v2';

// Keys from the previous demo build. Removed on boot so no fake user or item
// survives in the browser after the upgrade.
const LEGACY_KEYS = [
  'stocktracer_users_list',
  'stocktracer_session_user',
  'stocktracer_items_v2',
  'stocktracer_movements_v2',
];

// Με ρυθμισμένη Firebase οι κωδικοί ελέγχονται στον server (functions/src/index.ts)
// και η συνεδρία είναι Firebase Auth. Χωρίς αυτήν, όλα μένουν στο localStorage.
const remote = isFirebaseConfigured && db && auth && functions ? { db, auth, functions } : null;

const callables = remote
  ? {
      login: httpsCallable<{ label: string; code: string }, { token: string }>(
        remote.functions,
        'loginWithCode'
      ),
      register: httpsCallable<{ label: string; code: string }, { token: string }>(
        remote.functions,
        'registerCode'
      ),
      create: httpsCallable<{ label: string; code: string; role: Role }, AccessCode>(
        remote.functions,
        'createAccessCode'
      ),
      remove: httpsCallable<{ id: string }, { ok: boolean }>(remote.functions, 'deleteAccessCode'),
      setRole: httpsCallable<{ id: string; role: Role }, { id: string; role: Role }>(
        remote.functions,
        'setAccessCodeRole'
      ),
      reset: httpsCallable<{ id: string; code: string }, { ok: boolean }>(remote.functions, 'resetAccessCode'),
    }
  : null;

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

const toLocalCode = (entry: Record<string, unknown>): LocalCode => ({
  ...toAccessCode(String(entry.id), entry),
  ...(typeof entry.salt === 'string' && typeof entry.hash === 'string' ? { salt: entry.salt, hash: entry.hash } : {}),
  ...(typeof entry.code === 'string' ? { code: entry.code } : {}),
});

const parseStoredCodes = (raw: string | null): LocalCode[] => {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((entry): entry is Record<string, unknown> => {
      if (!entry || typeof entry !== 'object') return false;
      const candidate = entry as Record<string, unknown>;
      return typeof candidate.id === 'string' && (typeof candidate.hash === 'string' || typeof candidate.code === 'string');
    })
    .map(toLocalCode);
};

/** Διαβάζει v3, αλλιώς v2/v1. Οι παλιοί κωδικοί σε καθαρό κείμενο γίνονται hash αμέσως μετά (effect). */
const readStoredCodes = (): LocalCode[] => {
  if (remote) return [];
  try {
    const current = localStorage.getItem(LOCAL_STORAGE_CODES_KEY);
    if (current) return parseStoredCodes(current);

    const v2 = parseStoredCodes(localStorage.getItem(LEGACY_CODES_KEY_V2));
    if (v2.length > 0) return v2;

    // v1: πριν τους ρόλους όλοι είχαν πλήρη πρόσβαση. Ο παλαιότερος κωδικός γίνεται
    // Διαχειριστής, οι υπόλοιποι Εργάτες.
    const legacy = parseStoredCodes(localStorage.getItem(LEGACY_CODES_KEY_V1));
    if (legacy.length === 0) return [];
    const oldest = [...legacy].sort((a, b) => a.createdAt - b.createdAt)[0].id;
    return legacy.map((entry) => ({ ...entry, role: (entry.id === oldest ? 'admin' : 'worker') as Role }));
  } catch {
    return [];
  }
};

const matchesLocalCode = async (entry: LocalCode, code: string) =>
  entry.salt && entry.hash ? verifyCode(code, { salt: entry.salt, hash: entry.hash }) : entry.code === code;

const readStoredSession = (): SessionUser | null => {
  if (remote) return null;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Παλιές συνεδρίες είχαν `expiresAt` (30 ημέρες)· πλέον αγνοείται.
    if (parsed?.user?.id) {
      // Ο ρόλος παίρνεται πάντα από τη λίστα κωδικών (βλ. currentUser), όχι από τη συνεδρία.
      return { id: parsed.user.id, label: parsed.user.label || 'Χρήστης', role: 'worker' };
    }
  } catch {
    // ignore corrupted session
  }
  return null;
};

// Αποθηκεύεται μόνο ό,τι έχει γίνει hash — ποτέ κωδικός σε καθαρό κείμενο.
const persistCodes = (list: LocalCode[]) => {
  try {
    const safe = list
      .filter((entry) => entry.salt && entry.hash)
      .map(({ id, label, role, createdAt, salt, hash }) => ({ id, label, role, createdAt, salt, hash }));
    localStorage.setItem(LOCAL_STORAGE_CODES_KEY, JSON.stringify(safe));
  } catch {
    // storage full or unavailable — keep in-memory state
  }
};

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
  // Local: όλοι οι κωδικοί. Firebase: μόνο για Διαχειριστή (τα rules δεν επιτρέπουν σε Εργάτη).
  // Local mode: μαζί με το hash του κωδικού (μένει μέσα στο context· στο UI πάει μόνο publicCodes).
  const [codes, setCodes] = useState<LocalCode[]>(readStoredCodes);
  const publicCodes = useMemo<AccessCode[]>(
    () => codes.map(({ id, label, role, createdAt }) => ({ id, label, role, createdAt })),
    [codes]
  );
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(readStoredSession);
  // Firebase: το έγγραφο του δικού μας κωδικού (όνομα + ρόλος), η πηγή αλήθειας για τον ρόλο.
  const [ownCode, setOwnCode] = useState<AccessCode | null>(null);

  // Μόνο για Firebase: μέχρι να απαντήσει το Firebase Auth δεν ξέρουμε αν είμαστε συνδεδεμένοι.
  const [authResolved, setAuthResolved] = useState<boolean>(!remote);
  // Firebase: `meta/setup` υπάρχει ή όχι. null = δεν το ξέρουμε ακόμη (π.χ. χωρίς σύνδεση).
  const [setupDone, setSetupDone] = useState<boolean | null>(null);
  const canRegister = remote ? setupDone === false : codes.length === 0;

  // Όνομα και ρόλος από τον κωδικό (Firestore cache ή localStorage). Ο ρόλος στο token
  // μένει μόνο ως αρχική τιμή μέχρι να φορτώσει το έγγραφο.
  const currentUser = useMemo<SessionUser | null>(() => {
    if (!sessionUser) return null;
    const source = remote ? ownCode : codes.find((entry) => entry.id === sessionUser.id);
    return source ? { ...sessionUser, label: source.label, role: source.role } : sessionUser;
  }, [sessionUser, ownCode, codes]);

  const isAdmin = currentUser?.role === 'admin';
  const loading = !authResolved;

  // Drop everything the demo build wrote to this browser.
  useEffect(() => {
    LEGACY_KEYS.forEach((key) => localStorage.removeItem(key));
  }, []);

  // Local mode: κωδικοί από v1/v2 σε καθαρό κείμενο → hash, και σβήσιμο των παλιών κλειδιών.
  useEffect(() => {
    if (remote || !codes.some((entry) => entry.code !== undefined && !entry.hash)) return;
    let cancelled = false;
    void (async () => {
      const migrated = await Promise.all(
        codes.map(async ({ code, ...entry }) =>
          entry.hash || code === undefined ? entry : { ...entry, ...(await hashCode(code)) }
        )
      );
      if (cancelled) return;
      setCodes(migrated);
      persistCodes(migrated);
      localStorage.removeItem(LEGACY_CODES_KEY_V2);
      localStorage.removeItem(LEGACY_CODES_KEY_V1);
    })();
    return () => {
      cancelled = true;
    };
  }, [codes]);

  // Firebase: η συνεδρία είναι ο χρήστης του Firebase Auth.
  useEffect(() => {
    if (!remote) return;
    const firebaseAuth = remote.auth;

    return onAuthStateChanged(firebaseAuth, async (user) => {
      if (!user) {
        setSessionUser(null);
        setOwnCode(null);
        setAuthResolved(true);
        return;
      }

      let label = 'Χρήστης';
      let role: Role = 'worker';
      try {
        const token = await user.getIdTokenResult();
        if (typeof token.claims.label === 'string') label = token.claims.label;
        role = parseRole(token.claims.role);
      } catch {
        // offline με ληγμένο token — όνομα και ρόλος θα έρθουν από το έγγραφο του κωδικού
      }

      setSessionUser({ id: user.uid, label, role });
      setAuthResolved(true);
    });
  }, []);

  // Firebase: έχει γίνει η αρχική εγκατάσταση; Το διαβάζουν όλοι, και πριν συνδεθούν (rules).
  // Έγγραφο που «δεν υπάρχει» στην cache δεν αποδεικνύει τίποτα: μετρά μόνο η απάντηση του server.
  useEffect(() => {
    if (!remote || sessionUser) return;
    return onSnapshot(
      doc(remote.db, 'meta', 'setup'),
      (snap) => {
        if (snap.exists()) setSetupDone(true);
        else if (!snap.metadata.fromCache) setSetupDone(false);
      },
      (err) => console.warn('Setup state sync error:', err)
    );
  }, [sessionUser]);

  // Firebase: το δικό μας έγγραφο κωδικού — ρόλος, όνομα, και αποσύνδεση αν διαγραφεί.
  useEffect(() => {
    if (!remote || !sessionUser) return;
    const firebaseAuth = remote.auth;

    return onSnapshot(
      dataDoc(remote.db, 'accessCodes', sessionUser.id),
      (snap) => {
        if (snap.exists()) {
          setOwnCode(toAccessCode(snap.id, snap.data()));
        } else if (!snap.metadata.fromCache) {
          // Ο κωδικός μας διαγράφηκε από άλλη συσκευή.
          void signOut(firebaseAuth);
        }
      },
      (err) => {
        console.warn('Own access code sync error:', err);
        if (err.code === 'permission-denied') void signOut(firebaseAuth);
      }
    );
  }, [sessionUser?.id]);

  // Firebase: λίστα όλων των κωδικών, μόνο για Διαχειριστή.
  useEffect(() => {
    if (!remote) return;
    if (!sessionUser || !isAdmin) {
      setCodes([]);
      return;
    }

    return onSnapshot(
      dataCollection(remote.db, 'accessCodes'),
      (snap) => {
        const loaded = snap.docs.map((docSnap) => toAccessCode(docSnap.id, docSnap.data()));
        setCodes(loaded.sort((a, b) => a.createdAt - b.createdAt));
      },
      (err) => console.warn('Firestore access codes sync error:', err)
    );
  }, [sessionUser?.id, isAdmin]);

  // Local: μια συνεδρία που δείχνει σε διαγραμμένο κωδικό δεν ισχύει πια.
  useEffect(() => {
    if (remote || !sessionUser) return;
    if (!codes.some((entry) => entry.id === sessionUser.id)) {
      setSessionUser(null);
      localStorage.removeItem(LOCAL_STORAGE_SESSION_KEY);
    }
  }, [codes, sessionUser]);

  const saveLocalSession = (user: SessionUser) => {
    setSessionUser(user);
    localStorage.setItem(LOCAL_STORAGE_SESSION_KEY, JSON.stringify({ user }));
  };

  const loginWithCode = async (label: string, code: string): Promise<Result> => {
    const name = cleanLabel(label);
    const cleanCode = code.replace(/\D/g, '');
    if (!name) return { success: false, message: 'Εισάγετε το όνομά σας.' };

    if (remote && callables) {
      try {
        const { data } = await callables.login({ label: name, code: cleanCode });
        await signInWithCustomToken(remote.auth, data.token);
        return { success: true };
      } catch (err) {
        return { success: false, message: describeError(err) };
      }
    }

    // Τα ονόματα είναι μοναδικά: βρίσκουμε τον χρήστη και ελέγχουμε το hash του κωδικού του.
    const candidate = codes.find((entry) => normalizeLabel(entry.label) === normalizeLabel(name));
    const found = candidate && (await matchesLocalCode(candidate, cleanCode)) ? candidate : null;
    if (!found) {
      return { success: false, message: 'Λάθος όνομα ή κωδικός. Δοκιμάστε ξανά.' };
    }
    saveLocalSession({ id: found.id, label: found.label, role: found.role });
    return { success: true };
  };

  const logout = () => {
    if (remote) {
      void signOut(remote.auth);
      return;
    }
    setSessionUser(null);
    localStorage.removeItem(LOCAL_STORAGE_SESSION_KEY);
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

    if (callables) {
      try {
        const { data } = await callables.create({ label: name, code: cleanCode, role });
        return { success: true, entry: data };
      } catch (err) {
        return { success: false, message: describeError(err) };
      }
    }

    const entry: LocalCode = {
      id: `code-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: name,
      role,
      createdAt: Date.now(),
      ...(await hashCode(cleanCode)),
    };

    const updated = [...codes, entry];
    setCodes(updated);
    persistCodes(updated);
    return { success: true, entry: { id: entry.id, label: entry.label, role: entry.role, createdAt: entry.createdAt } };
  };

  // Μόνο ο πρώτος κωδικός, που γίνεται Διαχειριστής· τους επόμενους τους προσθέτει εκείνος από
  // τους Κωδικούς. Με Firebase το αποφασίζει ο server, σε local mode ο έλεγχος είναι εδώ.
  const registerCode = async (label: string, code: string): Promise<Result> => {
    const name = cleanLabel(label);
    const cleanCode = code.replace(/\D/g, '');

    if (remote && callables) {
      // Χωρίς σύνδεση δεν βλέπουμε τη λίστα· τη μοναδικότητα του ονόματος την ελέγχει ο server.
      const invalid = validateNewCode(name, cleanCode, []);
      if (invalid) return { success: false, message: invalid };

      try {
        const { data } = await callables.register({ label: name, code: cleanCode });
        await signInWithCustomToken(remote.auth, data.token);
        return { success: true };
      } catch (err) {
        return { success: false, message: describeError(err) };
      }
    }

    // Από το localStorage και όχι από τη μνήμη: μια άλλη καρτέλα μπορεί να έχει ήδη γράψει τον πρώτο.
    if (readStoredCodes().length > 0) return { success: false, message: 'Η εγγραφή γίνεται μόνο από τον Διαχειριστή' };

    const invalid = validateNewCode(name, cleanCode, codes);
    if (invalid) return { success: false, message: invalid };

    const entry: LocalCode = {
      id: `code-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: name,
      role: 'admin',
      createdAt: Date.now(),
      ...(await hashCode(cleanCode)),
    };
    const updated = [...codes, entry];
    setCodes(updated);
    persistCodes(updated);
    saveLocalSession({ id: entry.id, label: entry.label, role: entry.role });
    return { success: true };
  };

  const removeCode = async (id: string): Promise<Result> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }

    if (remote && callables) {
      try {
        await callables.remove({ id });
      } catch (err) {
        return { success: false, message: describeError(err) };
      }
      if (sessionUser?.id === id) logout();
      return { success: true };
    }

    const target = codes.find((entry) => entry.id === id);
    const admins = codes.filter((entry) => entry.role === 'admin');
    if (target?.role === 'admin' && admins.length <= 1) {
      return { success: false, message: 'Δεν μπορείτε να διαγράψετε τον τελευταίο Διαχειριστή.' };
    }

    const updated = codes.filter((entry) => entry.id !== id);
    setCodes(updated);
    persistCodes(updated);
    if (sessionUser?.id === id) logout();
    return { success: true };
  };

  const changeRole = async (id: string, role: Role): Promise<Result> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }

    if (remote && callables) {
      try {
        await callables.setRole({ id, role });
        return { success: true };
      } catch (err) {
        return { success: false, message: describeError(err) };
      }
    }

    const target = codes.find((entry) => entry.id === id);
    if (!target) return { success: false, message: 'Ο χρήστης δεν υπάρχει πλέον.' };
    const admins = codes.filter((entry) => entry.role === 'admin');
    if (role === 'worker' && target.role === 'admin' && admins.length <= 1) {
      return { success: false, message: 'Πρέπει να μείνει τουλάχιστον ένας Διαχειριστής.' };
    }
    const updated = codes.map((entry) => (entry.id === id ? { ...entry, role } : entry));
    setCodes(updated);
    persistCodes(updated);
    return { success: true };
  };

  const resetCode = async (id: string, code: string): Promise<Result> => {
    if (!isAdmin) {
      return { success: false, message: 'Μόνο ο Διαχειριστής μπορεί να το κάνει αυτό.' };
    }
    const cleanCode = code.replace(/\D/g, '');
    if (cleanCode.length !== CODE_LENGTH) {
      return { success: false, message: `Ο κωδικός πρέπει να έχει ${CODE_LENGTH} ψηφία.` };
    }

    if (remote && callables) {
      try {
        await callables.reset({ id, code: cleanCode });
        return { success: true };
      } catch (err) {
        return { success: false, message: describeError(err) };
      }
    }

    if (!codes.some((entry) => entry.id === id)) return { success: false, message: 'Ο χρήστης δεν υπάρχει πλέον.' };
    const secret = await hashCode(cleanCode);
    const updated = codes.map(({ code: _legacy, ...entry }) => (entry.id === id ? { ...entry, ...secret } : entry));
    setCodes(updated);
    persistCodes(updated);
    return { success: true };
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAdmin,
        codes: publicCodes,
        resetCode,
        loading,
        loginWithCode,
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
