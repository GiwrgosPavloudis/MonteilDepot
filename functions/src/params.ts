/** Παράμετροι και secrets που μοιράζονται πολλές functions (ένας ορισμός ανά όνομα). */
import { defineSecret, defineString } from 'firebase-functions/params';

export const RESEND_API_KEY = defineSecret('RESEND_API_KEY');

/** Το κλειδί υπογραφής των συνδέσμων «Έγκριση»/«Απόρριψη» του email νέας αίτησης (signup-token.ts). Μόνο ως secret, ποτέ στον κώδικα. */
export const SIGNUP_ACTION_SECRET = defineSecret('SIGNUP_ACTION_SECRET');

/** Πού πάνε οι ειδοποιήσεις για τον ιδιοκτήτη (νέα αίτηση εγγραφής). Κενό = καμία ειδοποίηση. Όχι στον κώδικα. */
export const OWNER_NOTIFY_EMAIL = defineString('OWNER_NOTIFY_EMAIL', { default: '' });

/** Αποστολέας email (π.χ. «Monteil Depot <noreply@monteildepot.com>»). Κενό = το fallback της email.ts (onboarding@resend.dev). */
export const EMAIL_FROM = defineString('EMAIL_FROM', { default: '' });

/** Τιμή παραμέτρου που δεν σκάει όταν λείπει ή δεν έχει φορτωθεί (π.χ. secret έξω από function). */
export const readParam = (param: { value: () => string }): string => {
  try {
    return param.value() || '';
  } catch {
    return '';
  }
};

/** Ο αποστολέας τη στιγμή της αποστολής (όχι σε module scope): παράμετρος, αλλιώς process.env. */
export const readEmailFrom = (): string => readParam(EMAIL_FROM) || process.env.EMAIL_FROM || '';
