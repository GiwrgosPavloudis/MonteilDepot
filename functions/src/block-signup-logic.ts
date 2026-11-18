/**
 * Λογική της blocking function `beforeUserCreated` (χωρίς Firebase, ώστε να ελέγχεται απευθείας).
 * Κάθε δημιουργία χρήστη που φτάνει στο blocking function προέρχεται από client (accounts:signUp: email/κωδικός,
 * ανώνυμος, OAuth)· ο Admin SDK (`createUser`) δεν περνά ποτέ από blocking functions. Άρα απορρίπτεται πάντα.
 */
export const SIGNUP_BLOCKED_MESSAGE = 'Η εγγραφή γίνεται μόνο μέσω αίτησης';

/** Ο κωδικός σφάλματος HttpsError για απόρριψη. */
export const SIGNUP_BLOCKED_CODE = 'permission-denied';
