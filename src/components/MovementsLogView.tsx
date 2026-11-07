import { useState } from 'react';
import { Search, ArrowRight } from 'lucide-react';

import clsx from 'clsx';

import { useStock } from '../context/StockContext';
import { describeStep, STEP_TONE_CLASS } from '../lib/stockStatus';
import type { MovementType } from '../types';

type MovementFilter = 'all' | 'αναφορά' | 'παραγγελίες' | 'βλάβες' | 'προσθήκη' | 'χρήση' | 'διόρθωση';

// «Παραγγελίες» = και τα δύο βήματα μετά τη δήλωση (Παραγγέλθηκε, Παρελήφθη).
const FILTER_TYPES: Partial<Record<MovementFilter, MovementType[]>> = {
  // «Αναφορές» = οι αναφορές και οι ακυρώσεις τους από τον Διαχειριστή.
  αναφορά: ['αναφορά', 'ακύρωση'],
  παραγγελίες: ['παραγγελία', 'παραλαβή', 'αφαίρεση'],
  // «Βλάβες» = Αναφορά βλάβης + Επισκευάστηκε (μηχανήματα).
  βλάβες: ['βλάβη', 'επισκευή'],
};

export const MovementsLogView: React.FC = () => {
  const { movements, items } = useStock();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<MovementFilter>('all');

  const filteredMovements = movements.filter((m) => {
    const matchesSearch =
      m.itemName.toLowerCase().includes(search.toLowerCase()) ||
      (m.userDisplayName && m.userDisplayName.toLowerCase().includes(search.toLowerCase())) ||
      (m.note && m.note.toLowerCase().includes(search.toLowerCase()));

    const matchesType =
      typeFilter === 'all' ||
      (FILTER_TYPES[typeFilter] ? FILTER_TYPES[typeFilter]!.includes(m.type) : m.type === typeFilter);
    return matchesSearch && matchesType;
  });

  const formatDate = (ts: number) => {
    try {
      const d = new Date(ts);
      return (
        d.toLocaleDateString('el-GR', {
          day: '2-digit',
          month: '2-digit',
        }) +
        ' ' +
        d.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      );
    } catch {
      return '';
    }
  };

  const getItemUnit = (itemId: string) => {
    const it = items.find((i) => i.id === itemId);
    return it?.unit || 'τεμ.';
  };

  const filters: Array<{ id: MovementFilter; label: string; dot?: string }> = [
    { id: 'all', label: 'Όλες' },
    { id: 'αναφορά', label: 'Αναφορές', dot: 'bg-danger' },
    { id: 'παραγγελίες', label: 'Παραγγελίες', dot: 'bg-accent-2' },
    { id: 'βλάβες', label: 'Βλάβες', dot: 'bg-danger' },
    { id: 'προσθήκη', label: 'Προσθήκες', dot: 'bg-ok' },
    { id: 'χρήση', label: 'Χρήσεις', dot: 'bg-warn' },
    { id: 'διόρθωση', label: 'Διορθώσεις', dot: 'bg-accent-2' },
  ];

  return (
    <div className="space-y-3 safe-bottom">
      {/* Filters */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-3"
            strokeWidth={1.75}
          />
          <input
            type="text"
            placeholder="Αναζήτηση σε κινήσεις ή χρήστες"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input pl-8"
          />
        </div>

        <div className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1">
          {filters.map(({ id, label, dot }) => {
            const active = typeFilter === id;
            const count = id === 'all' ? movements.length : undefined;
            return (
              <button
                key={id}
                onClick={() => setTypeFilter(id)}
                className={`flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[11.5px] font-medium transition-colors ${
                  active
                    ? 'bg-surface-3 text-fg'
                    : 'text-fg-3 hover:bg-surface-2 hover:text-fg-2'
                }`}
              >
                {dot && <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />}
                <span>{label}</span>
                {count !== undefined && (
                  <span className="num text-[10.5px] text-fg-3">{count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Log */}
      <section className="panel overflow-hidden">
        <div className="hidden h-9 items-center gap-3 border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3 sm:flex">
          <span className="w-16">Μεταβολή</span>
          <span className="flex-1">Είδος / χρήστης</span>
          <span>Χρόνος</span>
        </div>

        {filteredMovements.length === 0 ? (
          <div className="px-4 py-14 text-center text-[12px] text-fg-3">
            Δεν βρέθηκαν κινήσεις.
          </div>
        ) : (
          <div className="divide-y divide-line">
            {filteredMovements.map((mov) => {
              // Βήματα της πορείας μιας έλλειψης: αναφορά → παραγγελία → παραλαβή.
              const step = describeStep(mov);
              if (step) {
                // Η περιγραφή βλάβης σε δική της γραμμή (έως δύο), όχι αποκομμένη δίπλα στον χρήστη.
                const isFault = mov.type === 'βλάβη' || mov.type === 'επισκευή';
                const detail =
                  mov.type === 'παραγγελία' && mov.amount > 0
                    ? `${mov.amount} ${getItemUnit(mov.itemId)}`
                    : isFault
                      ? undefined
                      : mov.note;
                return (
                  <div
                    key={mov.id}
                    className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2/40"
                  >
                    <div className="w-[5.25rem] shrink-0">
                      <span
                        className={clsx(
                          'text-[11.5px] font-semibold leading-4',
                          mov.undone ? 'text-fg-3 line-through' : STEP_TONE_CLASS[step.tone]
                        )}
                      >
                        {step.label}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div
                        className={clsx(
                          'truncate text-[12.5px] font-medium',
                          mov.undone ? 'text-fg-3 line-through' : 'text-fg'
                        )}
                      >
                        {mov.itemName}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 truncate text-[10.5px] text-fg-3">
                        <span className="truncate">{mov.userDisplayName}</span>
                        {detail && (
                          <>
                            <span className="text-line-2">·</span>
                            <span className="truncate">{detail}</span>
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
                        <div className="mt-0.5 line-clamp-2 break-words text-[11px] leading-4 text-fg-2">
                          {mov.note}
                        </div>
                      )}
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="num text-[11px] text-fg-2">{formatDate(mov.timestamp)}</div>
                      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-fg-3">
                        {mov.type}
                      </div>
                    </div>
                  </div>
                );
              }

              const isAdd = mov.type === 'προσθήκη';
              const isUse = mov.type === 'χρήση';
              const unit = getItemUnit(mov.itemId);

              return (
                <div
                  key={mov.id}
                  className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2/40"
                >
                  <div className="w-16 shrink-0">
                    <span
                      className={`num text-[13px] font-semibold ${
                        isAdd ? 'text-ok' : isUse ? 'text-warn' : 'text-accent-2'
                      }`}
                    >
                      {isAdd ? `+${mov.amount}` : isUse ? `−${mov.amount}` : `=${mov.quantityAfter}`}
                    </span>
                    <span className="ml-1 text-[10px] text-fg-3">{unit}</span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium text-fg">
                      {mov.itemName}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 truncate text-[10.5px] text-fg-3">
                      <span className="truncate">{mov.userDisplayName}</span>
                      <span className="text-line-2">·</span>
                      <span className="num flex shrink-0 items-center gap-1">
                        {mov.quantityBefore}
                        <ArrowRight className="h-2.5 w-2.5" strokeWidth={2} />
                        {mov.quantityAfter}
                      </span>
                      {mov.note && (
                        <>
                          <span className="text-line-2">·</span>
                          <span className="truncate italic">{mov.note}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="num text-[11px] text-fg-2">{formatDate(mov.timestamp)}</div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-wide text-fg-3">
                      {mov.type}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
