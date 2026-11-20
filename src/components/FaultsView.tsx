import React, { useMemo } from 'react';
import { CalendarDays, Check, MapPin, User } from 'lucide-react';
import { useStock } from '../context/StockContext';
import { formatReportTime, openFaults } from '../lib/stockStatus';
import { useNow } from '../lib/useNow';
import type { StockItem } from '../types';
import { PageHeader } from './PageHeader';
import { StatusPill } from './StatusPill';

const DAY_MS = 24 * 60 * 60 * 1000;

interface FaultsViewProps {
  /** Ανοίγει την καρτέλα του μηχανήματος («Λεπτομέρειες»). */
  onOpenDetails?: (item: StockItem) => void;
}

/**
 * Ανοιχτές βλάβες μηχανημάτων (μόνο Διαχειριστής). Δεν μπαίνουν στη λίστα παραγγελίας.
 * Πορεία: «Αναφορά βλάβης» (από το Απόθεμα, με περιγραφή) → «Επισκευάστηκε» (εδώ).
 * Και τα δύο βήματα γράφονται στο Ιστορικό.
 */
export const FaultsView: React.FC<FaultsViewProps> = ({ onOpenDetails }) => {
  const { items, markRepaired, showLocations } = useStock();
  // Οι πιο παλιές πρώτα: περιμένουν περισσότερο.
  const faults = useMemo(() => openFaults(items), [items]);
  const now = useNow();

  return (
    <div className="space-y-4 safe-bottom">
      <div className="pt-2 sm:pt-4">
        <PageHeader
          eyebrow="Εξοπλισμός"
          title="Βλάβες μηχανημάτων"
          subtitle={
            <>
              <span className="num">{faults.length}</span>{' '}
              {faults.length === 1 ? 'ανοιχτή βλάβη' : 'ανοιχτές βλάβες'} · οι παλαιότερες πρώτα
            </>
          }
        />
      </div>

      {faults.length === 0 ? (
        <section className="panel toile px-4 py-14 text-center text-[13px] text-fg-3">
          Δεν υπάρχουν ανοιχτές βλάβες.
        </section>
      ) : (
        <section className="space-y-3">
          {faults.map((item) => {
            // Ηλικία της βλάβης σε ημέρες (ώρα συσκευής, ανανεώνεται ανά 60″· ό,τι δεν έχει ώρα θεωρείται σημερινό).
            const days = item.faultAt ? Math.max(0, Math.floor((now - item.faultAt) / DAY_MS)) : 0;
            return (
              <article key={item.id} className="rounded-[2px] border border-line bg-surface p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h3 className="num-serif min-w-0 break-words text-[24px] font-semibold leading-tight text-fg">
                    {item.name}
                  </h3>
                  {days >= 1 ? (
                    <StatusPill kind="low">
                      Ανοιχτή εδώ και {days} {days === 1 ? 'ημέρα' : 'ημέρες'}
                    </StatusPill>
                  ) : (
                    <StatusPill kind="pending">Ανοιχτή από σήμερα</StatusPill>
                  )}
                </div>

                {/* Η περιγραφή ολόκληρη — είναι ό,τι χρειάζεται ο τεχνικός. */}
                <p className="mt-3 break-words text-[14px] leading-6 text-fg-2">{item.faultDescription || '—'}</p>

                <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-fg-3">
                  <span className="inline-flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                    {item.faultBy ? `Το δήλωσε: ${item.faultBy}` : 'Δηλώθηκε'}
                  </span>
                  {item.faultAt && (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                      {formatReportTime(item.faultAt)}
                    </span>
                  )}
                  {showLocations && item.location && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                      {item.location}
                    </span>
                  )}
                </p>
                {item.pending && (
                  <p className="mt-1 text-[11.5px] font-medium text-warn">Δεν έχει αποθηκευτεί ακόμη</p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2 sm:justify-end">
                  {onOpenDetails && (
                    <button type="button" onClick={() => onOpenDetails(item)} className="btn btn-outline">
                      Λεπτομέρειες
                    </button>
                  )}
                  <button type="button" onClick={() => markRepaired(item.id)} className="btn btn-primary">
                    <Check className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                    <span>Σήμανση ως επισκευασμένο</span>
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
};
