import { useEffect, useState } from 'react';

/**
 * Αν η συσκευή έχει σύνδεση στο δίκτυο (navigator.onLine + online/offline events).
 * Δεν εγγυάται ότι φτάνουμε τον server — για αυτό υπάρχει η ένδειξη «Δεν έχει αποθηκευτεί
 * ακόμη» στα είδη (Firestore `hasPendingWrites`).
 */
export const useOnlineStatus = (): boolean => {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  return online;
};
