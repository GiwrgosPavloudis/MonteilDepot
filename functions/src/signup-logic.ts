/**
 * Λογική της αίτησης εγγραφής (χωρίς Firebase), ώστε να ελέγχεται απευθείας. Οι εξαρτήσεις (Auth, βάση) μπαίνουν από
 * έξω στο `processSignup`. Τον κωδικό ΔΕΝ τον γράφουμε πουθενά: ούτε σε έγγραφο, ούτε σε log, ούτε σε μήνυμα σφάλματος.
 */
import { createHash } from 'node:crypto';

import { normalizeEmail, passwordLengthProblem } from './org-logic.ts';

export const ORG_NAME_MIN = 2;
export const ORG_NAME_MAX = 80;
export const NAME_MIN = 2;
export const NAME_MAX = 60;

/** Ανά IP: έως 5 αιτήσεις την ώρα. */
export const SIGNUP_LIMIT = { maxAttempts: 5, windowMs: 60 * 60_000 };

export type SignupErrorCode = 'invalid-argument' | 'already-exists' | 'resource-exhausted';

/** Σφάλμα της λογικής· η callable το μετατρέπει σε HttpsError με τον ίδιο κωδικό. */
export class SignupError extends Error {
  readonly code: SignupErrorCode;
  constructor(code: SignupErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface SignupInput {
  orgName: string;
  name: string;
  email: string;
  password: string;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export const validateSignup = (data: unknown): SignupInput => {
  const raw = (data ?? {}) as Record<string, unknown>;
  const orgName = text(raw.orgName);
  if (orgName.length < ORG_NAME_MIN || orgName.length > ORG_NAME_MAX) {
    throw new SignupError('invalid-argument', `Το όνομα της εταιρείας πρέπει να έχει από ${ORG_NAME_MIN} έως ${ORG_NAME_MAX} χαρακτήρες.`);
  }
  const name = text(raw.name);
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    throw new SignupError('invalid-argument', `Το όνομα πρέπει να έχει από ${NAME_MIN} έως ${NAME_MAX} χαρακτήρες.`);
  }
  const email = normalizeEmail(raw.email);
  if (!email) throw new SignupError('invalid-argument', 'Εισάγετε έγκυρο email.');
  const password = raw.password;
  const passwordProblem = passwordLengthProblem(password);
  if (passwordProblem || typeof password !== 'string') {
    throw new SignupError('invalid-argument', passwordProblem ?? 'Εισάγετε κωδικό.');
  }
  return { orgName, name, email, password };
};

export interface AttemptState {
  count: number;
  windowStart: number;
}

/** Μετρά μια αίτηση. `allowed: false` όταν το όριο της ώρας έχει ήδη φτάσει (η απορριφθείσα δεν μετρά). */
export const recordSignupAttempt = (prev: AttemptState | undefined, now: number): { allowed: boolean; state: AttemptState } => {
  if (prev === undefined || now - prev.windowStart >= SIGNUP_LIMIT.windowMs || now < prev.windowStart) {
    return { allowed: true, state: { count: 1, windowStart: now } };
  }
  if (prev.count >= SIGNUP_LIMIT.maxAttempts) return { allowed: false, state: prev };
  return { allowed: true, state: { count: prev.count + 1, windowStart: prev.windowStart } };
};

export interface SignupDeps {
  /** Μετρά την αίτηση για την IP· ρίχνει SignupError('resource-exhausted') αν ξεπέρασε το όριο. */
  checkRateLimit: () => Promise<void>;
  /** Φτιάχνει τον λογαριασμό Auth (χωρίς claims) και επιστρέφει το uid. Σφάλμα με `code` του Auth. */
  createUser: (input: { email: string; password: string; displayName: string }) => Promise<string>;
  deleteUser: (uid: string) => Promise<void>;
  writeRequest: (uid: string, request: { orgName: string; name: string; email: string }) => Promise<void>;
}

export const processSignup = async (deps: SignupDeps, data: unknown): Promise<{ ok: true }> => {
  const input = validateSignup(data);
  await deps.checkRateLimit();

  let uid: string;
  try {
    uid = await deps.createUser({ email: input.email, password: input.password, displayName: input.name });
  } catch (err) {
    if ((err as { code?: string } | null)?.code === 'auth/email-already-exists') {
      throw new SignupError('already-exists', 'Το email χρησιμοποιείται ήδη');
    }
    throw err;
  }
  try {
    await deps.writeRequest(uid, { orgName: input.orgName, name: input.name, email: input.email });
  } catch (err) {
    // Ο λογαριασμός Auth δεν πρέπει να μείνει χωρίς αίτηση.
    await deps.deleteUser(uid).catch(() => undefined);
    throw err;
  }
  return { ok: true };
};

type HeaderValue = string | string[] | undefined;

/**
 * Η IP του client για το όριο. Η υποδομή της Google προσθέτει στο τέλος του `X-Forwarded-For` την IP που είδε· ό,τι
 * προηγείται το στέλνει ο client και μπορεί να είναι ψεύτικο. Γι' αυτό παίρνουμε την ΤΕΛΕΥΤΑΙΑ τιμή, ποτέ την πρώτη.
 * Χωρίς header (π.χ. emulator) πέφτουμε στην IP της σύνδεσης.
 */
export const clientIp = (forwardedFor: HeaderValue, fallbackIp: string | undefined): string => {
  const joined = Array.isArray(forwardedFor) ? forwardedFor.join(',') : (forwardedFor ?? '');
  const last = joined
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .pop();
  return last || fallbackIp || 'unknown';
};

/** Το id του εγγράφου ορίου: η IP μόνο ως hash. */
export const attemptKey = (ip: string): string => `ip_${createHash('sha256').update(ip).digest('hex').slice(0, 32)}`;
