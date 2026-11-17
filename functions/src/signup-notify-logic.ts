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
}

export const buildSignupNotice = (uid: string, data: Record<string, unknown> | undefined, createdAtMs: number | null): SignupNotice => {
  const orgName = oneLine(data?.orgName) || '—';
  const name = oneLine(data?.name) || '—';
  const email = oneLine(data?.email) || '—';
  return {
    subject: `Νέα αίτηση εγγραφής: ${orgName}`,
    text: [
      'Νέα αίτηση εγγραφής στο Monteil Depot.',
      '',
      `Εταιρεία: ${orgName}`,
      `Όνομα: ${name}`,
      `Email: ${email}`,
      `Ώρα: ${formatAthens(createdAtMs)} (Ελλάδα)`,
      `uid: ${uid}`,
      '',
      'Έγκριση:',
      `npm run signup-requests --prefix functions -- approve ${uid}`,
      '',
      'Απόρριψη:',
      `npm run signup-requests --prefix functions -- reject ${uid} --reason "…"`,
    ].join('\n'),
  };
};

export interface NotifyDeps {
  sendEmail: SendEmail;
  /** Παραλήπτης (OWNER_NOTIFY_EMAIL), κενός αν δεν έχει οριστεί. */
  owner: string;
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
  const { subject, text } = buildSignupNotice(uid, data, createdAtMs);
  let outcome: EmailOutcome;
  try {
    outcome = await deps.sendEmail(owner, subject, text);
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
