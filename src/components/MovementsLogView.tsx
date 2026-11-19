import { useState } from 'react';
import { Search, ArrowRight, X } from 'lucide-react';

import clsx from 'clsx';

import { useStock } from '../context/StockContext';
import { describeStep, STEP_TONE_CLASS } from '../lib/stockStatus';
import type { MovementType, StockMovement } from '../types';
import { PageHeader } from './PageHeader';

type MovementFilter = 'all' | 'αναφορά' | 'παραγγελίες' | 'βλάβες' | 'προσθήκη' | 'χρήση' | 'διόρθωση';

// «Παραγγελίες» = και τα δύο βήματα μετά τη δήλωση (Παραγγέλθηκε, Παρελήφθη).
const FILTER_TYPES: Partial<Record<MovementFilter, MovementType[]>> = {
  // «Αναφορές» = οι αναφορές και οι ακυρώσεις τους από τον Διαχειριστή.
  αναφορά: ['αναφορά', 'ακύρωση'],
  παραγγελίες: ['παραγγελία', 'παραλαβή', 'αφαίρεση'],
  // «Βλάβες» = Αναφορά βλάβης + Επισκευάστηκε (μηχανήματα).
  βλάβες: ['βλάβη', 'επισκευή'],
};

const matchesTypeFilter = (m: StockMovement, filter: MovementFilter) =>
  filter === 'all' || (FILTER_TYPES[filter] ? FILTER_TYPES[filter]!.includes(m.type) : m.type === filter);

const dayKey = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** «Σήμερα», «Χθες» ή ημερομηνία. */
const dayLabel = (ts: number) => {
  const now = Date.now();
  if (dayKey(ts) === dayKey(now)) return 'Σήμερα';
  if (dayKey(ts) === dayKey(now - 24 * 60 * 60 * 1000)) return 'Χθες';
  try {
    return new Date(ts).toLocaleDateString('el-GR', { weekday: 'long', day: 'numeric', month: 'long' });
  } catch {
    return '';
  }
};

const formatTime = (ts: number) => {
  try {
    return new Date(ts).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  } catch {
    return '';
  }
};

const TypeChip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="inline-flex shrink-0 items-center rounded-full border border-line-2 px-2 py-px text-[10.5px] font-semibold text-fg-2">
    {children}
  </span>
);

export const MovementsLogView: React.FC = () => {
  const { movements, items } = useStock();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<MovementFilter>('all');

  const filteredMovements = movements.filter((m) => {
    const matchesSearch =
      m.itemName.toLowerCase().includes(search.toLowerCase()) ||
      (m.userDisplayName && m.userDisplayName.toLowerCase().includes(search.toLowerCase())) ||
      (m.note && m.note.toLowerCase().includes(search.toLowerCase()));

    return matchesSearch && matchesTypeFilter(m, typeFilter);
  });

  // Ομαδοποίηση ανά ημέρα, με τη σειρά που έρχονται οι κινήσεις (νεότερες πρώτα).
  const groups: Array<{ key: string; label: string; rows: StockMovement[] }> = [];
  for (const mov of filteredMovements) {
    const key = dayKey(mov.timestamp);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.rows.push(mov);
    else groups.push({ key, label: dayLabel(mov.timestamp), rows: [mov] });
  }

  const getItemUnit = (itemId: string) => {
    const it = items.find((i) => i.id === itemId);
    return it?.unit || 'τεμ.';
  };

  const filters: Array<{ id: MovementFilter; label: string }> = [
    { id: 'all', label: 'Όλες' },
    { id: 'αναφορά', label: 'Αναφορές' },
    { id: 'παραγγελίες', label: 'Παραγγελίες' },
    { id: 'βλάβες', label: 'Βλάβες' },
    { id: 'προσθήκη', label: 'Προσθήκες' },
    { id: 'χρήση', label: 'Χρήσεις' },
    { id: 'διόρθωση', label: 'Διορθώσεις' },
  ];

  return (
    <div className="space-y-4 safe-bottom">
      <div className="pt-2 sm:pt-4">
        <PageHeader eyebrow="Καταγραφή" title="Ιστορικό κινήσεων" />
      </div>

      {/* Filters */}
      <div className="space-y-3">
        <div className="relative">
          <label htmlFor="movements-search" className="sr-only">
            Αναζήτηση σε κινήσεις ή χρήστες
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-3"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            id="movements-search"
            type="text"
            placeholder="Αναζήτηση σε κινήσεις ή χρήστες"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input h-12 rounded-[12px] pl-10 pr-12"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-[10px] text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
              aria-label="Καθαρισμός αναζήτησης"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
          {filters.map(({ id, label }) => {
            const active = typeFilter === id;
            const count = movements.filter((m) => matchesTypeFilter(m, id)).length;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setTypeFilter(id)}
                className={clsx(
                  'flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[12.5px] font-semibold transition-colors',
                  active
                    ? 'border-gold bg-gold/10 text-fg'
                    : 'border-line-2 bg-surface text-fg-2 hover:bg-surface-2 hover:text-fg'
                )}
              >
                <span>{label}</span>
                <span className={clsx('num-serif text-[20px] font-bold leading-none', active ? 'text-gold' : 'text-fg-3')}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Log */}
      <section className="panel overflow-hidden">
        {filteredMovements.length === 0 ? (
          <div className="px-4 py-14 text-center text-[13px] text-fg-3">Δεν βρέθηκαν κινήσεις.</div>
        ) : (
          <div>
            {groups.map((group) => (
              <div key={group.key}>
                <div className="th border-b border-line bg-surface-2 px-4 py-2.5 text-gold!">{group.label}</div>
                <div className="divide-y divide-line border-b border-line last:border-b-0">
                  {group.rows.map((mov) => {
                    // Βήματα της πορείας μιας έλλειψης: αναφορά → παραγγελία → παραλαβή.
                    const step = describeStep(mov);
                    const isFault = mov.type === 'βλάβη' || mov.type === 'επισκευή';
                    const isAdd = mov.type === 'προσθήκη';
                    const isUse = mov.type === 'χρήση';
                    const isOrder = mov.type === 'παραγγελία' && mov.amount > 0;
                    const unit = getItemUnit(mov.itemId);
                    const numeric = !step || isOrder;

                    // Η μεταβολή: θετικές ok, αρνητικές κρεμ, παραγγελίες χρυσό.
                    let change = '';
                    let changeClass = 'text-fg';
                    if (isOrder) {
                      change = String(mov.amount);
                      changeClass = 'text-gold';
                    } else if (isAdd) {
                      change = `+${mov.amount}`;
                      changeClass = 'text-ok';
                    } else if (isUse) {
                      change = `−${mov.amount}`;
                    } else if (!step) {
                      change = `=${mov.quantityAfter}`;
                      changeClass = 'text-fg-2';
                    }

                    // Περιγραφή: για παραγγελία η ποσότητα φαίνεται ήδη στη μεταβολή· για βλάβη μπαίνει σε δική της γραμμή.
                    const detail = step ? (isOrder || isFault ? undefined : mov.note) : mov.note;

                    return (
                      <div
                        key={mov.id}
                        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60"
                      >
                        <div className="w-[4.75rem] shrink-0">
                          {numeric ? (
                            <>
                              <span
                                className={clsx(
                                  'num-serif block text-[28px] font-semibold leading-none',
                                  mov.undone ? 'text-fg-3 line-through' : changeClass
                                )}
                              >
                                {change}
                              </span>
                              <span className="mt-1 block text-[10.5px] text-fg-3">{unit}</span>
                            </>
                          ) : (
                            <span
                              className={clsx(
                                'text-[12px] font-semibold leading-4',
                                mov.undone ? 'text-fg-3 line-through' : step ? STEP_TONE_CLASS[step.tone] : ''
                              )}
                            >
                              {step?.label}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={clsx(
                                'truncate text-[14px] font-medium',
                                mov.undone ? 'text-fg-3 line-through' : 'text-fg'
                              )}
                            >
                              {mov.itemName}
                            </span>
                            {numeric && <TypeChip>{step?.label ?? mov.type}</TypeChip>}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 truncate text-[11.5px] text-fg-3">
                            <span className="truncate">{mov.userDisplayName}</span>
                            {!step && (
                              <>
                                <span className="text-line-2">·</span>
                                <span className="num flex shrink-0 items-center gap-1">
                                  {mov.quantityBefore}
                                  <ArrowRight className="h-2.5 w-2.5" strokeWidth={2} aria-hidden="true" />
                                  {mov.quantityAfter}
                                </span>
                              </>
                            )}
                            {detail && (
                              <>
                                <span className="text-line-2">·</span>
                                <span className="truncate italic">{detail}</span>
                              </>
                            )}
                            {mov.undone && (
                              <>
                                <span className="text-line-2">·</span>
                                <span className="shrink-0 italic">Αναιρέθηκε</span>
                              </>
                            )}
                          </div>
                          {isFault && mov.note && (
                            <div className="mt-1 line-clamp-2 break-words text-[12px] leading-4 text-fg-2">{mov.note}</div>
                          )}
                        </div>

                        <div className="num-serif shrink-0 text-right text-[19px] font-semibold leading-none text-fg-2">
                          {formatTime(mov.timestamp)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
