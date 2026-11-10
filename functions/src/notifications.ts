/**
 * Ειδοποιήσεις Διαχειριστών, με Web Push (Firebase Cloud Messaging) και email (Resend).
 *
 * - Άμεσα: όταν γράφεται στο Ιστορικό αναφορά «Τελείωσε» (trigger στο movements). Επειδή
 *   ακούμε το Ιστορικό, ειδοποιούμε μόνο για αναφορές που πέρασαν (οι διπλές απορρίπτονται
 *   από τα rules και δεν γράφονται ποτέ). Τα «Λίγο έμεινε» εμφανίζονται μόνο στη σύνοψη.
 * - Μία φορά την ημέρα: σύνοψη ανοιχτών ελλείψεων, στην ώρα που διάλεξε ο καθένας
 *   (έλεγχος ανά 15 λεπτά, ώρα Ελλάδας). Χωρίς ελλείψεις δεν στέλνεται τίποτα.
 *
 * Ρυθμίσεις ανά Διαχειριστή: notificationSettings/{uid} (τις γράφει ο ίδιος από την εφαρμογή·
 * το `lastSummaryDate` και τον καθαρισμό άκυρων tokens τα γράφει ο server).
 * Κάθε προσπάθεια αποστολής καταγράφεται στο notificationLog (μόνο server).
 *
 * Email: χρειάζεται το secret RESEND_API_KEY (`firebase functions:secrets:set RESEND_API_KEY`)
 * και αποστολέα από επιβεβαιωμένο domain στο Resend (EMAIL_FROM στο functions/.env). Χωρίς
 * κλειδί, τα email καταγράφονται ως «skipped-no-key» και δεν στέλνονται.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { defineSecret } from 'firebase-functions/params';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

import {
  athensClock,
  buildInstantOut,
  buildSummary,
  isMachineItem,
  isSummaryDue,
  isValidEmail,
  resolveSettings,
  TIME_ZONE,
} from './notify-logic.js';
import type { Channels, Message, NotificationSettings, ShortageItem } from './notify-logic.js';
import { dataTriggerPath } from './paths.js';
import { dataCollection, dataDoc, db, requireAdmin } from './shared.js';

const RESEND_API_KEY = defineSecret('RESEND_API_KEY');
// Αποστολέας: διεύθυνση από domain επιβεβαιωμένο στο Resend (functions/.env → EMAIL_FROM).
// Το onboarding@resend.dev στέλνει μόνο στο email του λογαριασμού Resend — μόνο για δοκιμή.
// Απλή μεταβλητή περιβάλλοντος και όχι defineString: οι emulators δεν διαβάζουν σωστά
// παραμέτρους με προεπιλογή που περιέχει κενά/<>.
const emailFrom = () => process.env.EMAIL_FROM || 'StockTracer <onboarding@resend.dev>';

const IN_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';

interface Recipient {
  uid: string;
  label: string;
  settings: NotificationSettings;
}

export type DeliveryStatus =
  | 'sent'
  | 'error'
  | 'skipped-disabled'
  | 'skipped-no-device'
  | 'skipped-no-address'
  | 'skipped-no-key'
  | 'skipped-emulator';

interface Delivery {
  channel: 'push' | 'email';
  status: DeliveryStatus;
  detail?: string;
}

/** Όλοι οι ενεργοί Διαχειριστές με τις ρυθμίσεις τους (ο ρόλος από το έγγραφο, όπως παντού). */
const adminRecipients = async (): Promise<Recipient[]> => {
  const admins = await dataCollection('accessCodes').where('role', '==', 'admin').get();
  if (admins.empty) return [];
  const settings = await db.getAll(...admins.docs.map((d) => dataDoc('notificationSettings', d.id)));
  return admins.docs.map((d, i) => ({
    uid: d.id,
    label: String(d.get('label') ?? ''),
    settings: resolveSettings(settings[i].data()),
  }));
};

const readApiKey = () => {
  try {
    return RESEND_API_KEY.value() || '';
  } catch {
    return '';
  }
};

const sendPush = async (recipient: Recipient, message: Message): Promise<Delivery> => {
  const { tokens } = recipient.settings;
  if (tokens.length === 0) return { channel: 'push', status: 'skipped-no-device' };
  // Ο emulator δεν παραδίδει push· η απόφαση «σε ποιον» καταγράφεται κανονικά.
  if (IN_EMULATOR) return { channel: 'push', status: 'skipped-emulator', detail: `${tokens.length} συσκευές` };

  const response = await getMessaging().sendEachForMulticast({
    tokens,
    webpush: {
      headers: { Urgency: 'high', TTL: String(24 * 60 * 60) },
      // Το εμφανίζει ο δικός μας service worker (sw/sw.ts). Στο iPhone κάθε push πρέπει να
      // εμφανίζει ειδοποίηση — δεν στέλνουμε ποτέ «σιωπηλά» μηνύματα.
      data: { title: message.title, body: message.body, tag: message.tag, url: message.url },
      fcmOptions: { link: message.url },
    },
  });

  // Tokens συσκευών που απεγκατέστησαν την εφαρμογή ή ανακάλεσαν την άδεια: καθαρισμός.
  const invalid = response.responses
    .map((r, i) => (r.error && /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(r.error.code) ? tokens[i] : null))
    .filter((t): t is string => t !== null);
  if (invalid.length) {
    await dataDoc('notificationSettings', recipient.uid).set({ tokens: FieldValue.arrayRemove(...invalid) }, { merge: true });
  }

  return response.successCount > 0
    ? { channel: 'push', status: 'sent', detail: `${response.successCount}/${tokens.length} συσκευές` }
    : { channel: 'push', status: 'error', detail: response.responses.find((r) => r.error)?.error?.code ?? 'άγνωστο' };
};

const sendEmail = async (recipient: Recipient, message: Message): Promise<Delivery> => {
  const to = recipient.settings.email;
  if (!to || !isValidEmail(to)) return { channel: 'email', status: 'skipped-no-address' };
  const apiKey = readApiKey();
  if (!apiKey) return { channel: 'email', status: 'skipped-no-key', detail: to };

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: emailFrom(), to: [to], subject: message.subject, text: message.text, html: message.html }),
  });
  return res.ok
    ? { channel: 'email', status: 'sent', detail: to }
    : { channel: 'email', status: 'error', detail: `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` };
};

/** Στέλνει από τα ενεργά κανάλια και καταγράφει κάθε προσπάθεια στο notificationLog. */
const deliver = async (
  recipient: Recipient,
  kind: 'instant-out' | 'daily-summary' | 'test',
  message: Message,
  channels: Channels
): Promise<Delivery[]> => {
  const attempts: Array<Promise<Delivery>> = [
    channels.push ? sendPush(recipient, message) : Promise.resolve({ channel: 'push', status: 'skipped-disabled' } as Delivery),
    channels.email ? sendEmail(recipient, message) : Promise.resolve({ channel: 'email', status: 'skipped-disabled' } as Delivery),
  ];
  const results = await Promise.all(
    attempts.map((attempt, i) =>
      attempt.catch((err: unknown): Delivery => ({
        channel: i === 0 ? 'push' : 'email',
        status: 'error',
        detail: err instanceof Error ? err.message.slice(0, 200) : String(err),
      }))
    )
  );
  const batch = db.batch();
  for (const r of results) {
    batch.set(dataCollection('notificationLog').doc(), {
      kind,
      channel: r.channel,
      status: r.status,
      detail: r.detail ?? null,
      uid: recipient.uid,
      recipient: recipient.label,
      title: message.title,
      at: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
  return results;
};

const openShortages = async (): Promise<ShortageItem[]> => {
  const snap = await dataCollection('items').where('status', 'in', ['low', 'out']).get();
  return snap.docs.filter((d) => !isMachineItem(d.get('kind'), d.get('category'))).map((d) => ({
    name: String(d.get('name') ?? 'Χωρίς όνομα'),
    status: d.get('status') === 'out' ? 'out' : 'low',
    ordered: d.get('orderedAt') != null,
  }));
};

// ── Άμεσο «Τελείωσε» ──────────────────────────────────────────────────────────

export const notifyOnOutReport = onDocumentCreated(
  { document: dataTriggerPath('movements', 'movementId'), secrets: [RESEND_API_KEY] },
  async (event) => {
    const data = event.data?.data();
    if (!data || data.type !== 'αναφορά' || data.status !== 'out') return;

    const message = buildInstantOut(String(data.itemName ?? 'Είδος'), String(data.userDisplayName ?? 'Χρήστης'));
    const recipients = (await adminRecipients()).filter(
      // Δεν ειδοποιούμε όποιον έκανε ο ίδιος την αναφορά.
      (r) => r.uid !== data.userId && (r.settings.instantOut.push || r.settings.instantOut.email)
    );
    await Promise.all(recipients.map((r) => deliver(r, 'instant-out', message, r.settings.instantOut)));
  }
);

// ── Ημερήσια σύνοψη ───────────────────────────────────────────────────────────

/**
 * Στέλνει τη σύνοψη σε όσους είναι η ώρα τους (ή μόνο στον `onlyUid`, για «Αποστολή τώρα»).
 * Η σημερινή ημερομηνία σημειώνεται ακόμη κι όταν δεν υπάρχουν ελλείψεις, ώστε ο επόμενος
 * έλεγχος (σε 15') να μην ξαναπροσπαθήσει.
 */
export const runDailySummaries = async (now: Date, onlyUid?: string) => {
  const recipients = (await adminRecipients()).filter((r) =>
    onlyUid ? r.uid === onlyUid : isSummaryDue(r.settings, now)
  );
  if (recipients.length === 0) return { recipients: 0, empty: false, deliveries: [] as Delivery[] };

  const summary = buildSummary(await openShortages());
  const deliveries: Delivery[] = [];
  for (const r of recipients) {
    if (summary) deliveries.push(...(await deliver(r, 'daily-summary', summary, r.settings.dailySummary)));
    if (!onlyUid) {
      await dataDoc('notificationSettings', r.uid).set({ lastSummaryDate: athensClock(now).date }, { merge: true });
    }
  }
  return { recipients: recipients.length, empty: summary === null, deliveries };
};

export const dailySummary = onSchedule(
  { schedule: 'every 15 minutes', timeZone: TIME_ZONE, secrets: [RESEND_API_KEY] },
  async () => {
    await runDailySummaries(new Date());
  }
);

// ── Από τη σελίδα «Ειδοποιήσεις» (μόνο Διαχειριστής, μόνο για τον εαυτό του) ─────

/** «Αποστολή σύνοψης τώρα»: ίδια σύνοψη, ίδια κανάλια, χωρίς να περιμένει την ώρα. */
export const sendSummaryNow = onCall({ secrets: [RESEND_API_KEY] }, async (request) => {
  const admin = await requireAdmin(request);
  const result = await runDailySummaries(new Date(), admin.id);
  return { empty: result.empty, deliveries: result.deliveries };
});

/** «Δοκιμαστική ειδοποίηση»: push σε όλες τις συσκευές του + email αν έχει διεύθυνση. */
export const sendTestNotification = onCall({ secrets: [RESEND_API_KEY] }, async (request) => {
  const admin = await requireAdmin(request);
  const recipient = (await adminRecipients()).find((r) => r.uid === admin.id);
  if (!recipient) throw new HttpsError('failed-precondition', 'Δεν βρέθηκαν ρυθμίσεις ειδοποιήσεων.');
  const message: Message = {
    title: 'Δοκιμαστική ειδοποίηση',
    body: 'Οι ειδοποιήσεις του StockTracer λειτουργούν σε αυτή τη συσκευή.',
    tag: 'test',
    url: '/',
    subject: 'Δοκιμαστική ειδοποίηση',
    text: 'Οι ειδοποιήσεις email του StockTracer λειτουργούν.',
    html: '<p>Οι ειδοποιήσεις email του StockTracer λειτουργούν.</p>',
  };
  const deliveries = await deliver(recipient, 'test', message, {
    push: true,
    email: Boolean(recipient.settings.email),
  });
  return { deliveries };
});
