import type { ItemKind, StockItem, StockMovement, StockStatus } from '../types';
import { normalizeSearch } from './search.ts';

/**
 * Η κατάσταση αποθέματος είναι πεδίο του είδους (`status`) που ορίζει ο χρήστης.
 * Δεν προκύπτει από την ποσότητα ή το ελάχιστο όριο — μην τα ξαναχρησιμοποιήσεις εδώ.
 * Τα μηχανήματα δεν έχουν ποτέ έλλειψη (μόνο βλάβες) — όλα τα helpers τα αγνοούν.
 */

/** Οτιδήποτε άγνωστο γίνεται `none` (ένα χαλασμένο έγγραφο δεν ρίχνει τη λίστα). */
export const parseStockStatus = (value: unknown): StockStatus =>
  value === 'low' || value === 'out' ? value : 'none';

// ── Τύπος είδους: Αναλώσιμο / Μηχάνημα ──

/** Κατηγορίες που προτείνουν «Μηχάνημα» στη φόρμα είδους και στην εισαγωγή αρχείου (`inferKind`). */
const MACHINE_CATEGORIES = ['μηχανηματα', 'μηχανημα'];

export const inferKind = (category: string | undefined): ItemKind =>
  MACHINE_CATEGORIES.includes(normalizeSearch(category ?? '')) ? 'machine' : 'consumable';

/** Ο τύπος που είναι γραμμένος στο είδος. Η φόρμα και η εισαγωγή γράφουν πάντα `kind`· ό,τι άλλο είναι αναλώσιμο. */
export const parseKind = (value: unknown): ItemKind => (value === 'machine' ? 'machine' : 'consumable');

export const KIND_LABEL: Record<ItemKind, string> = { consumable: 'Αναλώσιμο', machine: 'Μηχάνημα' };

type WithKind = { kind?: ItemKind };
const isMachineItem = (item: WithKind) => item.kind === 'machine';

/** Όρια της περιγραφής βλάβης (ίδια στα firestore.rules). */
export const FAULT_DESCRIPTION_MIN = 3;
export const FAULT_DESCRIPTION_MAX = 200;

/** Ανοιχτή βλάβη μηχανήματος. */
export const hasOpenFault = (item: Pick<StockItem, 'faultAt'> & WithKind) =>
  isMachineItem(item) && item.faultAt !== undefined;

/** «Βλάβη: δεν ζεσταίνει — Το δήλωσε: Νίκος, σήμερα 10:30» ή null. */
export const describeFault = (
  item: Pick<StockItem, 'faultAt' | 'faultBy' | 'faultDescription'> & WithKind,
  now?: number
): string | null => {
  if (!hasOpenFault(item)) return null;
  const who = item.faultBy ? ` — Το δήλωσε: ${item.faultBy}` : '';
  const when = item.faultAt ? `, ${formatReportTime(item.faultAt, now)}` : '';
  return `Βλάβη: ${item.faultDescription || '—'}${who}${who ? when : ''}`;
};

/** Ανοιχτές βλάβες, οι πιο παλιές πρώτα (περιμένουν περισσότερο). */
export const openFaults = <T extends Pick<StockItem, 'faultAt'> & WithKind>(items: T[]): T[] =>
  items.filter(hasOpenFault).sort((a, b) => (a.faultAt ?? 0) - (b.faultAt ?? 0));

// ── Κατάσταση αναλώσιμων ──

/** «Εξαντλήθηκε». */
export const isOutOfStock = (item: Pick<StockItem, 'status'> & WithKind) =>
  !isMachineItem(item) && item.status === 'out';

/** «Έλλειψη» μόνο (χωρίς τα εξαντλημένα), για την ένδειξη της γραμμής. */
export const isLowStock = (item: Pick<StockItem, 'status'> & WithKind) =>
  !isMachineItem(item) && item.status === 'low';

/** Φίλτρο/πλήθος «Έλλειψη»: περιλαμβάνει και τα εξαντλημένα, ώστε τα counts να συμφωνούν. */
export const isShortage = (item: Pick<StockItem, 'status'> & WithKind) =>
  !isMachineItem(item) && (item.status === 'low' || item.status === 'out');

/** Ετικέτες των κουμπιών αναφοράς και των εγγραφών στο Ιστορικό. */
export const REPORT_LABEL: Record<Exclude<StockStatus, 'none'>, string> = {
  low: 'Λίγο έμεινε',
  out: 'Τελείωσε',
};

/** Σειρά επείγοντος για ταξινόμηση: εξαντλημένα → σε έλλειψη → υπόλοιπα. */
export const statusRank = (item: Pick<StockItem, 'status'> & WithKind) =>
  isOutOfStock(item) ? 0 : isLowStock(item) ? 1 : 2;

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** «σήμερα 10:30», «χθες 18:05», «03/11 09:12». */
export const formatReportTime = (ms: number, now: number = Date.now()): string => {
  // 24ωρη μορφή («18:05», όχι «06:05 μ.μ.»).
  const time = new Date(ms).toLocaleTimeString('el-GR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const days = Math.round((startOfDay(now) - startOfDay(ms)) / 86_400_000);
  if (days === 0) return `σήμερα ${time}`;
  if (days === 1) return `χθες ${time}`;
  const date = new Date(ms).toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit' });
  return `${date} ${time}`;
};

/**
 * «Το δήλωσε: Μαρία, σήμερα 10:30» — ή null αν το είδος δεν έχει αναφορά. Χωρίς άρθρο
 * («η Μαρία»), γιατί η εφαρμογή δεν ξέρει το φύλο του χρήστη.
 */
export const describeReport = (
  item: Pick<StockItem, 'status' | 'statusBy' | 'statusAt'>,
  now?: number
): string | null => {
  if (item.status === 'none' || !item.statusBy) return null;
  return item.statusAt
    ? `Το δήλωσε: ${item.statusBy}, ${formatReportTime(item.statusAt, now)}`
    : `Το δήλωσε: ${item.statusBy}`;
};

/** «Ακυρώθηκε από: Νίκος, χθες 10:30» — ή null αν η τελευταία αναφορά δεν ακυρώθηκε από άλλον. */
export const describeCancel = (
  item: Pick<StockItem, 'status' | 'cancelledBy' | 'cancelledAt'>,
  now?: number
): string | null => {
  if (item.status !== 'none' || !item.cancelledBy) return null;
  return item.cancelledAt
    ? `Ακυρώθηκε από: ${item.cancelledBy}, ${formatReportTime(item.cancelledAt, now)}`
    : `Ακυρώθηκε από: ${item.cancelledBy}`;
};

/**
 * Η έλλειψη έχει παραγγελθεί και αναμένεται παραλαβή. Όσο ισχύει, τα κουμπιά αναφοράς είναι
 * ανενεργά (και ο server απορρίπτει αναφορές Εργάτη).
 */
export const isOrdered = (item: Pick<StockItem, 'status' | 'orderedAt'> & WithKind) =>
  !isMachineItem(item) && item.status !== 'none' && item.orderedAt !== undefined;

/** «Παραγγέλθηκε: Νίκος, σήμερα 10:30» — ή null αν δεν έχει παραγγελθεί. */
export const describeOrder = (
  item: Pick<StockItem, 'status' | 'orderedAt' | 'orderedBy'>,
  now?: number
): string | null => {
  if (!isOrdered(item)) return null;
  const when = item.orderedAt ? `, ${formatReportTime(item.orderedAt, now)}` : '';
  return item.orderedBy ? `Παραγγέλθηκε: ${item.orderedBy}${when}` : 'Παραγγέλθηκε';
};

/** Ετικέτα και χρώμα για τα βήματα της πορείας στο Ιστορικό (αναφορά → παραγγελία → παραλαβή). */
export const describeStep = (
  movement: Pick<StockMovement, 'type' | 'status'>
): { label: string; tone: 'danger' | 'warn' | 'accent' | 'ok' | 'muted' } | null => {
  switch (movement.type) {
    case 'αναφορά':
      return movement.status === 'out'
        ? { label: REPORT_LABEL.out, tone: 'danger' }
        : { label: REPORT_LABEL.low, tone: 'warn' };
    case 'παραγγελία':
      return { label: 'Παραγγέλθηκε', tone: 'accent' };
    case 'παραλαβή':
      return { label: 'Παρελήφθη', tone: 'ok' };
    case 'βλάβη':
      return { label: 'Βλάβη', tone: 'danger' };
    case 'επισκευή':
      return { label: 'Επισκευάστηκε', tone: 'ok' };
    case 'ακύρωση':
      return { label: 'Ακυρώθηκε', tone: 'muted' };
    case 'αφαίρεση':
      return { label: 'Αφαιρέθηκε', tone: 'muted' };
    default:
      return null;
  }
};

export const STEP_TONE_CLASS = {
  danger: 'text-danger',
  warn: 'text-warn',
  accent: 'text-accent-2',
  ok: 'text-ok',
  muted: 'text-fg-2',
} as const;

/**
 * Λίστα παραγγελίας: μόνο «Λίγο έμεινε»/«Τελείωσε». Πρώτα όσα είναι προς παραγγελία, μετά όσα
 * αναμένουν παραλαβή· σε κάθε ομάδα πρώτα τα «Τελείωσε», μετά αλφαβητικά.
 */
export const orderListItems = <T extends Pick<StockItem, 'status' | 'name' | 'orderedAt'>>(items: T[]): T[] =>
  items
    .filter(isShortage)
    .sort(
      (a, b) =>
        Number(isOrdered(a)) - Number(isOrdered(b)) ||
        statusRank(a) - statusRank(b) ||
        a.name.localeCompare(b.name, 'el')
    );
