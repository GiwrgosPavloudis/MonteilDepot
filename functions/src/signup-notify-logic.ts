/**
 * Ειδοποίηση του ιδιοκτήτη για νέα αίτηση εγγραφής (χωρίς Firebase, ώστε να ελέγχεται απευθείας). Δεν πετά ποτέ σφάλμα:
 * η αίτηση του χρήστη δεν πρέπει να επηρεάζεται. Ο κωδικός δεν υπάρχει στην αίτηση και δεν γράφεται πουθενά.
 */
import { formatAthens } from './approve-signup.ts';
import type { EmailOutcome, SendEmail } from './email.ts';
import { normalizeEmail } from './org-logic.ts';

// Μία γραμμή, χωρίς χαρακτήρες ελέγχου: τα πεδία τα γράφει ο αιτών.
const oneLine = (value: unknown) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '');

export interface SignupNotice {
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface DecisionLinks {
  approve: string;
  reject: string;
}

const button = (href: string, label: string, primary: boolean) =>
  `<a href="${escapeHtml(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 28px;border-radius:999px;font:600 15px Arial,sans-serif;text-decoration:none;${primary ? 'background:#e51f38;color:#ffffff;' : 'background:#ffffff;color:#111111;border:1px solid #888888;'}">${label}</a>`;

export const buildSignupNotice = (uid: string, data: Record<string, unknown> | undefined, createdAtMs: number | null, links?: DecisionLinks | null): SignupNotice => {
  const orgName = oneLine(data?.orgName) || '—';
  const name = oneLine(data?.name) || '—';
  const email = oneLine(data?.email) || '—';
  const approve = `npm run signup-requests --prefix functions -- approve ${uid}`;
  const reject = `npm run signup-requests --prefix functions -- reject ${uid} --reason "…"`;
  const when = `${formatAthens(createdAtMs)} (Ελλάδα)`;
  const fields: Array<[string, string]> = [
    ['Εταιρεία', orgName],
    ['Όνομα', name],
    ['Email', email],
    ['Ώρα', when],
    ['uid', uid],
  ];
  const intro = `<p>Νέα αίτηση εγγραφής στο Monteil Depot.</p><p>` + fields.map(([k, v]) => `${k}: ${escapeHtml(v)}`).join('<br>') + `</p>`;
  const html = links
    ? `${intro}<p>${button(links.approve, 'Έγκριση', true)}${button(links.reject, 'Απόρριψη', false)}</p>` +
      `<p style="color:#666666;font-size:13px">Τα κουμπιά ανοίγουν σελίδα επιβεβαίωσης· η ενέργεια γίνεται μόνο με το κουμπί εκεί. Ισχύουν 7 ημέρες.</p>` +
      `<p style="color:#666666;font-size:13px">Εναλλακτικά, με script:<br><code>${escapeHtml(approve)}</code><br><code>${escapeHtml(reject)}</code></p>`
    : `${intro}<p>Έγκριση:<br><code>${escapeHtml(approve)}</code></p><p>Απόρριψη:<br><code>${escapeHtml(reject)}</code></p>`;
  const tail = links
    ? ['', 'Έγκριση (ανοίγει σελίδα επιβεβαίωσης, ισχύει 7 ημέρες):', links.approve, '', 'Απόρριψη (ανοίγει σελίδα επιβεβαίωσης):', links.reject, '', 'Εναλλακτικά, με script:', approve, reject]
    : ['', 'Έγκριση:', approve, '', 'Απόρριψη:', reject];
  return {
    html,
    subject: `Νέα αίτηση εγγραφής: ${orgName}`,
    text: [
      'Νέα αίτηση εγγραφής στο Monteil Depot.',
      '',
      `Εταιρεία: ${orgName}`,
      `Όνομα: ${name}`,
      `Email: ${email}`,
      `Ώρα: ${when}`,
      `uid: ${uid}`,
      ...tail,
    ].join('\n'),
  };
};

export interface NotifyDeps {
  sendEmail: SendEmail;
  /** Παραλήπτης (OWNER_NOTIFY_EMAIL), κενός αν δεν έχει οριστεί. */
  owner: string;
  /** Σύνδεσμοι έγκρισης/απόρριψης για το uid, ή null αν δεν υπάρχει secret/διεύθυνση (τότε μόνο οι εντολές του script). */
  makeLinks?: (uid: string) => DecisionLinks | null;
  warn: (message: string) => void;
  info: (message: string) => void;
}

export const notifyNewSignup = async (
  deps: NotifyDeps,
  uid: string,
  data: Record<string, unknown> | undefined,
  createdAtMs: number | null
): Promise<EmailOutcome> => {
  const owner = normalizeEmail(deps.owner);
  if (!owner) {
    deps.warn('Νέα αίτηση εγγραφής χωρίς ειδοποίηση: λείπει ή δεν είναι έγκυρο το OWNER_NOTIFY_EMAIL.');
    return { status: 'skipped-no-address' };
  }
  const { subject, text, html } = buildSignupNotice(uid, data, createdAtMs, deps.makeLinks?.(uid) ?? null);
  let outcome: EmailOutcome;
  try {
    outcome = await deps.sendEmail(owner, subject, text, html);
  } catch (err) {
    outcome = { status: 'error', detail: err instanceof Error ? err.name : 'άγνωστο' };
  }
  switch (outcome.status) {
    case 'sent':
      deps.info(`Στάλθηκε ειδοποίηση νέας αίτησης (uid ${uid}).`);
      break;
    case 'skipped-emulator':
      deps.info(`[emulator] Νέα αίτηση εγγραφής, δεν στέλνεται email. Θέμα: ${subject}`);
      break;
    case 'skipped-no-key':
      deps.warn('Νέα αίτηση εγγραφής χωρίς ειδοποίηση: λείπει το RESEND_API_KEY.');
      break;
    default:
      deps.warn(`Η ειδοποίηση νέας αίτησης δεν στάλθηκε (${outcome.status}${outcome.detail ? `: ${outcome.detail}` : ''}).`);
  }
  return outcome;
};
