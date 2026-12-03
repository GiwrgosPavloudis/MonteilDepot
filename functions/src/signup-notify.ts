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
import { OWNER_NOTIFY_EMAIL, readEmailFrom, readParam, RESEND_API_KEY, SIGNUP_ACTION_SECRET } from './params.js';
import { globalTriggerPath } from './paths.js';
import { createDecisionToken } from './signup-token.js';
import { notifyNewSignup } from './signup-notify-logic.js';

/** Η διεύθυνση της signupDecision: SIGNUP_DECISION_URL αν οριστεί (δοκιμές), αλλιώς από το project και το region. */
const decisionUrl = (): string => {
  const override = process.env.SIGNUP_DECISION_URL?.trim();
  if (override) return override;
  const project = process.env.GCLOUD_PROJECT?.trim();
  if (!project) return '';
  return process.env.FUNCTIONS_EMULATOR === 'true' ? `http://127.0.0.1:5001/${project}/europe-west1/signupDecision` : `https://europe-west1-${project}.cloudfunctions.net/signupDecision`;
};

export const notifyOnSignupRequest = onDocumentCreated(
  { document: globalTriggerPath('signupRequests', 'uid'), secrets: [RESEND_API_KEY, SIGNUP_ACTION_SECRET] },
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
      const secret = readParam(SIGNUP_ACTION_SECRET);
      const base = decisionUrl();
      await notifyNewSignup(
        { sendEmail, owner: readParam(OWNER_NOTIFY_EMAIL) || process.env.OWNER_NOTIFY_EMAIL || '',
          makeLinks: (uid) => {
            if (!secret || !base) {
              logger.warn('Το email νέας αίτησης στάλθηκε χωρίς κουμπιά: λείπει το SIGNUP_ACTION_SECRET.');
              return null;
            }
            const link = (action: 'approve' | 'reject') => `${base}?t=${createDecisionToken(secret, uid, action, Date.now())}`;
            return { approve: link('approve'), reject: link('reject') };
          },
          warn: (m) => logger.warn(m), info: (m) => logger.info(m) },
        event.params.uid,
        data,
        Number.isNaN(created) ? null : created
      );
    } catch (err) {
      logger.error('notifyOnSignupRequest failed', err instanceof Error ? err.name : 'unknown');
    }
  }
);
