import React from 'react';

export type PillKind = 'low' | 'out' | 'ok' | 'pending';

// Red Noir: σχήμα + ένταση + ελληνική ετικέτα, ποτέ μόνο χρώμα. Κουκκίδα 8px.
const KINDS: Record<PillKind, { mark: React.ReactNode; text: string; markColor: string }> = {
  ok: {
    // Επαρκεί: γεμάτη γκρι κουκκίδα
    mark: <span className="diamond diamond-filled" />,
    markColor: 'var(--color-ok)',
    text: 'text-fg-2',
  },
  low: {
    // Λίγο έμεινε: κόκκινος δακτύλιος, ανοιχτό κείμενο
    mark: <span className="diamond" />,
    markColor: 'var(--color-danger)',
    text: 'text-warn',
  },
  out: {
    // Τελείωσε: γεμάτη κόκκινη κουκκίδα με απαλή λάμψη, κόκκινο κείμενο
    mark: <span className="diamond diamond-filled dot-glow" />,
    markColor: 'var(--color-danger)',
    text: 'text-danger',
  },
  pending: {
    // Σε παραγγελία: διακεκομμένος γκρι δακτύλιος, αχνό κείμενο
    mark: <span className="inline-block h-2 w-2 shrink-0 rounded-full border-[1.5px] border-dashed border-current" />,
    markColor: 'var(--color-fg-3)',
    text: 'text-fg-3',
  },
};

interface StatusPillProps {
  kind: PillKind;
  children: React.ReactNode;
  className?: string;
}

/** Σήμα + κείμενο, χωρίς περίγραμμα ή φόντο. */
export const StatusPill: React.FC<StatusPillProps> = ({ kind, children, className }) => {
  const { mark, text, markColor } = KINDS[kind];
  return (
    <span className={`inline-flex max-w-full items-center gap-2 text-[12px] font-medium ${text} ${className ?? ''}`}>
      <span className="inline-flex w-2 shrink-0 items-center justify-center" style={{ color: markColor }} aria-hidden="true">
        {mark}
      </span>
      <span className="truncate">{children}</span>
    </span>
  );
};
