/**
 * Blocking function: απορρίπτει ΚΑΘΕ δημιουργία χρήστη από client (accounts:signUp με email, ανώνυμα, OAuth), ώστε
 * κανένας λογαριασμός να μη γεννιέται εκτός της `requestSignup`. Οι λογαριασμοί του Admin SDK (requestSignup,
 * createAccessCode, approve script, create-org) δεν περνούν από blocking functions.
 * Απαιτεί Identity Platform (βλ. README, «Blocking function εγγραφής»).
 */
import { beforeUserCreated as onBeforeUserCreated, HttpsError } from 'firebase-functions/v2/identity';

import { SIGNUP_BLOCKED_CODE, SIGNUP_BLOCKED_MESSAGE } from './block-signup-logic.js';
import './shared.js'; // setGlobalOptions (region, maxInstances) πριν τον ορισμό

export const beforeUserCreated = onBeforeUserCreated(() => {
  throw new HttpsError(SIGNUP_BLOCKED_CODE, SIGNUP_BLOCKED_MESSAGE);
});
