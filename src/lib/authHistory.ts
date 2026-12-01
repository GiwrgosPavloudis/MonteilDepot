import { useCallback, useEffect, useRef, useState } from 'react';

export type AuthScreen = 'landing' | 'login' | 'signup';

/** Κάθε οθόνη εκτός σύνδεσης είναι εγγραφή στο ιστορικό, ώστε το «πίσω» του browser να γυρνά στην προηγούμενη. */
interface AuthEntry {
  mdAuth: AuthScreen;
  /** Θέση μέσα στις δικές μας εγγραφές (0 = η πρώτη). */
  mdIdx: number;
  /** Η οθόνη της πρώτης δικής μας εγγραφής. */
  mdRoot: AuthScreen;
}

const isEntry = (value: unknown): value is AuthEntry => {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.mdAuth === 'string' && typeof v.mdIdx === 'number' && typeof v.mdRoot === 'string';
};

/** Η εγγραφή της εφαρμογής μετά τη σύνδεση: δεν είναι οθόνη εκτός σύνδεσης, το popstate τη αγνοεί. */
const APP_STATE = { mdApp: true } as const;

const currentEntry = (): AuthEntry | null => (isEntry(window.history.state) ? window.history.state : null);

/**
 * Η οθόνη εκτός σύνδεσης (landing / σύνδεση / αίτηση) με ιστορικό browser.
 * - `go` προσθέτει εγγραφή (push), δεν αντικαθιστά την προηγούμενη.
 * - Δίχτυ ασφαλείας: αν η σύνδεση ανοίγει απευθείας (άλλο site ή καθόλου referrer), η landing μπαίνει πριν από αυτήν.
 * - Μετά τη σύνδεση οι δικές μας εγγραφές μαζεύονται σε μία (της εφαρμογής): ένα «πίσω» βγάζει από το site. Στην
 *   αποσύνδεση η εγγραφή γίνεται καθαρή σύνδεση (απόφαση του χρήστη, 1/12/2026): ο χρήστης που έφυγε δεν ξαναβλέπει
 *   landing. Ένα «πίσω» από εκεί βγάζει από το site (καμία προηγούμενη εγγραφή της εφαρμογής).
 * - `home` γυρνά στην landing με «πίσω» όταν υπάρχει δική μας landing πίσω, αλλιώς την αντικαθιστά.
 */
export const useAuthScreen = (initial: () => AuthScreen, safetyNet: boolean, loggedIn: boolean) => {
  const wasLoggedIn = useRef(false);
  const collapsing = useRef(false);
  const [screen, setScreen] = useState<AuthScreen>(() => currentEntry()?.mdAuth ?? initial());

  useEffect(() => {
    // Επαναφόρτωση ή δεύτερη εκτέλεση (StrictMode): η εγγραφή υπάρχει ήδη.
    if (!currentEntry()) {
      const start = initial();
      if (safetyNet && start !== 'landing' && !document.referrer.startsWith(window.location.origin)) {
        const loginUrl = window.location.pathname + window.location.search + window.location.hash;
        const home = new URL(window.location.href);
        home.searchParams.delete('screen');
        window.history.replaceState({ mdAuth: 'landing', mdIdx: 0, mdRoot: 'landing' } satisfies AuthEntry, '', home.pathname + home.search + home.hash);
        window.history.pushState({ mdAuth: start, mdIdx: 1, mdRoot: 'landing' } satisfies AuthEntry, '', loginUrl);
      } else {
        window.history.replaceState({ mdAuth: start, mdIdx: 0, mdRoot: start } satisfies AuthEntry, '');
      }
    }
    const onPop = (event: PopStateEvent) => {
      // Τέλος της μάζεψης μετά τη σύνδεση: η πρώτη δική μας εγγραφή γίνεται εγγραφή εφαρμογής.
      if (collapsing.current) {
        collapsing.current = false;
        window.history.replaceState(APP_STATE, '');
        return;
      }
      if (isEntry(event.state)) setScreen(event.state.mdAuth);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // Τρέχει μία φορά, όταν ανοίγει η σελίδα.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Σύνδεση: μάζεμα των εγγραφών landing/σύνδεσης. Αποσύνδεση: καθαρή landing. Με currentUser η MainContent δείχνει
  // πάντα την εφαρμογή, άρα η landing δεν φαίνεται όσο γίνεται το go(-n).
  useEffect(() => {
    if (loggedIn === wasLoggedIn.current) return;
    wasLoggedIn.current = loggedIn;
    const entry = currentEntry();
    if (loggedIn) {
      if (entry && entry.mdIdx > 0) {
        collapsing.current = true;
        window.history.go(-entry.mdIdx);
      } else {
        window.history.replaceState(APP_STATE, '');
      }
    } else {
      window.history.replaceState({ mdAuth: 'login', mdIdx: 0, mdRoot: 'login' } satisfies AuthEntry, '');
      setScreen('login');
    }
  }, [loggedIn]);

  const go = useCallback((next: AuthScreen) => {
    const entry = currentEntry();
    if (entry?.mdAuth === next) return;
    window.history.pushState({ mdAuth: next, mdIdx: (entry?.mdIdx ?? 0) + 1, mdRoot: entry?.mdRoot ?? next } satisfies AuthEntry, '');
    setScreen(next);
  }, []);

  const home = useCallback(() => {
    const entry = currentEntry();
    if (entry && entry.mdIdx > 0 && entry.mdRoot === 'landing') {
      window.history.go(-entry.mdIdx); // το popstate βάζει την landing
      return;
    }
    window.history.replaceState({ mdAuth: 'landing', mdIdx: 0, mdRoot: 'landing' } satisfies AuthEntry, '');
    setScreen('landing');
  }, []);

  return { screen, go, home };
};
