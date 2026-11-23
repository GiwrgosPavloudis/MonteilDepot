/**
 * Email στον ιδιοκτήτη όταν έρχεται νέα αίτηση εγγραφής (`signupRequests/{uid}`). Ίδιος αποστολέας (email.ts) και ίδιο
 * secret (RESEND_API_KEY) με τις ειδοποιήσεις· παραλήπτης το OWNER_NOTIFY_EMAIL (functions/.env ή
 * `firebase functions:params`). Ό,τι κι αν συμβεί, δεν πετά σφάλμα: η αίτηση έχει ήδη γραφτεί.
 */
import { logger } from 'firebase-functions/v2';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';

// Πρώτο: ορίζει το region και τα όρια για όλες τις functions.
import './shared.js';
import { createEmailSender } from './email.js';
import { OWNER_NOTIFY_EMAIL, readEmailFrom, readParam, RESEND_API_KEY } from './params.js';
import { globalTriggerPath } from './paths.js';
import { notifyNewSignup } from './signup-notify-logic.js';

export const notifyOnSignupRequest = onDocumentCreated(
  { document: globalTriggerPath('signupRequests', 'uid'), secrets: [RESEND_API_KEY] },
  async (event) => {
    try {
      const data = event.data?.data();
      if (!data || data.status !== 'pending') return;
      const sendEmail = createEmailSender({
        env: { RESEND_API_KEY: readParam(RESEND_API_KEY), EMAIL_FROM: readEmailFrom() },
        fetchFn: (url, init) => fetch(url, init),
        emulator: process.env.FUNCTIONS_EMULATOR === 'true',
      });
      const created = Date.parse(event.time);
      await notifyNewSignup(
        { sendEmail, owner: readParam(OWNER_NOTIFY_EMAIL) || process.env.OWNER_NOTIFY_EMAIL || '', warn: (m) => logger.warn(m), info: (m) => logger.info(m) },
        event.params.uid,
        data,
        Number.isNaN(created) ? null : created
      );
    } catch (err) {
      logger.error('notifyOnSignupRequest failed', err instanceof Error ? err.name : 'unknown');
    }
  }
);
