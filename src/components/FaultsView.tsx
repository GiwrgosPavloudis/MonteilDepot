import React, { useMemo } from 'react';
import { CheckCircle2, Wrench } from 'lucide-react';
import { useStock } from '../context/StockContext';
import { formatReportTime, openFaults } from '../lib/stockStatus';

/**
 * Ανοιχτές βλάβες μηχανημάτων (μόνο Διαχειριστής). Δεν μπαίνουν στη λίστα παραγγελίας.
 * Πορεία: «Αναφορά βλάβης» (από το Απόθεμα, με περιγραφή) → «Επισκευάστηκε» (εδώ).
 * Και τα δύο βήματα γράφονται στο Ιστορικό.
 */
export const FaultsView: React.FC = () => {
  const { items, markRepaired, showLocations } = useStock();
  // Οι πιο παλιές πρώτα: περιμένουν περισσότερο.
  const faults = useMemo(() => openFaults(items), [items]);

  return (
    <div className="space-y-3 safe-bottom">
      <div>
        <h2 className="text-[14px] font-semibold text-fg">Βλάβες μηχανημάτων</h2>
        <p className="mt-0.5 text-[11.5px] text-fg-3">
          <span className="num">{faults.length}</span>{' '}
          {faults.length === 1 ? 'ανοιχτή βλάβη' : 'ανοιχτές βλάβες'} · οι παλαιότερες πρώτα
        </p>
      </div>

      {faults.length === 0 ? (
        <section className="panel px-4 py-14 text-center text-[12px] text-fg-3">
          Δεν υπάρχουν ανοιχτές βλάβες.
        </section>
      ) : (
        <section className="panel divide-y divide-line overflow-hidden">
          {faults.map((item) => (
            <div key={item.id} className="space-y-2 px-3 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Wrench className="h-3.5 w-3.5 shrink-0 text-danger" strokeWidth={1.75} />
                  <span className="truncate text-[13px] font-medium text-fg">{item.name}</span>
                </div>
                {/* Η περιγραφή ολόκληρη — είναι ό,τι χρειάζεται ο τεχνικός. */}
                <p className="mt-1 break-words text-[13px] leading-5 text-fg-2">{item.faultDescription || '—'}</p>
                <p className="mt-0.5 truncate text-[11px] text-fg-3">
                  {item.faultBy ? `Το δήλωσε: ${item.faultBy}` : 'Δηλώθηκε'}
                  {item.faultAt ? `, ${formatReportTime(item.faultAt)}` : ''}
                  {showLocations && item.location ? ` · ${item.location}` : ''}
                </p>
                {item.pending && (
                  <p className="mt-0.5 text-[11px] font-medium text-warn">Δεν έχει αποθηκευτεί ακόμη</p>
                )}
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => markRepaired(item.id)} className="btn btn-outline h-11">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Επισκευάστηκε</span>
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};
