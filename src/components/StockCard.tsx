import React, { useState } from 'react';
import { Check, CloudOff, Star, Truck, Wrench } from 'lucide-react';
import clsx from 'clsx';
import type { StockItem } from '../types';
import { useStock } from '../context/StockContext';
import {
  describeFault,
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

export const StockCard: React.FC<StockCardProps> = ({
  item,
  onOpenDetails,
  selecting = false,
  selected = false,
  onToggleSelect,
}) => {
  const { reportStatus, reportFault, favorites, toggleFavorite } = useStock();
  const isFavorite = favorites.has(item.id);

  // Μηχάνημα: αντί για «Λίγο έμεινε»/«Τελείωσε» έχει μόνο «Αναφορά βλάβης».
  const isMachine = item.kind === 'machine';
  const faultOpen = hasOpenFault(item);
  const faultLine = describeFault(item);

  const isOut = isOutOfStock(item);
  const isLow = isLowStock(item);
  const reportedBy = isMachine ? null : describeReport(item);
  // Εκκρεμεί παραγγελία: ένδειξη «Παραγγέλθηκε» και ανενεργά κουμπιά αναφοράς μέχρι την παραλαβή.
  const ordered = isOrdered(item);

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

  const identity = (
    <>
      <div className="truncate text-[13px] font-medium leading-5 text-fg">{item.name}</div>
      {/* Η τοποθεσία δεν εμφανίζεται στη λίστα (μένει στη βάση και στην καρτέλα είδους). Η
          γραμμή υπάρχει μόνο όταν υπάρχει ένδειξη — είδος χωρίς αναφορά δείχνει μόνο το όνομα. */}
      {(isOut || isLow || faultOpen) && (
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-4">
          {isOut && <span className="shrink-0 font-medium text-danger">Εξαντλήθηκε</span>}
          {isLow && <span className="shrink-0 font-medium text-warn">Έλλειψη</span>}
          {faultOpen && <span className="shrink-0 font-medium text-danger">Βλάβη</span>}
        </div>
      )}
      {item.pending ? (
        // Η αλλαγή δεν έχει φτάσει στον server (χωρίς σύνδεση) — δεν τη δείχνουμε ως οριστική.
        <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium leading-4 text-warn">
          <CloudOff className="h-3 w-3 shrink-0" strokeWidth={2} />
          <span className="truncate">Δεν έχει αποθηκευτεί ακόμη</span>
        </div>
      ) : faultLine ? (
        // Η περιγραφή μετράει: έως δύο γραμμές αντί για αποκοπή.
        <div className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-fg-2">{faultLine}</div>
      ) : ordered ? (
        <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium leading-4 text-accent-2">
          <Truck className="h-3 w-3 shrink-0" strokeWidth={2} />
          <span className="truncate">Παραγγέλθηκε — αναμένεται παραλαβή</span>
        </div>
      ) : (
        reportedBy && (
          <div className="mt-0.5 truncate text-[11px] leading-4 text-fg-3">{reportedBy}</div>
        )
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
          'flex min-h-[60px] w-full items-center gap-3 px-3 py-2.5 text-left transition-colors',
          selected ? 'bg-surface-2/70' : 'hover:bg-surface-2/40'
        )}
      >
        <span
          className={clsx(
            'grid h-5 w-5 shrink-0 place-items-center rounded border transition-colors',
            selected ? 'border-fg bg-fg text-canvas' : 'border-line-2 bg-surface-2'
          )}
        >
          {selected && <Check className="h-3.5 w-3.5" strokeWidth={2.75} />}
        </span>
        <span className="min-w-0 flex-1 py-0.5">{identity}</span>
      </button>
    );
  }

  return (
    <div className="group px-3 py-2.5 transition-colors hover:bg-surface-2/40">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <div className="flex min-w-0 flex-1 items-center">
          {/* «Συχνά»: αστέρι ανά χρήστη (αποθηκεύεται στον λογαριασμό του). */}
          <button
            type="button"
            onClick={() => toggleFavorite(item.id)}
            aria-pressed={isFavorite}
            aria-label={isFavorite ? `Αφαίρεση «${item.name}» από τα Συχνά` : `Προσθήκη «${item.name}» στα Συχνά`}
            title={isFavorite ? 'Αφαίρεση από τα Συχνά' : 'Προσθήκη στα Συχνά'}
            className={clsx(
              '-ml-2.5 grid h-11 w-11 shrink-0 place-items-center rounded-md transition-colors hover:bg-surface-3',
              isFavorite ? 'text-fg' : 'text-fg-3 hover:text-fg-2'
            )}
          >
            <Star className="h-4 w-4" strokeWidth={1.75} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>

          {/* Identity */}
          <button
            onClick={() => onOpenDetails(item)}
            className="min-w-0 flex-1 py-0.5 text-left"
          >
            {identity}
          </button>
        </div>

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
              'inline-flex h-12 w-full shrink-0 items-center justify-center gap-1.5 rounded-md border px-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed sm:w-[264px]',
              faultOpen
                ? 'border-danger/60 bg-danger/15 text-danger'
                : 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg',
              faultOpen && item.pending && 'border-dashed'
            )}
          >
            <Wrench className="h-4 w-4" strokeWidth={1.75} />
            {faultOpen ? 'Βλάβη δηλώθηκε' : 'Αναφορά βλάβης'}
          </button>
        ) : (
          // Αναφορά κατάστασης: ένα πάτημα. Στο κινητό σε δική τους σειρά κάτω από το όνομα,
          // σε όλο το πλάτος· δίπλα στο όνομα μόνο όταν χωράνε (≥ sm). Ύψος 48px.
          <div className="grid shrink-0 grid-cols-2 gap-2 sm:w-[264px]">
            <button
              type="button"
              onClick={() => reportStatus(item.id, 'low')}
              aria-pressed={item.status === 'low'}
              disabled={ordered}
              title={ordered ? 'Εκκρεμεί παραγγελία — αναμένεται παραλαβή' : undefined}
              className={clsx(
                'h-12 rounded-md border px-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                item.status === 'low'
                  ? 'border-warn/60 bg-warn/15 text-warn'
                  : 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg',
                // Διακεκομμένο όσο δεν έχει αποθηκευτεί — όχι «ολοκληρωμένη» εμφάνιση.
                item.status === 'low' && item.pending && 'border-dashed'
              )}
            >
              {REPORT_LABEL.low}
            </button>
            <button
              type="button"
              onClick={() => reportStatus(item.id, 'out')}
              aria-pressed={item.status === 'out'}
              disabled={ordered}
              title={ordered ? 'Εκκρεμεί παραγγελία — αναμένεται παραλαβή' : undefined}
              className={clsx(
                'h-12 rounded-md border px-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                item.status === 'out'
                  ? 'border-danger/60 bg-danger/15 text-danger'
                  : 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg',
                item.status === 'out' && item.pending && 'border-dashed'
              )}
            >
              {REPORT_LABEL.out}
            </button>
          </div>
        )}
      </div>

      {/* Υποχρεωτική σύντομη περιγραφή — ο Διαχειριστής τη βλέπει στη λίστα «Βλάβες». */}
      {isMachine && faultFormOpen && !faultOpen && (
        <form
          onSubmit={submitFault}
          noValidate
          className="mt-2 space-y-2 rounded-lg border border-line bg-surface-2/60 p-2.5 animate-fade"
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
