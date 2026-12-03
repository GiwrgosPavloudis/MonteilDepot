/**
 * HTTPS function για τα κουμπιά «Έγκριση» / «Απόρριψη» του email νέας αίτησης. Το GET δείχνει μόνο σελίδα
 * επιβεβαίωσης· η ενέργεια γίνεται με POST από το κουμπί της σελίδας (λογική: signup-decision-logic.ts, υπογραφή
 * συνδέσμων: signup-token.ts, έγκριση/απόρριψη: η ίδια με το script, μέσω signup-actions.ts).
 */
import { getAuth } from 'firebase-admin/auth';
import { logger } from 'firebase-functions/v2';
import { onRequest } from 'firebase-functions/v2/https';

import { approveSignup, rejectSignup } from './approve-signup.js';
import { createEmailSender } from './email.js';
import { readEmailFrom, readParam, RESEND_API_KEY, SIGNUP_ACTION_SECRET } from './params.js';
// Πρώτο: ορίζει το region και τα όρια για όλες τις functions.
import { db } from './shared.js';
import { createSignupActions } from './signup-actions.js';
import { DECISION_HEADERS, handleDecision } from './signup-decision-logic.js';

export const signupDecision = onRequest({ secrets: [RESEND_API_KEY, SIGNUP_ACTION_SECRET], cors: false }, async (req, res) => {
  const actions = createSignupActions({ db, auth: getAuth(), decidedBy: 'email-link' });
  const sendEmail = createEmailSender({
    env: { RESEND_API_KEY: readParam(RESEND_API_KEY), EMAIL_FROM: readEmailFrom() },
    fetchFn: (url, init) => fetch(url, init),
    emulator: process.env.FUNCTIONS_EMULATOR === 'true',
  });
  const result = await handleDecision(
    {
      secret: readParam(SIGNUP_ACTION_SECRET),
      now: Date.now,
      getRequest: actions.getRequest,
      approve: (uid) => approveSignup(actions.approveDeps(sendEmail), { uid }),
      reject: (uid, reason) => rejectSignup(actions.rejectDeps(sendEmail), { uid, reason }),
      logError: (message) => logger.error(message),
    },
    { method: req.method, query: req.query, body: req.body }
  );
  for (const [key, value] of Object.entries(DECISION_HEADERS)) res.setHeader(key, value);
  if (result.allow) res.setHeader('Allow', result.allow);
  res.status(result.status).send(req.method === 'HEAD' ? '' : result.html);
});
