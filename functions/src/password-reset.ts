/**
 * Επαναφορά κωδικού (callable, ΧΩΡΙΣ σύνδεση): `requestPasswordReset({ email })`. Φτιάχνει το link με το Admin SDK, κρατά
 * μόνο το oobCode και στέλνει email με δικό μας URL (`APP_URL/auth/action`), γιατί το Firebase Console δεν αποθηκεύει
 * custom action URL. Απαντά πάντα `{ ok: true }` για έγκυρο email: δεν αποκαλύπτεται ποιος έχει λογαριασμό.
 * Όρια ανά IP και ανά email στο `signupAttempts` (μόνο server, hash). Βλ. password-reset-logic.ts.
 */
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { HttpsError } from 'firebase-functions/v2/https';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { defineString } from 'firebase-functions/params';

import { createEmailSender } from './email.js';
import { isValidOrgId } from './org-logic.js';
import { RESEND_API_KEY, readParam } from './params.js';
import { InvalidResetEmailError, processPasswordReset, recordAttempt, resetEmailKey, resetIpKey, RESET_LIMITS } from './password-reset-logic.js';
import { clientIp } from './signup-logic.js';
import type { AttemptState } from './signup-logic.js';
import { db, globalDoc, onAppCheckedCall, orgStore } from './shared.js';

/** Η βάση των συνδέσμων του email (π.χ. https://monteildepot.com). Όχι στον κώδικα. */
const APP_URL = defineString('APP_URL', { default: '' });

const IN_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';

const withinLimit = (id: string, limit: { maxAttempts: number; windowMs: number }) =>
  db.runTransaction(async (tx) => {
    const ref = globalDoc('signupAttempts', id);
    const snap = await tx.get(ref);
    const result = recordAttempt(snap.exists ? (snap.data() as AttemptState) : undefined, Date.now(), limit);
    if (result.allowed) tx.set(ref, result.state);
    return result.allowed;
  });

const ipOf = (request: CallableRequest) =>
  clientIp(request.rawRequest?.headers?.['x-forwarded-for'], request.rawRequest?.socket?.remoteAddress ?? request.rawRequest?.ip);

export const requestPasswordReset = onAppCheckedCall('requestPasswordReset', { secrets: [RESEND_API_KEY] }, async (request) => {
  const auth = getAuth();
  const sendEmail = createEmailSender({
    env: { RESEND_API_KEY: readParam(RESEND_API_KEY), EMAIL_FROM: process.env.EMAIL_FROM },
    fetchFn: (url, init) => fetch(url, init),
    emulator: IN_EMULATOR,
  });
  const appUrl = readParam(APP_URL) || process.env.APP_URL || '';
  try {
    const result = await processPasswordReset(
      {
        // Και τα δύο όρια μετρούν (όχι short-circuit), ώστε ένας επιτιθέμενος να μην αποφεύγει το όριο της IP.
        checkRateLimit: async (email) => {
          const [ipOk, emailOk] = await Promise.all([withinLimit(resetIpKey(ipOf(request)), RESET_LIMITS.ip), withinLimit(resetEmailKey(email), RESET_LIMITS.email)]);
          return ipOk && emailOk;
        },
        generateLink: (email) => auth.generatePasswordResetLink(email),
        appUrl,
        // Στον emulator το email δεν στέλνεται: τυπώνεται το κείμενο (με το link) για δοκιμή. Ποτέ στην παραγωγή.
        sendEmail: (to, subject, text, html) => {
          if (IN_EMULATOR) logger.info(`password reset email (emulator) to=${to}
${text}`);
          return sendEmail(to, subject, text, html);
        },
        record: async (email, outcome) => {
          // Στο log του οργανισμού του χρήστη (αν έχει)· χωρίς oobCode και χωρίς το email.
          const user = await auth.getUserByEmail(email);
          const orgId = (user.customClaims as { orgId?: unknown } | undefined)?.orgId;
          if (typeof orgId !== 'string' || !isValidOrgId(orgId)) return;
          await orgStore(orgId).collection('notificationLog').add({
            kind: 'password-reset',
            channel: 'email',
            status: outcome.status,
            detail: outcome.status === 'error' ? (outcome.detail ?? null) : null,
            uid: user.uid,
            recipient: user.displayName ?? '',
            title: 'Επαναφορά κωδικού',
            body: '',
            at: FieldValue.serverTimestamp(),
          });
        },
        warn: (m) => logger.warn(m),
      },
      request.data
    );
    if (IN_EMULATOR) logger.info(`password reset (emulator): sent=${result.sent}`);
    return { ok: true };
  } catch (err) {
    if (err instanceof InvalidResetEmailError) throw new HttpsError('invalid-argument', err.message);
    logger.error('requestPasswordReset failed', (err as { code?: string } | null)?.code ?? 'unknown');
    return { ok: true };
  }
});
