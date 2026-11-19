import { useEffect, useState } from 'react';

/** Η τρέχουσα ώρα ως state, με ανανέωση ανά `intervalMs` (60″ από προεπιλογή): ώστε το render να μην καλεί `Date.now()`. */
export const useNow = (intervalMs = 60_000): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
};
