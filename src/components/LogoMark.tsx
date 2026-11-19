import React from 'react';

interface LogoMarkProps {
  /** Πλάτος σε px· το ύψος είναι πλάτος × 1.28. */
  width?: number;
  className?: string;
}

/** Το σήμα: αψίδα με Μ σε μορφή δίφυλλης πόρτας. Διακοσμητικό (aria-hidden)· το όνομα το λέει το Wordmark. */
export const LogoMark: React.FC<LogoMarkProps> = ({ width = 26, className }) => (
  <svg
    viewBox="0 0 100 128"
    width={width}
    height={Math.round(width * 1.28)}
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
    className={className}
  >
    <path d="M6 124 V50 A44 44 0 0 1 94 50 V124 Z" fill="#F3ECE0" />
    <path d="M30 124 V64 L50 90 L70 64 V124" fill="none" stroke="#7A2334" strokeWidth="9" strokeLinejoin="miter" />
    <circle cx="50" cy="30" r="7" fill="#C9A06A" />
  </svg>
);

interface WordmarkProps {
  /** Μέγεθος γραμματοσειράς σε px (28 desktop, 23 κινητό). */
  size?: number;
  className?: string;
}

/** «Monteil» σε κρεμ, «Depot» σε χρυσό — ΙΔΙΟ μέγεθος, ποτέ μικρά κεφαλαία. */
export const Wordmark: React.FC<WordmarkProps> = ({ size = 28, className }) => (
  <span
    className={`inline-flex items-baseline whitespace-nowrap font-serif font-semibold leading-none ${className ?? ''}`}
    style={{ fontSize: size, gap: 9 }}
  >
    <span className="text-fg">Monteil</span>
    <span className="text-gold">Depot</span>
  </span>
);
