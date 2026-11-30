import type { StockItem } from '../types';
import { isOrdered } from './stockStatus.ts';

/**
 * Διακόπτης στα κουμπιά «Λίγο έμεινε» / «Τελείωσε»: τι κάνει ένα πάτημα, με βάση την τρέχουσα
 * κατάσταση του είδους. Καθαρή λογική, ώστε να ελέγχεται με `npm test`.
 *
 *  - `report`: νέα αναφορά (είδος χωρίς αναφορά, ή άλλη κατάσταση χωρίς παραγγελία) → reportStatus.
 *  - `cancel`: ξαναπάτημα της ίδιας κατάστασης, από οποιονδήποτε χρήστη (όποιος κι αν τη δήλωσε) → cancelReport.
 *  - `ordered`: υπάρχει εκκρεμής παραγγελία· τίποτα δεν αλλάζει, μόνο toast. Ο Εργάτης δεν φτάνει
 *    εδώ (τα κουμπιά είναι ανενεργά)· τη δήλωση με παραγγελία την ακυρώνει μόνο ο Διαχειριστής.
 */
export type ReportToggle = { kind: 'report' } | { kind: 'cancel' } | { kind: 'ordered' };

export const decideReportToggle = (
  item: Pick<StockItem, 'status' | 'orderedAt' | 'kind'>,
  pressed: 'low' | 'out'
): ReportToggle => {
  if (isOrdered(item)) return { kind: item.status === pressed ? 'ordered' : 'report' };
  if (item.status !== pressed) return { kind: 'report' };
  return { kind: 'cancel' };
};

/** Ίδιο id για την κίνηση «ακύρωση» του Εργάτη — τα rules το απαιτούν (μία ακύρωση ανά αναφορά). */
export const workerCancelMovementId = (statusReportId: string): string => `${statusReportId}_c`;

/** Toast όταν ο Διαχειριστής πατά το κουμπί σε είδος με εκκρεμή παραγγελία. */
export const ORDERED_TOGGLE_MESSAGE = 'Έχει παραγγελθεί· ακύρωση από τη Λίστα παραγγελίας';
