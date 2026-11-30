import React from 'react';

interface LogoMarkProps {
  /** Πλάτος = ύψος σε px (32 desktop, 28 κινητό). */
  width?: number;
  className?: string;
}

/** Το σήμα Red Noir: κόκκινος ρόμβος με στρογγυλεμένες γωνίες. Διακοσμητικό (aria-hidden)· το όνομα το λέει το Wordmark. */
export const LogoMark: React.FC<LogoMarkProps> = ({ width = 32, className }) => (
  <svg
    viewBox="0 0 32 32"
    width={width}
    height={width}
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
    className={className}
  >
    <path d="M16 3.5 28.5 16 16 28.5 3.5 16Z" className="fill-accent stroke-accent" strokeWidth="3" strokeLinejoin="round" />
    <path d="M16 10.5 21.5 16 16 21.5 10.5 16Z" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.2" strokeLinejoin="round" />
  </svg>
);

interface WordmarkProps {
  /** Μέγεθος γραμματοσειράς σε px (21 στην κεφαλίδα). */
  size?: number;
  className?: string;
}

/** «MonteilDepot» σε Manrope 700, λευκό. */
export const Wordmark: React.FC<WordmarkProps> = ({ size = 21, className }) => (
  <span
    className={`inline-block whitespace-nowrap font-serif font-bold tracking-[-0.04em] leading-none text-fg ${className ?? ''}`}
    style={{ fontSize: size }}
  >
    MonteilDepot
  </span>
);
