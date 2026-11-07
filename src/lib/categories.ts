/** Οι κατηγορίες που προτείνονται με αυτή τη σειρά, όταν υπάρχουν. */
export const DEFAULT_CATEGORIES = [
  'Υγρά',
  'Γάντια',
  'Σκούπες & σφουγγαρίστρες',
  'Αναλώσιμα',
  'Εξοπλισμός',
  'Άλλο',
];

export const DEFAULT_UNITS = ['τεμ.', 'λίτρα', 'πακέτο', 'κιβώτιο'];

/**
 * Σταθερή σειρά κατηγοριών: πρώτα οι γνωστές με τη συνηθισμένη τους σειρά,
 * μετά όσες προκύπτουν από τα είδη, αλφαβητικά.
 */
export const sortCategories = (values: Array<string | null | undefined>): string[] => {
  // Ανθεκτικό σε ελλιπή δεδομένα: ένα είδος χωρίς κατηγορία δεν πρέπει να ρίχνει την εφαρμογή.
  const unique = Array.from(
    new Set(values.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean))
  );
  const known = DEFAULT_CATEGORIES.filter((category) => unique.includes(category));
  const custom = unique
    .filter((category) => !DEFAULT_CATEGORIES.includes(category))
    .sort((a, b) => a.localeCompare(b, 'el'));

  return [...known, ...custom];
};
