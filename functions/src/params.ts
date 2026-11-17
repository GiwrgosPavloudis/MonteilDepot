/** Παράμετροι και secrets που μοιράζονται πολλές functions (ένας ορισμός ανά όνομα). */
import { defineSecret, defineString } from 'firebase-functions/params';

export const RESEND_API_KEY = defineSecret('RESEND_API_KEY');

/** Πού πάνε οι ειδοποιήσεις για τον ιδιοκτήτη (νέα αίτηση εγγραφής). Κενό = καμία ειδοποίηση. Όχι στον κώδικα. */
export const OWNER_NOTIFY_EMAIL = defineString('OWNER_NOTIFY_EMAIL', { default: '' });

/** Τιμή παραμέτρου που δεν σκάει όταν λείπει ή δεν έχει φορτωθεί (π.χ. secret έξω από function). */
export const readParam = (param: { value: () => string }): string => {
  try {
    return param.value() || '';
  } catch {
    return '';
  }
};
