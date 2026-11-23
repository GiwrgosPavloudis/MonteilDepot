import React from 'react';

interface LogoMarkProps {
  /** Πλάτος = ύψος σε px (32 desktop, 28 κινητό). */
  width?: number;
  className?: string;
}

/** Το μονόγραμμα Monteil Noir: διπλός δακτύλιος με Μ, σε χρυσό. Διακοσμητικό (aria-hidden)· το όνομα το λέει το Wordmark. */
export const LogoMark: React.FC<LogoMarkProps> = ({ width = 32, className }) => (
  <svg
    viewBox="0 0 100 100"
    width={width}
    height={width}
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
    className={className}
  >
    <circle cx="50" cy="50" r="47" fill="none" className="stroke-gold" strokeWidth="2.4" />
    <circle cx="50" cy="50" r="41" fill="none" className="stroke-gold" strokeWidth="1.2" />
    <path d="M27 69V31l11.5 22L50 31v38M50 31l23 38V31" fill="none" className="stroke-gold" strokeWidth="3.2" />
  </svg>
);

interface WordmarkProps {
  /** Μέγεθος γραμματοσειράς σε px (21 στην κεφαλίδα). */
  size?: number;
  className?: string;
}

/** «Monteil Depot» σε GFS Didot, χρώμα Papier. */
export const Wordmark: React.FC<WordmarkProps> = ({ size = 21, className }) => (
  <span
    className={`inline-block whitespace-nowrap font-serif leading-none text-fg ${className ?? ''}`}
    style={{ fontSize: size }}
  >
    Monteil Depot
  </span>
);
