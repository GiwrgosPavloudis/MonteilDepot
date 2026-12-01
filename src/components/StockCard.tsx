import React, { useState } from 'react';
import { Check, CloudOff, Star, Wrench } from 'lucide-react';
import clsx from 'clsx';
import type { StockItem } from '../types';
import { useStock } from '../context/StockContext';
import { useAuth } from '../context/AuthContext';
import { workerCancelBlock } from '../lib/reportToggle';
import { StatusPill } from './StatusPill';
import {
  describeCancel,
  describeFault,
  describeOrder,
  describeReport,
  FAULT_DESCRIPTION_MAX,
  FAULT_DESCRIPTION_MIN,
  hasOpenFault,
  isLowStock,
  isOrdered,
  isOutOfStock,
  REPORT_LABEL,
} from '../lib/stockStatus';

interface StockCardProps {
  item: StockItem;
  onOpenDetails: (item: StockItem) => void;
  /** Λειτουργία επιλογής: ολόκληρη η γραμμή επιλέγει το είδος, χωρίς κουμπιά αναφοράς. */
  selecting?: boolean;
  selected?: boolean;
  onToggleSelect?: (item: StockItem) => void;
}

/** Οι στήλες της γραμμής στο desktop· τις μοιράζεται με την επικεφαλίδα του πίνακα στο MainContent. */
export const STOCK_ROW_COLUMNS = 'sm:grid-cols-[minmax(0,1fr)_96px_72px_264px]';

export const StockCard: React.FC<StockCardProps> = ({
  item,
  onOpenDetails,
  selecting = false,
  selected = false,
  onToggleSelect,
}) => {
  const { toggleReport, reportFault, favorites, toggleFavorite } = useStock();
  const isFavorite = favorites.has(item.id);

  // Μηχάνημα: αντί για «Λίγο έμεινε»/«Τελείωσε» έχει μόνο «Αναφορά βλάβης».
  const isMachine = item.kind === 'machine';
  const faultOpen = hasOpenFault(item);
  const faultLine = describeFault(item);

  const isOut = isOutOfStock(item);
  const isLow = isLowStock(item);
  const { isAdmin, currentUser } = useAuth();
  const reportedBy = isMachine ? null : describeReport(item) ?? describeCancel(item);
  // Εκκρεμεί παραγγελία: ένδειξη «Παραγγέλθηκε» και, για τον Εργάτη, ανενεργά κουμπιά αναφοράς
  // μέχρι την παραλαβή. Ο Διαχειριστής τα κρατά ενεργά (του εξηγεί το toast).
  const ordered = isOrdered(item);
  const orderedLine = ordered ? describeOrder(item) : null;
  const lockedForWorker = ordered && !isAdmin;
  // Ο Εργάτης δεν ακυρώνει αναφορά άλλου, ούτε κατάσταση χωρίς αναφορά: το κουμπί της τρέχουσας
  // κατάστασης μένει ανενεργό, με εξήγηση (όχι σιωπή ή toast μετά το πάτημα). Μηχανήματα: καμία έλλειψη.
  const cancelBlock = isMachine || ordered ? null : workerCancelBlock(item, { isAdmin, label: currentUser?.label ?? '' });
  const lowBlocked = cancelBlock !== null && item.status === 'low';
  const outBlocked = cancelBlock !== null && item.status === 'out';

  const [faultFormOpen, setFaultFormOpen] = useState(false);
  const [faultText, setFaultText] = useState('');
  const [faultError, setFaultError] = useState('');

  const closeFaultForm = () => {
    setFaultFormOpen(false);
    setFaultText('');
    setFaultError('');
  };

  const submitFault = (e: React.FormEvent) => {
    e.preventDefault();
    if (faultText.trim().length < FAULT_DESCRIPTION_MIN) {
      setFaultError('Γράψτε μια σύντομη περιγραφή της βλάβης.');
      return;
    }
    reportFault(item.id, faultText);
    closeFaultForm();
  };

  const showOrderedPill = ordered && !item.pending && !faultLine;

  const identity = (
    <>
      <div className="truncate text-[14px] font-medium leading-5 text-fg">{item.name}</div>
      {/* Η τοποθεσία δεν εμφανίζεται στη λίστα (μένει στη βάση και στην καρτέλα είδους). Η
          γραμμή υπάρχει μόνο όταν υπάρχει ένδειξη — είδος χωρίς αναφορά δείχνει μόνο το όνομα. */}
      {(isOut || isLow || faultOpen || showOrderedPill) && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {isOut && <StatusPill kind="out">Εξαντλήθηκε</StatusPill>}
          {isLow && <StatusPill kind="low">Έλλειψη</StatusPill>}
          {faultOpen && <StatusPill kind="out">Βλάβη</StatusPill>}
          {showOrderedPill && <StatusPill kind="pending">Παραγγέλθηκε — αναμένεται παραλαβή</StatusPill>}
        </div>
      )}
      {item.pending ? (
        // Η αλλαγή δεν έχει φτάσει στον server (χωρίς σύνδεση) — δεν τη δείχνουμε ως οριστική.
        <div className="mt-1 flex items-center gap-1 text-[11px] font-medium leading-4 text-warn">
          <CloudOff className="h-3 w-3 shrink-0" strokeWidth={1.4} aria-hidden="true" />
          <span className="truncate">Δεν έχει αποθηκευτεί ακόμη</span>
        </div>
      ) : faultLine ? (
        // Η περιγραφή μετράει: έως δύο γραμμές αντί για αποκοπή.
        <div className="mt-1 line-clamp-2 text-[11.5px] leading-4 text-fg-2">{faultLine}</div>
      ) : (
        <>
          {reportedBy && <div className="mt-1 truncate text-[11.5px] leading-4 text-fg-3">{reportedBy}</div>}
          {orderedLine && !isMachine && (
            <div className="mt-0.5 truncate text-[11.5px] leading-4 text-fg-3">{orderedLine}</div>
          )}
        </>
      )}
    </>
  );

  if (selecting) {
    return (
      <button
        type="button"
        onClick={() => onToggleSelect?.(item)}
        aria-pressed={selected}
        className={clsx(
          'flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors',
          selected ? 'bg-surface-2' : 'hover:bg-surface-2/60'
        )}
      >
        <span
          className={clsx(
            'grid h-5 w-5 shrink-0 place-items-center rounded-xl border transition-colors',
            selected ? 'border-fg-2 bg-surface-3 text-fg' : 'border-line-2 bg-transparent'
          )}
        >
          {selected && <Check className="h-3.5 w-3.5" strokeWidth={2.75} aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1 py-0.5">{identity}</span>
      </button>
    );
  }

  // «Υπάρχουν»: ποσότητα ως πληροφορία (δεν καθορίζει την κατάσταση, κανόνας 4) και μπάρα
  // υπάρχουν / (ελάχιστο × 2) στο χρώμα της κατάστασης. Τα μηχανήματα δεν έχουν ποσότητα.
  const quantity = Math.max(0, Math.round(item.quantity || 0));
  const minimum = Math.max(0, Math.round(item.minQuantity || 0));
  const barRatio = minimum > 0 ? Math.min(1, quantity / (minimum * 2)) : quantity > 0 ? 1 : 0;
  const barColor = isOut ? 'var(--color-danger)' : isLow ? 'var(--color-warn)' : 'var(--color-ok)';

  return (
    <div className="group px-4 py-3 transition-colors hover:bg-surface-2/60">
      <div className={clsx('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-3', STOCK_ROW_COLUMNS)}>
        <div className="flex min-w-0 items-center">
          {/* «Συχνά»: αστέρι ανά χρήστη (αποθηκεύεται στον λογαριασμό του). */}
          <button
            type="button"
            onClick={() => toggleFavorite(item.id)}
            aria-pressed={isFavorite}
            aria-label={isFavorite ? `Αφαίρεση «${item.name}» από τα Συχνά` : `Προσθήκη «${item.name}» στα Συχνά`}
            title={isFavorite ? 'Αφαίρεση από τα Συχνά' : 'Προσθήκη στα Συχνά'}
            className={clsx(
              '-ml-3 grid h-11 w-11 shrink-0 place-items-center rounded-xl transition-colors hover:bg-surface-3',
              isFavorite ? 'text-fg' : 'text-fg-3 hover:text-fg-2'
            )}
          >
            <Star className="h-4 w-4" strokeWidth={1.4} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>

          {/* Identity */}
          <button onClick={() => onOpenDetails(item)} className="min-w-0 flex-1 py-0.5 text-left">
            {identity}
          </button>
        </div>

        {isMachine ? (
          <>
            <span className="hidden text-right text-fg-3 sm:block" aria-hidden="true">—</span>
            <span className="hidden text-right text-fg-3 sm:block" aria-hidden="true">—</span>
          </>
        ) : (
          <>
            <div className="flex flex-col items-end gap-1.5" title={`Υπάρχουν: ${quantity} ${item.unit}`}>
              <span className="num-serif text-[30px] font-semibold leading-none text-fg sm:text-[26px]">{quantity}</span>
              <span className="block h-[3px] w-12 overflow-hidden rounded-xl bg-line-2 sm:w-[72px]" aria-hidden="true">
                <span className="block h-full rounded-xl" style={{ width: `${barRatio * 100}%`, backgroundColor: barColor }} />
              </span>
            </div>
            <div className="hidden text-right sm:block">
              <span className="num-serif text-[20px] font-medium leading-none text-fg-3">{minimum}</span>
            </div>
          </>
        )}

        {isMachine ? (
          // Ένα κουμπί σε όλο το πλάτος (48px). Όσο υπάρχει ανοιχτή βλάβη μένει ανενεργό —
          // την κλείνει ο Διαχειριστής με «Επισκευάστηκε».
          <button
            type="button"
            onClick={() => (faultFormOpen ? closeFaultForm() : setFaultFormOpen(true))}
            aria-expanded={faultFormOpen}
            disabled={faultOpen}
            title={faultOpen ? 'Υπάρχει ήδη ανοιχτή βλάβη' : undefined}
            className={clsx(
              'col-span-2 inline-flex h-12 w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border px-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed sm:col-span-1',
              faultOpen
                ? 'border-danger/40 bg-danger/10 text-danger'
                : 'border-line-2 bg-surface text-fg hover:bg-surface-3',
              faultOpen && item.pending && 'border-dashed'
            )}
          >
            <Wrench className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
            {faultOpen ? 'Βλάβη δηλώθηκε' : 'Αναφορά βλάβης'}
          </button>
        ) : (
          // Αναφορά κατάστασης: ένα πάτημα. Στο κινητό σε δική τους σειρά κάτω από το όνομα,
          // σε όλο το πλάτος· δίπλα στο όνομα μόνο όταν χωράνε (≥ sm). Ύψος 48px.
          <div className="col-span-2 grid shrink-0 grid-cols-2 gap-2 sm:col-span-1">
            <button
              type="button"
              onClick={() => toggleReport(item.id, 'low')}
              aria-pressed={item.status === 'low'}
              disabled={lockedForWorker || lowBlocked}
              title={lockedForWorker ? 'Εκκρεμεί παραγγελία — αναμένεται παραλαβή' : lowBlocked ? (cancelBlock ?? undefined) : undefined}
              aria-describedby={lowBlocked ? `cancel-block-${item.id}` : undefined}
              className={clsx(
                'h-12 rounded-xl border px-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed',
                lowBlocked ? 'disabled:opacity-70' : 'disabled:opacity-40',
                item.status === 'low'
                  ? 'border-warn/40 bg-warn/10 text-warn'
                  : 'border-line-2 bg-surface text-fg hover:bg-surface-3',
                // Διακεκομμένο όσο δεν έχει αποθηκευτεί — όχι «ολοκληρωμένη» εμφάνιση.
                item.status === 'low' && item.pending && 'border-dashed'
              )}
            >
              {REPORT_LABEL.low}
            </button>
            <button
              type="button"
              onClick={() => toggleReport(item.id, 'out')}
              aria-pressed={item.status === 'out'}
              disabled={lockedForWorker || outBlocked}
              title={lockedForWorker ? 'Εκκρεμεί παραγγελία — αναμένεται παραλαβή' : outBlocked ? (cancelBlock ?? undefined) : undefined}
              aria-describedby={outBlocked ? `cancel-block-${item.id}` : undefined}
              className={clsx(
                'h-12 rounded-xl border px-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed',
                outBlocked ? 'disabled:opacity-70' : 'disabled:opacity-40',
                item.status === 'out'
                  ? 'border-danger/40 bg-danger/10 text-danger'
                  : 'border-line-2 bg-surface text-fg hover:bg-surface-3',
                item.status === 'out' && item.pending && 'border-dashed'
              )}
            >
              {REPORT_LABEL.out}
            </button>
            {cancelBlock && (
              <p id={`cancel-block-${item.id}`} className="col-span-2 text-[11.5px] leading-4 text-fg-3">
                {cancelBlock}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Υποχρεωτική σύντομη περιγραφή — ο Διαχειριστής τη βλέπει στη λίστα «Βλάβες». */}
      {isMachine && faultFormOpen && !faultOpen && (
        <form
          onSubmit={submitFault} data-fault-form
          noValidate
          className="mt-2 space-y-2 rounded-xl border border-line bg-surface-2 p-3 animate-fade"
        >
          <label htmlFor={`fault-${item.id}`} className="label">
            Τι πρόβλημα έχει; *
          </label>
          <input
            id={`fault-${item.id}`}
            type="text"
            autoFocus
            maxLength={FAULT_DESCRIPTION_MAX}
            enterKeyHint="send"
            placeholder="π.χ. δεν ζεσταίνει, τρέχει νερό"
            value={faultText}
            onChange={(e) => {
              setFaultText(e.target.value);
              setFaultError('');
            }}
            aria-invalid={Boolean(faultError)}
            className="input h-11"
          />
          {faultError && <p className="text-[11.5px] font-medium text-danger">{faultError}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={closeFaultForm} className="btn btn-ghost h-11">
              Ακύρωση
            </button>
            <button type="submit" className="btn btn-primary h-11">
              Αποστολή
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
