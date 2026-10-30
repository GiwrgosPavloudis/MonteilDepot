import React, { createContext, useContext, useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore';

import { db, isFirebaseConfigured } from '../lib/firebase';
import type { AccessCode, SessionUser } from '../types';

interface AuthContextType {
  currentUser: SessionUser | null;
  codes: AccessCode[];
  loading: boolean;
  loginWithCode: (code: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  addCode: (
    label: string,
    code: string
  ) => Promise<{ success: boolean; message?: string; entry?: AccessCode }>;
  registerFirstCode: (label: string, code: string) => Promise<{ success: boolean; message?: string }>;
  removeCode: (id: string) => Promise<void>;
}

export const CODE_LENGTH = 4;

const LOCAL_STORAGE_CODES_KEY = 'stocktracer_access_codes_v1';
const LOCAL_STORAGE_SESSION_KEY = 'stocktracer_session_v2';
const SESSION_DURATION_DAYS = 30;

// Keys from the previous demo build. Removed on boot so no fake user or item
// survives in the browser after the upgrade.
const LEGACY_KEYS = [
  'stocktracer_users_list',
  'stocktracer_session_user',
  'stocktracer_items_v2',
  'stocktracer_movements_v2',
];

const readStoredCodes = (): AccessCode[] => {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_CODES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is AccessCode => {
        if (!entry || typeof entry !== 'object') return false;
        const candidate = entry as Partial<AccessCode>;
        return typeof candidate.id === 'string' && typeof candidate.code === 'string';
      })
      .map((entry) => ({
        id: entry.id,
        label: entry.label || 'Κωδικός',
        code: entry.code,
        createdAt: entry.createdAt || 0,
      }));
  } catch {
    return [];
  }
};

const readStoredSession = (): SessionUser | null => {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.expiresAt > Date.now() && parsed?.user?.id) {
      return { id: parsed.user.id, label: parsed.user.label || 'Χρήστης' };
    }
  } catch {
    // ignore corrupted session
  }
  return null;
};

const persistCodes = (list: AccessCode[]) => {
  try {
    localStorage.setItem(LOCAL_STORAGE_CODES_KEY, JSON.stringify(list));
  } catch {
    // storage full or unavailable — keep in-memory state
  }
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [codes, setCodes] = useState<AccessCode[]>(readStoredCodes);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(readStoredSession);
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured && Boolean(db));

  // Drop everything the demo build wrote to this browser.
  useEffect(() => {
    LEGACY_KEYS.forEach((key) => localStorage.removeItem(key));
  }, []);

  // Sync access codes with Firestore when configured. On failure (e.g. rules
  // require Firebase Auth) the app keeps working from localStorage.
  useEffect(() => {
    if (!isFirebaseConfigured || !db) {
      setLoading(false);
      return;
    }

    const unsubscribe = onSnapshot(
      collection(db, 'accessCodes'),
      (snap) => {
        const loaded: AccessCode[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          loaded.push({
            id: docSnap.id,
            label: data.label || 'Κωδικός',
            code: String(data.code || ''),
            createdAt: Number(data.createdAt || 0),
          });
        });
        setCodes(loaded);
        persistCodes(loaded);
        setLoading(false);
      },
      (err) => {
        console.warn('Firestore access codes sync error:', err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // A session that points to a removed code is no longer valid.
  useEffect(() => {
    if (loading || !currentUser) return;
    if (!codes.some((entry) => entry.id === currentUser.id)) {
      setCurrentUser(null);
      localStorage.removeItem(LOCAL_STORAGE_SESSION_KEY);
    }
  }, [codes, currentUser, loading]);

  const saveSession = (user: SessionUser) => {
    localStorage.setItem(
      LOCAL_STORAGE_SESSION_KEY,
      JSON.stringify({
        user,
        expiresAt: Date.now() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000,
      })
    );
  };

  const loginWithCode = async (
    code: string
  ): Promise<{ success: boolean; message?: string }> => {
    const cleanCode = code.replace(/\D/g, '');
    const found = codes.find((entry) => entry.code === cleanCode);

    if (!found) {
      return { success: false, message: 'Λάθος κωδικός. Δοκιμάστε ξανά.' };
    }

    const session: SessionUser = { id: found.id, label: found.label };
    setCurrentUser(session);
    saveSession(session);
    return { success: true };
  };

  const logout = () => {
    setCurrentUser(null);
    localStorage.removeItem(LOCAL_STORAGE_SESSION_KEY);
  };

  const addCode = async (
    label: string,
    code: string
  ): Promise<{ success: boolean; message?: string; entry?: AccessCode }> => {
    const cleanLabel = label.trim();
    const cleanCode = code.replace(/\D/g, '');

    if (!cleanLabel) {
      return { success: false, message: 'Εισάγετε όνομα για τον κωδικό.' };
    }
    if (cleanCode.length !== CODE_LENGTH) {
      return { success: false, message: `Ο κωδικός πρέπει να έχει ${CODE_LENGTH} ψηφία.` };
    }
    if (codes.some((entry) => entry.code === cleanCode)) {
      return { success: false, message: 'Ο κωδικός χρησιμοποιείται ήδη.' };
    }

    const entry: AccessCode = {
      id: `code-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: cleanLabel,
      code: cleanCode,
      createdAt: Date.now(),
    };

    const updated = [...codes, entry];
    setCodes(updated);
    persistCodes(updated);

    if (isFirebaseConfigured && db) {
      try {
        await setDoc(doc(db, 'accessCodes', entry.id), {
          label: entry.label,
          code: entry.code,
          createdAt: entry.createdAt,
        });
      } catch (err) {
        console.warn('Firestore write failed, kept local copy:', err);
      }
    }

    return { success: true, entry };
  };

  /**
   * Πρώτη εκκίνηση: δημιουργεί τον πρώτο κωδικό και συνδέει αμέσως τον χρήστη.
   */
  const registerFirstCode = async (label: string, code: string) => {
    if (codes.length > 0) {
      return { success: false, message: 'Υπάρχει ήδη ενεργός κωδικός.' };
    }

    const result = await addCode(label, code);
    if (result.success && result.entry) {
      const session: SessionUser = { id: result.entry.id, label: result.entry.label };
      setCurrentUser(session);
      saveSession(session);
    }

    return { success: result.success, message: result.message };
  };

  const removeCode = async (id: string) => {
    const updated = codes.filter((entry) => entry.id !== id);
    setCodes(updated);
    persistCodes(updated);

    if (currentUser?.id === id) {
      logout();
    }

    if (isFirebaseConfigured && db) {
      try {
        await deleteDoc(doc(db, 'accessCodes', id));
      } catch (err) {
        console.warn('Firestore delete failed, kept local state:', err);
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        codes,
        loading,
        loginWithCode,
        logout,
        addCode,
        registerFirstCode,
        removeCode,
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
