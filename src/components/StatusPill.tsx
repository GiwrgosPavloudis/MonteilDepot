import React from 'react';

export type PillKind = 'low' | 'out' | 'ok' | 'pending';

// Κάθε κατάσταση έχει δικό της σχήμα: ρόμβος 6px (τετράγωνο με rotate 45deg) ή κύκλος 7px. Χωρίς χρωματιστά φόντα.
const KINDS: Record<PillKind, { mark: React.ReactNode; text: string; markColor: string }> = {
  ok: {
    // Επαρκεί: ρόμβος με περίγραμμα --text-3, κείμενο --text-3
    mark: <span className="diamond" />,
    markColor: 'var(--color-fg-3)',
    text: 'text-fg-3',
  },
  low: {
    // Λίγο έμεινε: ρόμβος cognac-light, κείμενο --low
    mark: <span className="diamond" />,
    markColor: 'var(--color-accent)',
    text: 'text-warn',
  },
  out: {
    // Τελείωσε: γεμάτος ρόμβος --text, κείμενο --text
    mark: <span className="diamond diamond-filled" />,
    markColor: 'var(--color-fg)',
    text: 'text-fg',
  },
  pending: {
    // Αναμένεται παραλαβή: κύκλος 7px με περίγραμμα --text-2
    mark: <span className="inline-block h-[7px] w-[7px] shrink-0 rounded-full border border-current" />,
    markColor: 'var(--color-fg-2)',
    text: 'text-fg-2',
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
