import React from 'react';
import { Check, Clock } from 'lucide-react';

export type PillKind = 'low' | 'out' | 'ok' | 'pending';

// Κάθε κατάσταση έχει και δικό της σχήμα, όχι μόνο χρώμα.
const KINDS: Record<PillKind, { color: string; text: string; icon: React.ReactNode }> = {
  low: {
    color: 'var(--color-warn)',
    text: 'text-warn',
    icon: <Diamond filled={false} />,
  },
  out: {
    color: 'var(--color-danger)',
    text: 'text-danger',
    icon: <Diamond filled />,
  },
  ok: {
    color: 'var(--color-ok)',
    text: 'text-ok',
    icon: <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden="true" />,
  },
  pending: {
    color: 'var(--color-pending)',
    text: 'text-pending',
    icon: <Clock className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />,
  },
};

function Diamond({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden="true" focusable="false">
      <path
        d="M6 1.2 10.8 6 6 10.8 1.2 6Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface StatusPillProps {
  kind: PillKind;
  children: React.ReactNode;
  className?: string;
}

/** Border στο 32% του χρώματος, φόντο στο 7%, κείμενο στο 100%. */
export const StatusPill: React.FC<StatusPillProps> = ({ kind, children, className }) => {
  const { color, text, icon } = KINDS[kind];
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold ${className ?? ''}`}
      style={{
        color,
        borderColor: `color-mix(in srgb, ${color} 32%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${color} 7%, transparent)`,
      }}
    >
      {icon}
      <span className={`truncate ${text}`}>{children}</span>
    </span>
  );
};
