/**
 * Ειδοποιήσεις Διαχειριστών, με Web Push (Firebase Cloud Messaging) και email (Resend).
 *
 * Όλα γίνονται μέσα σε έναν οργανισμό (`Store`): παραλήπτες, ρυθμίσεις, ελλείψεις και καταγραφή.
 *
 * - Άμεσα: όταν γράφεται στο Ιστορικό αναφορά «Τελείωσε» (trigger στο movements). Επειδή
 *   ακούμε το Ιστορικό, ειδοποιούμε μόνο για αναφορές που πέρασαν (οι διπλές απορρίπτονται
 *   από τα rules και δεν γράφονται ποτέ). Τα «Λίγο έμεινε» εμφανίζονται μόνο στη σύνοψη.
 *   Γεγονότα που φτάνουν στη function πάνω από 5' μετά την εγγραφή τους αγνοούνται (`isFreshEvent`, με το
 *   `event.time`· όχι με το `timestamp` της κίνησης, ώστε ένα «Τελείωσε» χωρίς δίκτυο να ειδοποιεί όταν συγχρονιστεί).
 * - Μία φορά την ημέρα: σύνοψη ανοιχτών ελλείψεων, στην ώρα που διάλεξε ο καθένας
 *   (έλεγχος ανά 15 λεπτά, ώρα Ελλάδας), σε βρόχο στους ενεργούς οργανισμούς. Ένα σφάλμα σε έναν
 *   οργανισμό καταγράφεται και δεν σταματά τους υπόλοιπους (`runEach`).
 *
 * Ρυθμίσεις ανά Διαχειριστή: notificationSettings/{uid} (τις γράφει ο ίδιος από την εφαρμογή·
 * το `lastSummaryDate` και τον καθαρισμό άκυρων tokens τα γράφει ο server).
 * Κάθε προσπάθεια αποστολής καταγράφεται στο notificationLog του οργανισμού (μόνο server).
 *
 * Τίποτα δεν διαβάζεται ούτε γράφεται στο root: μόνο οι οργανισμοί (`organizations`) για τον βρόχο της σύνοψης.
 *
 * Email: χρειάζεται το secret RESEND_API_KEY (`firebase functions:secrets:set RESEND_API_KEY`)
 * και αποστολέα από επιβεβαιωμένο domain στο Resend (EMAIL_FROM στο functions/.env). Χωρίς
 * κλειδί, τα email καταγράφονται ως «skipped-no-key» και δεν στέλνονται.
 */
import { FieldValue } from 'firebase-admin/firestore';
import type { DocumentData } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

import {
  athensClock,
  buildInstantOut,
  buildNewJob,
  buildSummary,
  isMachineItem,
  isSummaryDue,
  isValidEmail,
  newJobRecipientUid,
  resolveSettings,
  TIME_ZONE,
} from './notify-logic.js';
import type { Channels, Message, NotificationSettings, ShortageItem } from './notify-logic.js';
import { isActiveOrg, isFreshEvent, runEach } from './org-logic.js';
import { createEmailSender } from './email.js';
import { RESEND_API_KEY, readEmailFrom, readParam } from './params.js';
import { orgTriggerPath } from './paths.js';
import { db, globalCollection, onAppCheckedCall, orgStore, requireAdmin } from './shared.js';
import type { Store } from './shared.js';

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

/** Οι Διαχειριστές του οργανισμού με τις ρυθμίσεις τους (ο ρόλος από το έγγραφο, όπως παντού). */
const adminRecipients = async (store: Store): Promise<Recipient[]> => {
  const admins = await store.collection('accessCodes').where('role', '==', 'admin').get();
  if (admins.empty) return [];
  const settings = await db.getAll(...admins.docs.map((d) => store.doc('notificationSettings', d.id)));
  return admins.docs.map((d, i) => ({
    uid: d.id,
    label: String(d.get('label') ?? ''),
    settings: resolveSettings(settings[i].data()),
  }));
};

const sendPush = async (store: Store, recipient: Recipient, message: Message): Promise<Delivery> => {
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
    await store.doc('notificationSettings', recipient.uid).set({ tokens: FieldValue.arrayRemove(...invalid) }, { merge: true });
  }

  return response.successCount > 0
    ? { channel: 'push', status: 'sent', detail: `${response.successCount}/${tokens.length} συσκευές` }
    : { channel: 'push', status: 'error', detail: response.responses.find((r) => r.error)?.error?.code ?? 'άγνωστο' };
};

const sendEmail = async (recipient: Recipient, message: Message): Promise<Delivery> => {
  const to = recipient.settings.email;
  if (!to || !isValidEmail(to)) return { channel: 'email', status: 'skipped-no-address' };
  // Ίδιος αποστολέας με την ειδοποίηση νέας αίτησης και το script signup-requests (email.ts). Αποστολέας: EMAIL_FROM
  // (functions/.env)· αλλιώς το onboarding@resend.dev, που στέλνει μόνο στο email του λογαριασμού Resend.
  const send = createEmailSender({
    env: { RESEND_API_KEY: readParam(RESEND_API_KEY), EMAIL_FROM: readEmailFrom() },
    fetchFn: (url, init) => fetch(url, init),
    emulator: false,
  });
  const outcome = await send(to, message.subject, message.text, message.html);
  return { channel: 'email', ...outcome };
};

/** Στέλνει από τα ενεργά κανάλια και καταγράφει κάθε προσπάθεια στο notificationLog του οργανισμού. */
const deliver = async (
  store: Store,
  recipient: Recipient,
  kind: 'instant-out' | 'daily-summary' | 'test' | 'new-job',
  message: Message,
  channels: Channels
): Promise<Delivery[]> => {
  const attempts: Array<Promise<Delivery>> = [
    channels.push ? sendPush(store, recipient, message) : Promise.resolve({ channel: 'push', status: 'skipped-disabled' } as Delivery),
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
    batch.set(store.collection('notificationLog').doc(), {
      kind,
      channel: r.channel,
      status: r.status,
      detail: r.detail ?? null,
      uid: recipient.uid,
      recipient: recipient.label,
      title: message.title,
      body: message.body,
      at: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
  return results;
};

const openShortages = async (store: Store): Promise<ShortageItem[]> => {
  const snap = await store.collection('items').where('status', 'in', ['low', 'out']).get();
  return snap.docs.filter((d) => !isMachineItem(d.get('kind'))).map((d) => ({
    name: String(d.get('name') ?? 'Χωρίς όνομα'),
    status: d.get('status') === 'out' ? 'out' : 'low',
    ordered: d.get('orderedAt') != null,
  }));
};

// ── Άμεσο «Τελείωσε» ──────────────────────────────────────────────────────────

const handleOutReport = async (store: Store, data: DocumentData | undefined, eventTime: string) => {
  if (!data || data.type !== 'αναφορά' || data.status !== 'out') return;
  if (!isFreshEvent(Date.parse(eventTime), Date.now())) return;

  const message = buildInstantOut(String(data.itemName ?? 'Είδος'), String(data.userDisplayName ?? 'Χρήστης'));
  const recipients = (await adminRecipients(store)).filter(
    // Δεν ειδοποιούμε όποιον έκανε ο ίδιος την αναφορά.
    (r) => r.uid !== data.userId && (r.settings.instantOut.push || r.settings.instantOut.email)
  );
  await Promise.all(recipients.map((r) => deliver(store, r, 'instant-out', message, r.settings.instantOut)));
};

export const notifyOnOutReport = onDocumentCreated(
  { document: orgTriggerPath('movements', 'movementId'), secrets: [RESEND_API_KEY] },
  (event) => handleOutReport(orgStore(event.params.orgId), event.data?.data(), event.time)
);

// ── Νέα ανάθεση εργασίας (προς τον εργάτη) ───────────────────────────────────

/**
 * Μόνο push, μόνο στον εργάτη της εργασίας, και μόνο αν έχει συσκευή και δεν έχει κλείσει τη ρύθμιση. Ο ρόλος
 * και η ύπαρξη του μέλους διαβάζονται από το `accessCodes/{uid}`: διαγραμμένος χρήστης δεν ειδοποιείται.
 * Όπως το «Τελείωσε»: γεγονότα που φτάνουν πάνω από 5' μετά την εγγραφή τους αγνοούνται (`event.time`).
 */
export const handleJobAssigned = async (store: Store, data: DocumentData | undefined, eventTime: string) => {
  if (!data || data.status !== 'assigned') return;
  if (!isFreshEvent(Date.parse(eventTime), Date.now())) return;
  const workerId = typeof data.workerId === 'string' ? data.workerId : '';
  if (!workerId) return;
  const [code, settingsSnap] = await db.getAll(store.doc('accessCodes', workerId), store.doc('notificationSettings', workerId));
  if (!code.exists) return;
  const settings = resolveSettings(settingsSnap.data());
  if (newJobRecipientUid(data, settings) === null) return;
  const products = Array.isArray(data.assignedProducts) ? data.assignedProducts.length : 0;
  const message = buildNewJob(String(data.locationName ?? 'Έργο'), products);
  await deliver(store, { uid: workerId, label: String(code.get('label') ?? ''), settings }, 'new-job', message, { push: true, email: false });
};

export const notifyOnJobAssigned = onDocumentCreated(orgTriggerPath('jobs', 'jobId'), (event) =>
  handleJobAssigned(orgStore(event.params.orgId), event.data?.data(), event.time)
);

// ── Ημερήσια σύνοψη ───────────────────────────────────────────────────────────

/**
 * Στέλνει τη σύνοψη του οργανισμού σε όσους Διαχειριστές του είναι η ώρα τους (ή μόνο στον
 * `onlyUid`, για «Αποστολή τώρα»). Η σημερινή ημερομηνία σημειώνεται ακόμη κι όταν δεν υπάρχουν
 * ελλείψεις, ώστε ο επόμενος έλεγχος (σε 15') να μην ξαναπροσπαθήσει.
 */
export const runDailySummaries = async (store: Store, now: Date, onlyUid?: string) => {
  const recipients = (await adminRecipients(store)).filter((r) =>
    onlyUid ? r.uid === onlyUid : isSummaryDue(r.settings, now)
  );
  if (recipients.length === 0) return { recipients: 0, empty: false, deliveries: [] as Delivery[], summary: null };

  const summary = buildSummary(await openShortages(store));
  const deliveries: Delivery[] = [];
  for (const r of recipients) {
    if (summary) deliveries.push(...(await deliver(store, r, 'daily-summary', summary, r.settings.dailySummary)));
    if (!onlyUid) {
      await store.doc('notificationSettings', r.uid).set({ lastSummaryDate: athensClock(now).date }, { merge: true });
    }
  }
  return { recipients: recipients.length, empty: summary === null, deliveries, summary: summary?.text ?? null };
};

/**
 * Ο βρόχος του χρονοπρογραμματισμού: κάθε ενεργός οργανισμός με τα δικά του δεδομένα, ένας-ένας.
 * Το `beforeOrg` υπάρχει μόνο για τη δοκιμή στους emulators (σφάλμα σε έναν οργανισμό).
 */
export const runAllDailySummaries = async (now: Date, beforeOrg?: (orgId: string) => void) => {
  const orgs = await globalCollection('organizations').get();
  const active = orgs.docs.filter((d) => isActiveOrg(d.data())).map((d) => d.id);
  const results = await runEach(active, async (orgId) => {
    beforeOrg?.(orgId);
    return runDailySummaries(orgStore(orgId), now);
  });
  for (const failed of results.filter((r) => !r.ok)) {
    console.error(`dailySummary: ο οργανισμός ${failed.id} απέτυχε`, failed.ok ? '' : failed.error);
  }
  return { results };
};

export const dailySummary = onSchedule(
  { schedule: 'every 15 minutes', timeZone: TIME_ZONE, secrets: [RESEND_API_KEY] },
  async () => {
    await runAllDailySummaries(new Date());
  }
);

/**
 * Μόνο στους emulators: τρέχει τον βρόχο της σύνοψης με δοσμένη ώρα, ώστε να ελέγχεται από τα σενάρια
 * (ο emulator δεν τρέχει μόνος του τα χρονοπρογραμματισμένα). Εκτός emulator δεν εξάγεται, άρα δεν ανεβαίνει.
 */
export const e2eRunDailySummaries = IN_EMULATOR
  ? onCall(async (request) => {
      const now = new Date(String(request.data?.now ?? ''));
      if (Number.isNaN(now.getTime())) throw new HttpsError('invalid-argument', 'now');
      const failOrgs: unknown[] = Array.isArray(request.data?.failOrgs) ? request.data.failOrgs : [];
      return runAllDailySummaries(now, (orgId) => {
        if (failOrgs.includes(orgId)) throw new Error(`δοκιμαστικό σφάλμα στον ${orgId}`);
      });
    })
  : undefined;

// ── Από τη σελίδα «Ειδοποιήσεις» (μόνο Διαχειριστής, μόνο για τον εαυτό του) ─────

/** «Αποστολή σύνοψης τώρα»: ίδια σύνοψη, ίδια κανάλια, χωρίς να περιμένει την ώρα. */
export const sendSummaryNow = onAppCheckedCall('sendSummaryNow', { secrets: [RESEND_API_KEY] }, async (request) => {
  const admin = await requireAdmin(request);
  const result = await runDailySummaries(admin.store, new Date(), admin.snap.id);
  return { empty: result.empty, deliveries: result.deliveries };
});

/** «Δοκιμαστική ειδοποίηση»: push σε όλες τις συσκευές του + email αν έχει διεύθυνση. */
export const sendTestNotification = onAppCheckedCall('sendTestNotification', { secrets: [RESEND_API_KEY] }, async (request) => {
  const admin = await requireAdmin(request);
  const recipient = (await adminRecipients(admin.store)).find((r) => r.uid === admin.snap.id);
  if (!recipient) throw new HttpsError('failed-precondition', 'Δεν βρέθηκαν ρυθμίσεις ειδοποιήσεων.');
  const message: Message = {
    title: 'Δοκιμαστική ειδοποίηση',
    body: 'Οι ειδοποιήσεις του Monteil Depot λειτουργούν σε αυτή τη συσκευή.',
    tag: 'test',
    url: '/',
    subject: 'Δοκιμαστική ειδοποίηση',
    text: 'Οι ειδοποιήσεις email του Monteil Depot λειτουργούν.',
    html: '<p>Οι ειδοποιήσεις email του Monteil Depot λειτουργούν.</p>',
  };
  const deliveries = await deliver(admin.store, recipient, 'test', message, {
    push: true,
    email: Boolean(recipient.settings.email),
  });
  return { deliveries };
});
