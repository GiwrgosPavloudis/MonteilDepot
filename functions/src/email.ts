/**
 * Ο ΜΟΝΑΔΙΚΟΣ αποστολέας email (Resend HTTP API, χωρίς SDK), για τις ειδοποιήσεις, την ειδοποίηση νέας αίτησης
 * εγγραφής και το script `signup-requests`. Χωρίς Firebase: οι εξαρτήσεις (περιβάλλον, fetch) μπαίνουν από έξω, ώστε να
 * ελέγχεται απευθείας (tests/approve-signup.test.ts, tests/signup-notify.test.ts). Ποτέ το κλειδί σε log ή σφάλμα.
 */
import { normalizeEmail } from './org-logic.ts';

export interface EmailOutcome {
  status: 'sent' | 'skipped-no-key' | 'skipped-emulator' | 'skipped-no-address' | 'error';
  detail?: string;
}
export type SendEmail = (to: string, subject: string, text: string, html?: string) => Promise<EmailOutcome>;

export interface EmailSenderOptions {
  env: Record<string, string | undefined>;
  fetchFn: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json?: () => Promise<unknown> }>;
  /** Στον emulator δεν στέλνεται ποτέ τίποτα, ακόμη κι αν υπάρχει κλειδί. */
  emulator: boolean;
}

/**
 * Αποστολέας από `EMAIL_FROM`· αλλιώς το onboarding@resend.dev, που στέλνει ΜΟΝΟ στο email του λογαριασμού Resend
 * (μόνο για δοκιμή). Χωρίς `RESEND_API_KEY` δεν στέλνει και το λέει.
 */
export const DEFAULT_EMAIL_FROM = 'Monteil Depot <onboarding@resend.dev>';

/** Το πεδίο `name` του JSON σφάλματος του Resend (π.χ. «validation_error»). Τίποτα άλλο από την απάντηση. */
const errorName = async (res: { json?: () => Promise<unknown> }): Promise<string> => {
  try {
    const name = ((await res.json?.()) as { name?: unknown } | null)?.name;
    return typeof name === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(name) ? name : '';
  } catch {
    return '';
  }
};

/** Μόνο το domain του αποστολέα (για διάγνωση σε αποτυχία), ποτέ ολόκληρη διεύθυνση ή παραλήπτες. */
export const senderDomain = (from: string): string => {
  const match = /@([A-Za-z0-9.-]{1,100})>?\s*$/.exec(from.trim());
  return match ? match[1].toLowerCase() : 'άγνωστο';
};

export const createEmailSender =
  ({ env, fetchFn, emulator }: EmailSenderOptions): SendEmail =>
  async (to, subject, text, html) => {
    if (emulator) return { status: 'skipped-emulator' };
    if (!normalizeEmail(to)) return { status: 'skipped-no-address' };
    const apiKey = env.RESEND_API_KEY?.trim();
    if (!apiKey) return { status: 'skipped-no-key' };
    const from = env.EMAIL_FROM?.trim() || DEFAULT_EMAIL_FROM;
    try {
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text, ...(html ? { html } : {}) }),
      });
      if (res.ok) return { status: 'sent', detail: to };
      const name = await errorName(res);
      return { status: 'error', detail: `HTTP ${res.status}${name ? ` ${name}` : ''}, from domain: ${senderDomain(from)}` };
    } catch (err) {
      // Μόνο το είδος του σφάλματος: ποτέ το κλειδί ή το αίτημα.
      return { status: 'error', detail: `${err instanceof Error ? err.name : 'άγνωστο'}, from domain: ${senderDomain(from)}` };
    }
  };

/** Μήνυμα προς τον χρήστη για ένα αποτέλεσμα email: null αν στάλθηκε, αλλιώς προειδοποίηση. */
export const emailWarning = (outcome: EmailOutcome): string | null => {
  switch (outcome.status) {
    case 'sent':
      return null;
    case 'skipped-emulator':
      return 'Δεν στάλθηκε email (emulator).';
    case 'skipped-no-key':
      return 'ΠΡΟΣΟΧΗ: δεν στάλθηκε email, λείπει το RESEND_API_KEY. Ενημέρωσε τον χρήστη με άλλο τρόπο.';
    case 'skipped-no-address':
      return 'ΠΡΟΣΟΧΗ: δεν στάλθηκε email, η αίτηση δεν έχει έγκυρο email.';
    default:
      return `ΠΡΟΣΟΧΗ: το email δεν στάλθηκε (${outcome.detail ?? 'άγνωστο σφάλμα'}). Η ενέργεια ολοκληρώθηκε κανονικά.`;
  }
};
