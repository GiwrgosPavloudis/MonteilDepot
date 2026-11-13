import { FirebaseError } from 'firebase/app';

// Σφάλματα του Firebase Auth στα ελληνικά. Τα `wrong-password` και `user-not-found` τα δίνει ο emulator (και παλιές
// ρυθμίσεις του Auth) αντί για `invalid-credential`: η οθόνη σύνδεσης δείχνει και στις τρεις περιπτώσεις το ίδιο.
const LOGIN_ERRORS: Record<string, string> = {
  'auth/invalid-credential': 'Λάθος email ή κωδικός.',
  'auth/wrong-password': 'Λάθος email ή κωδικός.',
  'auth/user-not-found': 'Λάθος email ή κωδικός.',
  'auth/too-many-requests': 'Πολλές προσπάθειες. Δοκιμάστε ξανά αργότερα.',
  'auth/network-request-failed': 'Δεν υπάρχει σύνδεση με το internet. Ελέγξτε το δίκτυο.',
  'auth/invalid-email': 'Το email δεν είναι έγκυρο.',
};

export const INVALID_EMAIL_MESSAGE = LOGIN_ERRORS['auth/invalid-email'];

/** Μήνυμα για την οθόνη σύνδεσης. Άγνωστο σφάλμα: γενικό μήνυμα (και καταγραφή στην κονσόλα). */
export const describeAuthError = (err: unknown): string => {
  if (err instanceof FirebaseError && LOGIN_ERRORS[err.code]) return LOGIN_ERRORS[err.code];
  console.warn('Auth request failed:', err);
  return 'Η σύνδεση απέτυχε. Δοκιμάστε ξανά.';
};

/**
 * Μήνυμα για τον Διαχειριστή όταν στέλνει email επαναφοράς: το πραγματικό σφάλμα, με τον κωδικό του στο τέλος για
 * να βρίσκεται η αιτία. (Η οθόνη σύνδεσης δείχνει πάντα ουδέτερο μήνυμα, ώστε να μη φαίνεται ποιος έχει λογαριασμό.)
 */
export const describeResetEmailError = (err: unknown): string => {
  const code = err instanceof FirebaseError ? err.code : 'άγνωστο σφάλμα';
  const known: Record<string, string> = {
    'auth/user-not-found': 'Δεν υπάρχει λογαριασμός με αυτό το email.',
    'auth/invalid-email': 'Το email δεν είναι έγκυρο.',
    'auth/missing-email': 'Λείπει το email.',
    'auth/too-many-requests': 'Πολλές προσπάθειες. Δοκιμάστε ξανά αργότερα.',
    'auth/network-request-failed': 'Δεν υπάρχει σύνδεση με το internet. Ελέγξτε το δίκτυο.',
    'auth/unauthorized-continue-uri': 'Το domain της εφαρμογής δεν είναι εγκεκριμένο στο Firebase Auth.',
  };
  if (!(err instanceof FirebaseError)) console.warn('Password reset email failed:', err);
  return `${known[code] ?? 'Η αποστολή του email απέτυχε.'} (${code})`;
};
