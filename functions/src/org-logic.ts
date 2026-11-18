/**
 * Καθαρή λογική οργανισμών και χρηστών (χωρίς Firebase), ώστε να ελέγχεται απευθείας. Φορτώνεται και από τα scripts.
 */
export const MAX_ORG_NAME_LENGTH = 80;

export const MAX_LABEL_LENGTH = 40;

/** Το όνομα ενός χρήστη: ένα κενό ανάμεσα στις λέξεις, χωρίς κενά στις άκρες, έως MAX_LABEL_LENGTH χαρακτήρες. */
export const cleanLabel = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_LENGTH) : '';

/** «ΝΙΚΟΣ», «Νίκος» και «νικοσ» είναι το ίδιο όνομα (για να βρίσκονται τα scripts τον χρήστη). Ίδια λογική με το AuthContext. */
export const normalizeLabel = (label: string): string =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('el')
    .replace(/ς/g, 'σ')
    .replace(/\s+/g, ' ')
    .trim();

export const MIN_PASSWORD_LENGTH = 8;
/** Μέγιστος κωδικός: ίδιος σε callables, script και client. */
export const MAX_PASSWORD_LENGTH = 128;

/**
 * Σύμβολα που μετρούν ως «non-alphanumeric» στην πολιτική κωδικού του Firebase Auth (η λίστα της τεκμηρίωσης,
 * https://firebase.google.com/docs/auth/web/password-auth): ^ $ * . [ ] { } ( ) ? " ! @ # % & / \ , > < ' : ; | _ ~
 * Κενό, ελληνικά, emoji, ` = + - ΔΕΝ μετρούν. «Κεφαλαίο» = μόνο λατινικό A–Z (όπως ο έλεγχος του SDK, `'A' <= c <= 'Z'`):
 * τα ελληνικά κεφαλαία ΔΕΝ μετρούν. Ίδιος ορισμός στο src/lib/password.ts (το ελέγχει το test).
 */
export const PASSWORD_SPECIAL_CHARACTERS = "^$*.[]{}()?\"!@#%&/\\,><':;|_~";

export const PASSWORD_REQUIREMENTS_MESSAGE = `Ο κωδικός θέλει ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} χαρακτήρες, τουλάχιστον ένα κεφαλαίο λατινικό γράμμα και ένα σύμβολο (π.χ. ! @ # ?)`;

/** Μήνυμα σφάλματος αν ο κωδικός δεν πληροί την πολιτική (μήκος, κεφαλαίο A–Z, σύμβολο), αλλιώς null. */
export const passwordProblem = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD_LENGTH || value.length > MAX_PASSWORD_LENGTH) {
    return PASSWORD_REQUIREMENTS_MESSAGE;
  }
  const chars = [...value];
  const hasUpper = chars.some((c) => c >= 'A' && c <= 'Z');
  const hasSpecial = chars.some((c) => PASSWORD_SPECIAL_CHARACTERS.includes(c));
  return hasUpper && hasSpecial ? null : PASSWORD_REQUIREMENTS_MESSAGE;
};

/** Email σε πεζά, χωρίς κενά στις άκρες· null αν δεν είναι έγκυρο. Ίδιος έλεγχος σε callables και script. */
export const normalizeEmail = (value: unknown): string | null => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
};

/** Id οργανισμού από το token: ένα τμήμα διαδρομής, ώστε να μη δείχνει ποτέ έξω από το `organizations/{id}`. */
export const isValidOrgId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id) && !/^__.*__$/.test(id);

/**
 * Πόσο παλιό γεγονός δέχονται τα triggers. Μετρά **μόνο** το `event.time` του trigger (η ώρα που η εγγραφή έφτασε
 * στον server, ίδια σε κάθε επανάληψη), σε σχέση με την ώρα που τρέχει η function. Ποτέ πεδίο του εγγράφου
 * (`timestamp`, `checkoutAt`): μια συσκευή χωρίς δίκτυο μπορεί να το έχει γράψει ώρες πριν συγχρονιστεί, και η
 * κίνηση ή η υποβολή της πρέπει να μετρηθεί κανονικά.
 */
export const MAX_EVENT_AGE_MS = 5 * 60_000;

/** Ενεργός οργανισμός: χωρίς πεδίο `active` μετρά ως ενεργός (όπως στη σύνδεση). */
export const isActiveOrg = (data: { active?: unknown } | undefined): boolean => data !== undefined && data.active !== false;

export type EachResult<T> = { id: string; ok: true; value: T } | { id: string; ok: false; error: string };

/** Τρέχει το `run` για κάθε id, ένα-ένα. Ένα σφάλμα καταγράφεται και δεν σταματά τα υπόλοιπα. */
export const runEach = async <T>(ids: string[], run: (id: string) => Promise<T>): Promise<Array<EachResult<T>>> => {
  const results: Array<EachResult<T>> = [];
  for (const id of ids) {
    try {
      results.push({ id, ok: true, value: await run(id) });
    } catch (err) {
      results.push({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
};

/** Αν ένα γεγονός με αυτό το `event.time` (ms) είναι πρόσφατο τη στιγμή `nowMs`. Χωρίς έγκυρη ώρα: όχι. */
export const isFreshEvent = (eventMs: number | null, nowMs: number): boolean =>
  eventMs !== null && Number.isFinite(eventMs) && nowMs - eventMs <= MAX_EVENT_AGE_MS && eventMs - nowMs <= MAX_EVENT_AGE_MS;
