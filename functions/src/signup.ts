/**
 * Αίτηση εγγραφής (callable, ΧΩΡΙΣ σύνδεση): φτιάχνει λογαριασμό Auth χωρίς claims και έγγραφο
 * `signupRequests/{uid}` σε κατάσταση `pending`. Ο οργανισμός δεν δημιουργείται εδώ: τον εγκρίνει κάποιος αργότερα.
 * Ανά IP: έως 5 αιτήσεις την ώρα (`signupAttempts`, η IP μόνο ως hash). Ο κωδικός δεν καταγράφεται ποτέ.
 */
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import type { CallableRequest } from 'firebase-functions/v2/https';

import { db, globalDoc, onAppCheckedCall } from './shared.js';
import { attemptKey, clientIp, processSignup, recordSignupAttempt, SignupError } from './signup-logic.js';
import type { AttemptState } from './signup-logic.js';

// Η τελευταία τιμή του X-Forwarded-For είναι της υποδομής της Google· οι προηγούμενες είναι του client (βλ. clientIp).
const attemptDocId = (request: CallableRequest) =>
  attemptKey(clientIp(request.rawRequest?.headers?.['x-forwarded-for'], request.rawRequest?.socket?.remoteAddress ?? request.rawRequest?.ip));

export const requestSignup = onAppCheckedCall('requestSignup', {}, async (request) => {
  const auth = getAuth();
  try {
    return await processSignup(
      {
        checkRateLimit: async () => {
          const ref = globalDoc('signupAttempts', attemptDocId(request));
          const allowed = await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const prev = snap.exists ? (snap.data() as AttemptState) : undefined;
            const result = recordSignupAttempt(prev, Date.now());
            if (result.allowed) tx.set(ref, result.state);
            return result.allowed;
          });
          if (!allowed) throw new SignupError('resource-exhausted', 'Πολλές αιτήσεις. Δοκιμάστε ξανά αργότερα.');
        },
        createUser: async (input) => (await auth.createUser(input)).uid,
        deleteUser: (uid) => auth.deleteUser(uid),
        writeRequest: async (uid, data) => {
          await globalDoc('signupRequests', uid).create({ ...data, status: 'pending', createdAt: FieldValue.serverTimestamp() });
        },
      },
      request.data
    );
  } catch (err) {
    if (err instanceof SignupError) throw new HttpsError(err.code, err.message);
    // Μόνο ο κωδικός σφάλματος, ποτέ τα δεδομένα του αιτήματος.
    console.error('requestSignup failed', (err as { code?: string } | null)?.code ?? 'unknown');
    throw new HttpsError('internal', 'Η αίτηση δεν ολοκληρώθηκε. Δοκιμάστε ξανά.');
  }
});
