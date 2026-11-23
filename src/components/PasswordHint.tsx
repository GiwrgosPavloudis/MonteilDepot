import clsx from 'clsx';

import { checkPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../lib/password';

/** Ζωντανή υπόδειξη της πολιτικής κωδικού κάτω από το πεδίο: κάθε απαίτηση παίρνει το accent όταν πληρούται. */
export const PasswordHint: React.FC<{ value: string; id?: string }> = ({ value, id }) => {
  const checks = checkPassword(value);
  const items: Array<[boolean, string]> = [
    [checks.length, `${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} χαρακτήρες`],
    [checks.upper, 'ένα κεφαλαίο λατινικό γράμμα (A–Z)'],
    [checks.special, 'ένα σύμβολο (π.χ. ! @ # ?)'],
  ];
  return (
    <ul id={id} className="mt-1 space-y-0.5 text-[11px]" aria-live="polite">
      {items.map(([ok, label]) => (
        <li key={label} className={clsx(ok ? 'text-accent' : 'text-fg-3')}>
          {ok ? '✓' : '○'} {label}
        </li>
      ))}
    </ul>
  );
};
