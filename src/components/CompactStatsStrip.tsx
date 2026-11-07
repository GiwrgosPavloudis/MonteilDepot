import React from 'react';
import { useStock } from '../context/StockContext';
import { REPORT_LABEL } from '../lib/stockStatus';

interface CompactStatsStripProps {
  totalCount: number;
  lowCount: number; // μόνο «Λίγο έμεινε» — κάθε είδος μετράει σε ένα μόνο φίλτρο
  outCount: number; // μόνο «Τελείωσε»
}

export const CompactStatsStrip: React.FC<CompactStatsStripProps> = ({
  totalCount,
  lowCount,
  outCount,
}) => {
  const { filters, setFilters } = useStock();

  const segments = [
    { id: 'all' as const, label: 'Όλα', count: totalCount, dot: null },
    { id: 'low' as const, label: REPORT_LABEL.low, count: lowCount, dot: 'bg-warn' },
    { id: 'out' as const, label: REPORT_LABEL.out, count: outCount, dot: 'bg-danger' },
  ];

  return (
    <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-surface p-1">
      {segments.map(({ id, label, count, dot }) => {
        const active = filters.status === id;
        return (
          <button
            key={id}
            onClick={() => setFilters((prev) => ({ ...prev, status: id }))}
            className={`flex h-8 items-center justify-center gap-2 rounded-md text-[12px] font-medium transition-colors ${
              active
                ? 'bg-surface-3 text-fg'
                : 'text-fg-3 hover:bg-surface-2/60 hover:text-fg-2'
            }`}
          >
            {dot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />}
            <span className="truncate">{label}</span>
            <span className={`num text-[11px] ${active ? 'text-fg-2' : 'text-fg-3'}`}>
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
};
