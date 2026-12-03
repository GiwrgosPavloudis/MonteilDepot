/**
 * Υπογεγραμμένοι σύνδεσμοι έγκρισης/απόρριψης αίτησης εγγραφής (για τα κουμπιά του email στον ιδιοκτήτη).
 * Token = `v1.<payload base64url>.<HMAC-SHA256 base64url>`, payload `{ u: uid, a: ενέργεια, e: λήξη σε δευτερόλεπτα }`.
 * Το token μόνο αποδεικνύει ότι το έφτιαξε ο server· η μία χρήση προκύπτει από την κατάσταση της αίτησης (μόνο
 * `pending` εγκρίνεται/απορρίπτεται). Χωρίς Firebase, ώστε να ελέγχεται απευθείας (tests/signup-decision.test.ts).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export type DecisionAction = 'approve' | 'reject';
export const TOKEN_TTL_DAYS = 7;
const PREFIX = 'v1';
const DOMAIN = 'signup-decision.v1.';

const sign = (secret: string, payload: string) => createHmac('sha256', secret).update(DOMAIN + payload).digest('base64url');

export const createDecisionToken = (secret: string, uid: string, action: DecisionAction, nowMs: number, ttlDays = TOKEN_TTL_DAYS): string => {
  if (!secret) throw new Error('Λείπει το secret των συνδέσμων.');
  const payload = Buffer.from(JSON.stringify({ u: uid, a: action, e: Math.floor(nowMs / 1000) + ttlDays * 86_400 }), 'utf8').toString('base64url');
  return `${PREFIX}.${payload}.${sign(secret, payload)}`;
};

export type TokenCheck =
  | { ok: true; uid: string; action: DecisionAction }
  | { ok: false; reason: 'malformed' | 'signature' | 'expired' };

export const verifyDecisionToken = (secret: string, token: unknown, nowMs: number): TokenCheck => {
  if (!secret || typeof token !== 'string' || token.length > 2000) return { ok: false, reason: 'malformed' };
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX) return { ok: false, reason: 'malformed' };
  const expected = Buffer.from(sign(secret, parts[1]));
  const given = Buffer.from(parts[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: 'signature' };
  let data: { u?: unknown; a?: unknown; e?: unknown };
  try {
    data = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (typeof data.u !== 'string' || !data.u || (data.a !== 'approve' && data.a !== 'reject') || typeof data.e !== 'number') return { ok: false, reason: 'malformed' };
  if (nowMs / 1000 > data.e) return { ok: false, reason: 'expired' };
  return { ok: true, uid: data.u, action: data.a };
};
