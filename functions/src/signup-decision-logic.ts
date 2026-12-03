/**
 * Η σελίδα και η ενέργεια των κουμπιών «Έγκριση» / «Απόρριψη» του email (χωρίς Firebase, ώστε να ελέγχεται απευθείας).
 *
 *   GET  ?t=<token>  → ΜΟΝΟ σελίδα επιβεβαίωσης (ποτέ ενέργεια: τα email scanners ανοίγουν συνδέσμους).
 *   POST t=<token>   → η ενέργεια, με την ίδια λογική με το script (approveSignup / rejectSignup).
 * Μία χρήση: αν η αίτηση δεν είναι πια `pending`, η σελίδα λέει ότι έχει ήδη εγκριθεί/απορριφθεί.
 */
import { ApproveError, MAX_REJECT_REASON } from './approve-signup.ts';
import type { ApproveResult, RejectResult, SignupRequest } from './approve-signup.ts';
import { verifyDecisionToken } from './signup-token.ts';
import type { DecisionAction } from './signup-token.ts';

export interface DecisionDeps {
  secret: string;
  now: () => number;
  getRequest: (uid: string) => Promise<SignupRequest | null>;
  approve: (uid: string) => Promise<ApproveResult>;
  reject: (uid: string, reason: string) => Promise<RejectResult>;
  /** Μόνο ο τύπος σφάλματος, ποτέ δεδομένα. */
  logError: (message: string) => void;
}

export interface DecisionInput {
  method: string;
  query: Record<string, unknown>;
  body: Record<string, unknown> | undefined;
}

export interface DecisionResponse {
  status: number;
  html: string;
  /** `Allow` στο 405. */
  allow?: string;
}

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const oneLine = (value: string) => value.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();

/** Κεφαλίδες κάθε απάντησης: σελίδα χωρίς cache, χωρίς ευρετηρίαση, χωρίς scripts, χωρίς referrer (το token είναι στο URL). */
export const DECISION_HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

const page = (status: number, title: string, body: string): DecisionResponse => ({
  status,
  html: `<!doctype html><html lang="el"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} — Monteil Depot</title><style>
body{margin:0;background:#000;color:#fff;font:16px/1.5 system-ui,sans-serif}main{max-width:480px;margin:0 auto;padding:32px 20px}
h1{font-size:22px;margin:0 0 16px}p{color:#a3a3a3;margin:8px 0}dl{margin:16px 0;padding:12px 16px;background:#08080a;border:1px solid #333;border-radius:12px}
dt{font-size:12px;color:#8f8f8f;margin-top:8px}dd{margin:0;color:#fff;word-break:break-word}label{display:block;margin:16px 0 4px;color:#a3a3a3;font-size:14px}
textarea{width:100%;box-sizing:border-box;min-height:80px;background:#0b0b0d;color:#fff;border:1px solid #444;border-radius:12px;padding:10px;font:inherit}
button{margin-top:20px;width:100%;min-height:48px;border:0;border-radius:999px;background:#e51f38;color:#fff;font:600 16px system-ui,sans-serif;cursor:pointer}
button.reject{background:#1b1b1f;border:1px solid #555}.ok{color:#fff}.err{color:#f13d53}</style></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`,
});

const details = (r: SignupRequest) =>
  `<dl><dt>Εταιρεία</dt><dd>${escapeHtml(oneLine(r.orgName) || '—')}</dd><dt>Όνομα</dt><dd>${escapeHtml(oneLine(r.name) || '—')}</dd><dt>Email</dt><dd>${escapeHtml(oneLine(r.email) || '—')}</dd></dl>`;

const statusWord = (status: string) => (status === 'approved' ? 'εγκριθεί' : status === 'rejected' ? 'απορριφθεί' : status);

const first = (value: unknown): string => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : '');

export const handleDecision = async (deps: DecisionDeps, input: DecisionInput): Promise<DecisionResponse> => {
  const method = input.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
    return { ...page(405, 'Μη επιτρεπτή μέθοδος', '<p>Επιτρέπεται μόνο άνοιγμα της σελίδας ή υποβολή της φόρμας.</p>'), allow: 'GET, HEAD, POST' };
  }
  if (!deps.secret) return page(503, 'Δεν έχει ρυθμιστεί', '<p class="err">Λείπει το secret των συνδέσμων στον server. Χρησιμοποίησε το script.</p>');

  const token = method === 'POST' ? first(input.body?.t) : first(input.query.t);
  const check = verifyDecisionToken(deps.secret, token, deps.now());
  if (!check.ok) {
    return check.reason === 'expired'
      ? page(410, 'Ο σύνδεσμος έληξε', '<p>Ο σύνδεσμος ίσχυε για 7 ημέρες. Χρησιμοποίησε το script <code>signup-requests</code> ή το <code>approve-live.ps1</code>.</p>')
      : page(400, 'Μη έγκυρος σύνδεσμος', '<p class="err">Ο σύνδεσμος δεν είναι έγκυρος.</p>');
  }
  const { uid, action } = check;

  let request: SignupRequest | null;
  try {
    request = await deps.getRequest(uid);
  } catch {
    deps.logError('signupDecision: η ανάγνωση της αίτησης απέτυχε');
    return page(500, 'Σφάλμα', '<p class="err">Η αίτηση δεν διαβάστηκε. Δοκίμασε ξανά σε λίγο.</p>');
  }
  if (!request) return page(404, 'Δεν βρέθηκε', '<p>Η αίτηση δεν υπάρχει πια (ίσως καθαρίστηκε).</p>');
  if (request.status !== 'pending') {
    return page(200, `Έχει ήδη ${statusWord(request.status)}`, `${details(request)}<p>Η αίτηση έχει ήδη ${escapeHtml(statusWord(request.status))}. Δεν έγινε καμία αλλαγή.</p>`);
  }

  if (method !== 'POST') return confirmPage(token, action, request);

  try {
    if (action === 'approve') {
      const result = await deps.approve(uid);
      if (result.outcome === 'approved') {
        const mail = result.email.status === 'sent' ? 'Στάλθηκε email στον χρήστη.' : 'Το email προς τον χρήστη ΔΕΝ στάλθηκε: ενημέρωσέ τον με άλλο τρόπο.';
        return page(200, 'Εγκρίθηκε', `${details(request)}<p class="ok">Ο οργανισμός «${escapeHtml(result.orgName)}» δημιουργήθηκε και ο αιτών είναι πλέον Διαχειριστής του.</p><p>${mail}</p>`);
      }
      return page(200, 'Έχει ήδη εγκριθεί', `${details(request)}<p>Η αίτηση έχει ήδη εγκριθεί. Δεν έγινε καμία αλλαγή.</p>`);
    }
    const reason = oneLine(first(input.body?.reason)).slice(0, MAX_REJECT_REASON);
    const result = await deps.reject(uid, reason);
    if (result.outcome === 'rejected') {
      const mail = result.email.status === 'sent' ? 'Στάλθηκε email στον χρήστη.' : 'Το email προς τον χρήστη ΔΕΝ στάλθηκε.';
      return page(200, 'Απορρίφθηκε', `${details(request)}<p class="ok">Η αίτηση απορρίφθηκε.</p><p>${mail}</p>`);
    }
    return page(200, 'Έχει ήδη απορριφθεί', `${details(request)}<p>Η αίτηση έχει ήδη απορριφθεί. Δεν έγινε καμία αλλαγή.</p>`);
  } catch (err) {
    if (err instanceof ApproveError) {
      return page(409, 'Δεν ολοκληρώθηκε', `${details(request)}<p class="err">${escapeHtml(err.message)}</p>${err.details.map((d) => `<p>${escapeHtml(d)}</p>`).join('')}`);
    }
    deps.logError(`signupDecision: ${action} απέτυχε (${err instanceof Error ? err.name : 'άγνωστο'})`);
    return page(500, 'Σφάλμα', '<p class="err">Η ενέργεια απέτυχε. Έλεγξε την αίτηση με το script πριν ξαναδοκιμάσεις.</p>');
  }
};

const confirmPage = (token: string, action: DecisionAction, request: SignupRequest): DecisionResponse => {
  const org = oneLine(request.orgName) || 'χωρίς όνομα';
  const hidden = `<input type="hidden" name="t" value="${escapeHtml(token)}">`;
  if (action === 'approve') {
    return page(
      200,
      `Εγκρίνεις τον ${org};`,
      `${details(request)}<p>Θα δημιουργηθεί ο οργανισμός και ο αιτών θα γίνει Διαχειριστής του. Θα λάβει email.</p><form method="post">${hidden}<button type="submit">Έγκριση</button></form>`
    );
  }
  return page(
    200,
    `Απορρίπτεις τον ${org};`,
    `${details(request)}<p>Η αίτηση θα απορριφθεί και ο χρήστης θα δει ότι δεν εγκρίθηκε.</p><form method="post">${hidden}<label for="reason">Λόγος (προαιρετικός)</label><textarea id="reason" name="reason" maxlength="${MAX_REJECT_REASON}"></textarea><button class="reject" type="submit">Απόρριψη</button></form>`
  );
};
