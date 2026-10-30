import React, { createContext, useContext, useEffect, useState } from 'react';
import { 
  collection, 
  doc, 
  setDoc, 
  updateDoc, 
  onSnapshot 
} from 'firebase/firestore';

import { db, isFirebaseConfigured } from '../lib/firebase';
import type { UserProfile, UserRole } from '../types';

interface AuthContextType {
  currentUser: UserProfile | null;
  users: UserProfile[];
  loading: boolean;
  isAdmin: boolean;
  loginWithPin: (pin: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  addUser: (displayName: string, pin: string, role: UserRole) => Promise<void>;
  toggleUserActive: (uid: string) => Promise<void>;
  updateUserRole: (uid: string, role: UserRole) => Promise<void>;
  switchUserFast: (uid: string) => void;
}

const DEFAULT_USERS: UserProfile[] = [
  {
    uid: 'user-admin-1',
    displayName: 'Νίκος (Admin)',
    role: 'admin',
    pin: '1234',
    active: true,
  },
  {
    uid: 'user-staff-1',
    displayName: 'Μαρία',
    role: 'staff',
    pin: '5678',
    active: true,
  },
  {
    uid: 'user-staff-2',
    displayName: 'Γιώργος',
    role: 'staff',
    pin: '9999',
    active: true,
  },
];

const LOCAL_STORAGE_USERS_KEY = 'stocktracer_users_list';
const LOCAL_STORAGE_SESSION_KEY = 'stocktracer_session_user';
const SESSION_DURATION_DAYS = 30;

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [users, setUsers] = useState<UserProfile[]>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_USERS_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return DEFAULT_USERS;
  });

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    try {
      const savedSession = localStorage.getItem(LOCAL_STORAGE_SESSION_KEY);
      if (savedSession) {
        const parsed = JSON.parse(savedSession);
        // Check 30-day session expiry
        const now = Date.now();
        if (parsed.expiresAt && parsed.expiresAt > now && parsed.user) {
          return parsed.user;
        }
      }
    } catch {
      // fallback
    }
    // Default to first user for easy immediate testing
    return DEFAULT_USERS[0];
  });

  const [loading, setLoading] = useState<boolean>(true);

  // Sync users with Firestore if configured
  useEffect(() => {
    if (isFirebaseConfigured && db) {
      const usersCol = collection(db, 'users');
      const unsubscribe = onSnapshot(usersCol, (snap) => {
        if (!snap.empty) {
          const loaded: UserProfile[] = [];
          snap.forEach((d) => {
            const data = d.data();
            loaded.push({
              uid: d.id,
              displayName: data.displayName || 'Χρήστης',
              role: data.role || 'staff',
              pin: data.pin || '1234',
              active: data.active !== false,
            });
          });
          setUsers(loaded);
          localStorage.setItem(LOCAL_STORAGE_USERS_KEY, JSON.stringify(loaded));
        } else {
          // Initialize default users in Firestore
          DEFAULT_USERS.forEach(async (u) => {
            await setDoc(doc(db!, 'users', u.uid), u);
          });
          setUsers(DEFAULT_USERS);
        }
        setLoading(false);
      }, (err) => {
        console.warn('Firestore users sync error:', err);
        setLoading(false);
      });

      return () => unsubscribe();
    } else {
      setLoading(false);
    }
  }, []);

  const saveSession = (user: UserProfile) => {
    const session = {
      user,
      expiresAt: Date.now() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000,
    };
    localStorage.setItem(LOCAL_STORAGE_SESSION_KEY, JSON.stringify(session));
  };

  const loginWithPin = async (pin: string): Promise<{ success: boolean; message?: string }> => {
    const cleanPin = pin.trim();
    const found = users.find((u) => u.pin === cleanPin);

    if (!found) {
      return { success: false, message: 'Λάθος PIN. Προσπαθήστε ξανά.' };
    }

    if (!found.active) {
      return { success: false, message: 'Ο λογαριασμός είναι απενεργοποιημένος από τον διαχειριστή.' };
    }

    setCurrentUser(found);
    saveSession(found);
    return { success: true };
  };

  const logout = () => {
    setCurrentUser(null);
    localStorage.removeItem(LOCAL_STORAGE_SESSION_KEY);
  };

  const switchUserFast = (uid: string) => {
    const found = users.find((u) => u.uid === uid && u.active);
    if (found) {
      setCurrentUser(found);
      saveSession(found);
    }
  };

  const addUser = async (displayName: string, pin: string, role: UserRole) => {
    const newUid = `user-${Date.now()}`;
    const newUser: UserProfile = {
      uid: newUid,
      displayName: displayName.trim(),
      pin: pin.trim(),
      role,
      active: true,
    };

    const updated = [...users, newUser];
    setUsers(updated);
    localStorage.setItem(LOCAL_STORAGE_USERS_KEY, JSON.stringify(updated));

    if (isFirebaseConfigured && db) {
      await setDoc(doc(db, 'users', newUid), newUser);
    }
  };

  const toggleUserActive = async (uid: string) => {
    const updated = users.map((u) => 
      u.uid === uid ? { ...u, active: !u.active } : u
    );
    setUsers(updated);
    localStorage.setItem(LOCAL_STORAGE_USERS_KEY, JSON.stringify(updated));

    if (isFirebaseConfigured && db) {
      const target = updated.find((u) => u.uid === uid);
      if (target) {
        await updateDoc(doc(db, 'users', uid), { active: target.active });
      }
    }
  };

  const updateUserRole = async (uid: string, role: UserRole) => {
    const updated = users.map((u) => 
      u.uid === uid ? { ...u, role } : u
    );
    setUsers(updated);
    localStorage.setItem(LOCAL_STORAGE_USERS_KEY, JSON.stringify(updated));

    if (isFirebaseConfigured && db) {
      await updateDoc(doc(db, 'users', uid), { role });
    }
  };

  const isAdmin = currentUser?.role === 'admin';

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        users,
        loading,
        isAdmin,
        loginWithPin,
        logout,
        addUser,
        toggleUserActive,
        updateUserRole,
        switchUserFast,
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
