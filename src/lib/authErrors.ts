import { FirebaseError } from 'firebase/app';

import { PASSWORD_REQUIREMENTS_MESSAGE } from './password';

// Σφάλματα του Firebase Auth στα ελληνικά. Τα `wrong-password` και `user-not-found` τα δίνει ο emulator (και παλιές
// ρυθμίσεις του Auth) αντί για `invalid-credential`: η οθόνη σύνδεσης δείχνει και στις τρεις περιπτώσεις το ίδιο.
const LOGIN_ERRORS: Record<string, string> = {
  'auth/invalid-credential': 'Λάθος email ή κωδικός.',
  'auth/wrong-password': 'Λάθος email ή κωδικός.',
  'auth/user-not-found': 'Λάθος email ή κωδικός.',
  'auth/too-many-requests': 'Πολλές προσπάθειες. Δοκιμάστε ξανά αργότερα.',
  'auth/network-request-failed': 'Δεν υπάρχει σύνδεση με το internet. Ελέγξτε το δίκτυο.',
  'auth/invalid-email': 'Το email δεν είναι έγκυρο.',
  'auth/password-does-not-meet-requirements': PASSWORD_REQUIREMENTS_MESSAGE,
  'auth/weak-password': PASSWORD_REQUIREMENTS_MESSAGE,
};

export const INVALID_EMAIL_MESSAGE = LOGIN_ERRORS['auth/invalid-email'];

/** Μήνυμα για την οθόνη σύνδεσης. Άγνωστο σφάλμα: γενικό μήνυμα (και καταγραφή στην κονσόλα). */
export const describeAuthError = (err: unknown): string => {
  if (err instanceof FirebaseError && LOGIN_ERRORS[err.code]) return LOGIN_ERRORS[err.code];
  console.warn('Auth request failed:', err);
  return 'Η σύνδεση απέτυχε. Δοκιμάστε ξανά.';
};

