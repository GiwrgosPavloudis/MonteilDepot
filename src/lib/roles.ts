import type { Role } from '../types';

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Διαχειριστής',
  worker: 'Εργάτης',
};

/** Άγνωστος ή κενός ρόλος = Εργάτης (τα λιγότερα δικαιώματα). Ίδια λογική με τον server. */
export const parseRole = (value: unknown): Role => (value === 'admin' ? 'admin' : 'worker');
