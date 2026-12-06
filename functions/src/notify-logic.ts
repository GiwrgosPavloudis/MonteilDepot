/**
 * Καθαρή λογική ειδοποιήσεων (χωρίς Firebase), ώστε να ελέγχεται απευθείας:
 * ρυθμίσεις, πότε είναι η ώρα της σύνοψης, και τι γράφει κάθε μήνυμα.
 */

export const TIME_ZONE = 'Europe/Athens';

export interface Channels {
  push: boolean;
  email: boolean;
}

export interface NotificationSettings {
  email: string;
  instantOut: Channels;
  dailySummary: Channels & { time: string };
  tokens: string[];
  /** Push όταν του ανατίθεται εργασία (όλοι οι ρόλοι· ο Εργάτης έχει μόνο αυτό). */
  newJob: boolean;
  lastSummaryDate: string;
}

/** Προεπιλογές: push ενεργό, email ανενεργό μέχρι να δοθεί διεύθυνση, σύνοψη στις 08:00. */
export const DEFAULT_SETTINGS: NotificationSettings = {
  email: '',
  instantOut: { push: true, email: false },
  dailySummary: { push: true, email: false, time: '08:00' },
  tokens: [],
  newJob: true,
  lastSummaryDate: '',
};

const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

export const resolveSettings = (raw: Record<string, unknown> | undefined): NotificationSettings => {
  const instant = (raw?.instantOut ?? {}) as Record<string, unknown>;
  const summary = (raw?.dailySummary ?? {}) as Record<string, unknown>;
  const time = typeof summary.time === 'string' && parseTime(summary.time) !== null ? summary.time : DEFAULT_SETTINGS.dailySummary.time;
  return {
    email: typeof raw?.email === 'string' ? raw.email.trim() : '',
    instantOut: {
      push: bool(instant.push, DEFAULT_SETTINGS.instantOut.push),
      email: bool(instant.email, DEFAULT_SETTINGS.instantOut.email),
    },
    dailySummary: {
      push: bool(summary.push, DEFAULT_SETTINGS.dailySummary.push),
      email: bool(summary.email, DEFAULT_SETTINGS.dailySummary.email),
      time,
    },
    tokens: Array.isArray(raw?.tokens) ? raw.tokens.filter((t): t is string => typeof t === 'string') : [],
    newJob: bool(raw?.newJob, DEFAULT_SETTINGS.newJob),
    lastSummaryDate: typeof raw?.lastSummaryDate === 'string' ? raw.lastSummaryDate : '',
  };
};

/** «08:15» → 495 λεπτά από τα μεσάνυχτα, ή null αν δεν είναι έγκυρη ώρα. */
export const parseTime = (value: string): number | null => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** Ημερομηνία και λεπτά της ημέρας σε ώρα Ελλάδας (με θερινή ώρα). */
export const athensClock = (now: Date): { date: string; minutes: number } => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
};

// Αν ο έλεγχος καθυστερήσει (π.χ. αργή εκκίνηση), η σύνοψη στέλνεται ακόμη μέσα σε αυτό το
// παράθυρο· αργότερα όχι, ώστε μια νέα ώρα να μη στείλει αμέσως «παλιά» σύνοψη.
export const SUMMARY_WINDOW_MINUTES = 60;

/** Αν πρέπει να σταλεί τώρα η σύνοψη: ενεργή, έφτασε η ώρα, και δεν έχει σταλεί σήμερα. */
export const isSummaryDue = (settings: NotificationSettings, now: Date): boolean => {
  const { push, email, time } = settings.dailySummary;
  if (!push && !email) return false;
  const clock = athensClock(now);
  if (settings.lastSummaryDate === clock.date) return false;
  const target = parseTime(time);
  if (target === null) return false;
  return clock.minutes >= target && clock.minutes < target + SUMMARY_WINDOW_MINUTES;
};

export interface Message {
  title: string; // push τίτλος
  body: string; // push κείμενο
  tag: string; // ίδιο tag = αντικαθιστά την προηγούμενη ειδοποίηση του ίδιου τύπου
  url: string; // πού ανοίγει η εφαρμογή με το πάτημα
  subject: string; // email θέμα
  text: string; // email σώμα (απλό κείμενο)
  html: string; // email σώμα (HTML)
}

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export const htmlPage = (heading: string, body: string) =>
  `<!doctype html><html lang="el"><body style="margin:0;padding:24px;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111">` +
  `<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:8px;padding:20px 24px">` +
  `<p style="margin:0 0 4px;font-size:12px;color:#666">Monteil Depot</p>` +
  `<h1 style="margin:0 0 16px;font-size:18px">${escapeHtml(heading)}</h1>${body}</div></body></html>`;

/** Άμεση ειδοποίηση: ένα είδος δηλώθηκε «Τελείωσε». */
export const buildInstantOut = (itemName: string, reportedBy: string): Message => ({
  title: `Τελείωσε: ${itemName}`,
  body: `Το δήλωσε: ${reportedBy}`,
  tag: `out-${itemName}`,
  url: '/?tab=orders',
  subject: `Τελείωσε: ${itemName}`,
  text: `Το είδος «${itemName}» δηλώθηκε «Τελείωσε» από: ${reportedBy}.\n\nΔείτε τη λίστα παραγγελίας στο Monteil Depot.`,
  html: htmlPage(
    `Τελείωσε: ${itemName}`,
    `<p style="margin:0;font-size:14px">Το δήλωσε: <strong>${escapeHtml(reportedBy)}</strong></p>` +
      `<p style="margin:16px 0 0;font-size:13px;color:#666">Δείτε τη λίστα παραγγελίας στο Monteil Depot.</p>`
  ),
});

/** Νέα ανάθεση εργασίας προς τον εργάτη: έργο και αριθμός προϊόντων (αν υπάρχουν). Μόνο push. */
export const buildNewJob = (locationName: string, productCount: number): Message => {
  const products = productCount > 0 ? ` · ${productCount} ${productCount === 1 ? 'προϊόν' : 'προϊόντα'}` : '';
  const body = `Ανατέθηκε σε εσάς${products}`;
  return {
    title: `Νέο έργο: ${locationName}`,
    body,
    tag: 'new-job',
    url: '/?tab=jobs',
    subject: `Νέο έργο: ${locationName}`,
    text: `${body}.\n\nΑνοίξτε το Monteil Depot, καρτέλα Εργασίες.`,
    html: htmlPage(`Νέο έργο: ${locationName}`, `<p style="margin:0;font-size:14px">${escapeHtml(body)}</p>`),
  };
};

/**
 * Παραλήπτης νέας ανάθεσης: ο εργάτης της εργασίας, εκτός αν την ανέθεσε ο ίδιος στον εαυτό του (`assignedBy`)
 * ή έχει κλείσει τη ρύθμιση. Χωρίς εργάτη ή χωρίς συσκευή δεν στέλνεται τίποτα.
 */
export const newJobRecipientUid = (job: Record<string, unknown> | undefined, settings: NotificationSettings): string | null => {
  if (!job || job.status !== 'assigned') return null;
  const workerId = typeof job.workerId === 'string' ? job.workerId : '';
  if (!workerId || job.assignedBy === workerId || !settings.newJob) return null;
  return workerId;
};

export interface ShortageItem {
  name: string;
  status: 'low' | 'out';
  ordered: boolean;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Ημερήσια σύνοψη όλων των ανοιχτών ελλείψεων, σε δύο ενότητες: προς παραγγελία (Τελείωσε,
 * Λίγο έμεινε) και αναμένουν παραλαβή. Null αν δεν υπάρχει καμία έλλειψη (δεν στέλνεται τίποτα).
 */
export const buildSummary = (items: ShortageItem[]): Message | null => {
  if (items.length === 0) return null;
  const byName = (a: ShortageItem, b: ShortageItem) => a.name.localeCompare(b.name, 'el');
  const toOrder = items.filter((i) => !i.ordered);
  const out = toOrder.filter((i) => i.status === 'out').sort(byName);
  const low = toOrder.filter((i) => i.status === 'low').sort(byName);
  const awaiting = items.filter((i) => i.ordered).sort(byName);

  const headline = `${toOrder.length} προς παραγγελία · ${plural(awaiting.length, 'αναμένει', 'αναμένουν')} παραλαβή`;
  const pushDetail = out.length
    ? `Τελείωσαν: ${out.slice(0, 3).map((i) => i.name).join(', ')}${out.length > 3 ? ` και ${out.length - 3} ακόμη` : ''}`
    : low.length
      ? `Λίγο έμειναν: ${low.slice(0, 3).map((i) => i.name).join(', ')}${low.length > 3 ? ` και ${low.length - 3} ακόμη` : ''}`
      : '';

  const textList = (title: string, list: ShortageItem[], label?: (i: ShortageItem) => string) =>
    list.length ? `${title} (${list.length}):\n${list.map((i) => `  • ${i.name}${label ? ` — ${label(i)}` : ''}`).join('\n')}\n` : '';
  const htmlList = (title: string, list: ShortageItem[], color: string, label?: (i: ShortageItem) => string) =>
    list.length
      ? `<h2 style="margin:16px 0 6px;font-size:13px;color:${color}">${escapeHtml(title)} (${list.length})</h2>` +
        `<ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.6">${list
          .map((i) => `<li>${escapeHtml(i.name)}${label ? ` <span style="color:#666">— ${escapeHtml(label(i))}</span>` : ''}</li>`)
          .join('')}</ul>`
      : '';
  const statusLabel = (i: ShortageItem) => (i.status === 'out' ? 'Τελείωσε' : 'Λίγο έμεινε');

  return {
    title: 'Σύνοψη ελλείψεων',
    body: pushDetail ? `${headline}\n${pushDetail}` : headline,
    tag: 'daily-summary',
    url: '/?tab=orders',
    subject: `Σύνοψη ελλείψεων: ${headline}`,
    text:
      `Σύνοψη ελλείψεων — ${headline}\n\n` +
      (toOrder.length ? `ΠΡΟΣ ΠΑΡΑΓΓΕΛΙΑ\n${textList('Τελείωσε', out)}${textList('Λίγο έμεινε', low)}\n` : '') +
      (awaiting.length ? `ΑΝΑΜΕΝΟΥΝ ΠΑΡΑΛΑΒΗ\n${textList('Παραγγέλθηκαν', awaiting, statusLabel)}` : ''),
    html: htmlPage(
      `Σύνοψη ελλείψεων`,
      `<p style="margin:0;font-size:14px;color:#444">${escapeHtml(headline)}</p>` +
        (toOrder.length
          ? `<h2 style="margin:20px 0 0;font-size:12px;letter-spacing:.06em;color:#666">ΠΡΟΣ ΠΑΡΑΓΓΕΛΙΑ</h2>` +
            htmlList('Τελείωσε', out, '#c62828') +
            htmlList('Λίγο έμεινε', low, '#a86b00')
          : '') +
        (awaiting.length
          ? `<h2 style="margin:20px 0 0;font-size:12px;letter-spacing:.06em;color:#666">ΑΝΑΜΕΝΟΥΝ ΠΑΡΑΛΑΒΗ</h2>` +
            htmlList('Παραγγέλθηκαν', awaiting, '#3949ab', statusLabel)
          : '')
    ),
  };
};

/** Απλός έλεγχος μορφής email (η πραγματική επαλήθευση είναι η παράδοση). */
/**
 * Μηχάνημα: μόνο το ρητό `kind` (όπως το `parseKind` του client και το `isMachine` των rules). Η φόρμα και η
 * εισαγωγή το γράφουν πάντα. Τα μηχανήματα δεν έχουν έλλειψη — μόνο βλάβες — οπότε δεν μπαίνουν στη σύνοψη.
 */
export const isMachineItem = (kind: unknown): boolean => kind === 'machine';

export const isValidEmail =(value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
