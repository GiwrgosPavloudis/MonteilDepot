/**
 * Λογική της επαναφοράς κωδικού (χωρίς Firebase), ώστε να ελέγχεται απευθείας. Το Firebase Console δεν αποθηκεύει
 * custom action URL, οπότε το email το στέλνουμε εμείς: από το link του Admin SDK κρατάμε ΜΟΝΟ το `oobCode` και
 * φτιάχνουμε δικό μας URL προς τη σελίδα `/auth/action`. Το `oobCode` δεν γράφεται ποτέ σε log ή έγγραφο.
 */
import { createHash } from 'node:crypto';

import { escapeHtml, htmlPage } from './notify-logic.ts';
import { normalizeEmail } from './org-logic.ts';
import type { AttemptState } from './signup-logic.ts';
import type { EmailOutcome, SendEmail } from './email.ts';

/** Όρια ανά ώρα: ανά IP (γενικό) και ανά email (να μη γεμίζει το inbox κάποιου). */
export const RESET_LIMITS = {
  ip: { maxAttempts: 10, windowMs: 60 * 60_000 },
  email: { maxAttempts: 3, windowMs: 60 * 60_000 },
};

export interface RateLimit {
  maxAttempts: number;
  windowMs: number;
}

/** Ίδιο μοτίβο με το `recordSignupAttempt`, με όριο ως παράμετρο. */
export const recordAttempt = (prev: AttemptState | undefined, now: number, limit: RateLimit): { allowed: boolean; state: AttemptState } => {
  if (prev === undefined || now - prev.windowStart >= limit.windowMs || now < prev.windowStart) {
    return { allowed: true, state: { count: 1, windowStart: now } };
  }
  if (prev.count >= limit.maxAttempts) return { allowed: false, state: prev };
  return { allowed: true, state: { count: prev.count + 1, windowStart: prev.windowStart } };
};

const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 32);

/** Τα ids των εγγράφων ορίου (στο `signupAttempts`): η IP και το email μόνο ως hash. */
export const resetIpKey = (ip: string) => `reset_ip_${hash(ip)}`;
export const resetEmailKey = (email: string) => `reset_email_${hash(email)}`;

/**
 * Από το link του Admin SDK κρατά ΜΟΝΟ το oobCode και το βάζει στο δικό μας URL. Null αν λείπει η βάση ή το oobCode.
 * Η βάση (`APP_URL`) κρατά μόνο το origin: ό,τι path/query/hash έχει αγνοείται.
 */
export const buildResetUrl = (firebaseLink: string, appUrl: string): string | null => {
  let oobCode: string | null;
  let origin: string;
  try {
    oobCode = new URL(firebaseLink).searchParams.get('oobCode');
    const base = new URL(appUrl.trim());
    if (base.protocol !== 'https:' && base.protocol !== 'http:') return null;
    origin = base.origin;
  } catch {
    return null;
  }
  if (!oobCode) return null;
  const target = new URL('/auth/action', origin);
  target.searchParams.set('mode', 'resetPassword');
  target.searchParams.set('oobCode', oobCode);
  return target.toString();
};

export interface ResetEmail {
  subject: string;
  text: string;
  html: string;
}

export const buildResetEmail = (url: string): ResetEmail => ({
  subject: 'Επαναφορά κωδικού – Monteil Depot',
  text:
    `Ζητήθηκε επαναφορά του κωδικού σου στο Monteil Depot.\n\nΟρισμός νέου κωδικού: ${url}\n\n` +
    `Ο σύνδεσμος λήγει σε 1 ώρα. Αν δεν το ζήτησες εσύ, μπορείς να αγνοήσεις αυτό το email.`,
  html: htmlPage(
    'Επαναφορά κωδικού',
    `<p style="margin:0 0 20px;font-size:14px;color:#444">Ζητήθηκε επαναφορά του κωδικού σου στο Monteil Depot.</p>` +
      `<p style="margin:0 0 20px"><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;background:#111;color:#fff;border-radius:6px;text-decoration:none;font-size:14px;font-weight:600">Ορισμός νέου κωδικού</a></p>` +
      `<p style="margin:0;font-size:13px;color:#666">Ο σύνδεσμος λήγει σε 1 ώρα. Αν δεν το ζήτησες εσύ, μπορείς να αγνοήσεις αυτό το email.</p>`
  ),
});

export interface PasswordResetDeps {
  /** Σφάλμα (ή false) όταν ξεπεράστηκε το όριο ανά IP ή ανά email. Δεν αποκαλύπτεται στον client. */
  checkRateLimit: (email: string) => Promise<boolean>;
  /** Το link του Admin SDK· ρίχνει σφάλμα με `code` `auth/user-not-found` αν δεν υπάρχει ο χρήστης. */
  generateLink: (email: string) => Promise<string>;
  /** Η βάση του URL (APP_URL). */
  appUrl: string;
  sendEmail: SendEmail;
  /** Καταγραφή στο notificationLog του οργανισμού του χρήστη (αν έχει)· χωρίς oobCode. */
  record: (email: string, outcome: EmailOutcome) => Promise<void>;
  warn: (message: string) => void;
}

/**
 * Πάντα `{ ok: true }` για έγκυρο email, ό,τι κι αν συμβεί (άγνωστος χρήστης, όριο, σφάλμα): δεν αποκαλύπτεται ποιος
 * έχει λογαριασμό. Μόνο το άκυρο email απορρίπτεται, γιατί αυτό δεν λέει τίποτα για τους λογαριασμούς.
 * Το αποτέλεσμα `sent` είναι για tests και logs του server, δεν φτάνει στον client.
 */
export const processPasswordReset = async (deps: PasswordResetDeps, data: unknown): Promise<{ ok: true; sent: boolean }> => {
  const email = normalizeEmail((data as { email?: unknown } | null | undefined)?.email);
  if (!email) throw new InvalidResetEmailError();
  try {
    if (!(await deps.checkRateLimit(email))) return { ok: true, sent: false };
    const link = await deps.generateLink(email);
    const url = buildResetUrl(link, deps.appUrl);
    if (!url) {
      deps.warn('password reset: λείπει ή είναι άκυρο το APP_URL, ή το link δεν έχει oobCode');
      return { ok: true, sent: false };
    }
    const { subject, text, html } = buildResetEmail(url);
    const outcome = await deps.sendEmail(email, subject, text, html);
    await deps.record(email, outcome).catch(() => undefined);
    return { ok: true, sent: outcome.status === 'sent' };
  } catch (err) {
    // Άγνωστος χρήστης: σιωπηλά. Οτιδήποτε άλλο: μόνο ο κωδικός σφάλματος στο log, ποτέ το email ή το link.
    // (Το Admin SDK δίνει `auth/email-not-found` για άγνωστο email στο generatePasswordResetLink.)
    if (!UNKNOWN_USER_CODES.has((err as { code?: string } | null)?.code ?? '')) {
      deps.warn(describeResetError(err, email));
    }
    return { ok: true, sent: false };
  }
};

const MAX_DETAIL = 600;

/** Αφαιρεί από κείμενο σφάλματος ό,τι θα έβγαζε προσωπικά δεδομένα ή μυστικά: email, URL, oobCode. */
export const scrubDetail = (text: string, email: string): string => {
  let out = text;
  if (email) out = out.split(email).join('<email>');
  out = out
    .replace(/https?:\/\/\S+/gi, '<url>')
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g, '<email>')
    .replace(/oobCode["'=:\s]+[A-Za-z0-9_-]+/gi, 'oobCode=<hidden>');
  return out.length > MAX_DETAIL ? `${out.slice(0, MAX_DETAIL)}…` : out;
};

const safeJson = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
};

/** Η γραμμή warn για αποτυχία του generateLink: code, message, errorInfo — χωρίς email, link ή oobCode. */
export const describeResetError = (err: unknown, email: string): string => {
  const e = (err ?? {}) as { code?: unknown; message?: unknown; errorInfo?: unknown };
  const code = typeof e.code === 'string' ? e.code : err instanceof Error ? err.name : 'unknown';
  const parts = [`password reset failed: ${code}`];
  if (typeof e.message === 'string' && e.message) parts.push(`message=${scrubDetail(e.message, email)}`);
  if (e.errorInfo !== undefined) parts.push(`errorInfo=${scrubDetail(safeJson(e.errorInfo), email)}`);
  return parts.join(' | ');
};

const UNKNOWN_USER_CODES = new Set(['auth/user-not-found', 'auth/email-not-found']);

export class InvalidResetEmailError extends Error {
  constructor() {
    super('Εισάγετε έγκυρο email.');
  }
}
