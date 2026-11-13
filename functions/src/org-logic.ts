/**
 * Καθαρή λογική οργανισμών (χωρίς Firebase), ώστε να ελέγχεται απευθείας. Ο κωδικός οργανισμού
 * είναι το id του εγγράφου στο `orgCodes`: χωρίς τόνους, πεζά, χωρίς κενά.
 */
export const MAX_ORG_CODE_LENGTH = 40;

export const normalizeOrgCode = (value: unknown): string =>
  typeof value === 'string'
    ? value
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLocaleLowerCase('el')
        .replace(/ς/g, 'σ')
        .replace(/\s+/g, '')
        .slice(0, MAX_ORG_CODE_LENGTH)
    : '';

/** Γράμματα, αριθμοί και παύλα: ό,τι άλλο (π.χ. «/») δεν είναι έγκυρο id εγγράφου. */
export const isValidOrgCode = (code: string): boolean => /^[\p{L}\p{N}-]+$/u.test(code);

/**
 * Ο κωδικός νέου οργανισμού: τυχαίος, όχι από το όνομα. Πεζά λατινικά και ψηφία, χωρίς όσα μπερδεύονται
 * (0/o, 1/l/i): 31 χαρακτήρες. Με 8 θέσεις: 31^8 ≈ 8,5 × 10^11 συνδυασμοί. Είναι ήδη κανονικοποιημένος
 * (`normalizeOrgCode`), άρα είναι και το id του εγγράφου στο `orgCodes`.
 */
export const ORG_CODE_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
export const ORG_CODE_LENGTH = 8;

/** `random(n)` δίνει ακέραιο στο [0, n): στην κανονική χρήση το `crypto.randomInt` (create-org.ts). */
export const generateOrgCode = (random: (max: number) => number): string =>
  Array.from({ length: ORG_CODE_LENGTH }, () => ORG_CODE_ALPHABET[random(ORG_CODE_ALPHABET.length)]).join('');

/** Για εμφάνιση: δύο τετράδες («k7m2 p9xa»). Στη σύνδεση το κενό αγνοείται, άρα γράφεται και χωρίς αυτό. */
export const formatOrgCode = (code: string): string =>
  code.length === ORG_CODE_LENGTH ? `${code.slice(0, 4)} ${code.slice(4)}` : code;

export const MAX_ORG_NAME_LENGTH = 80;

export const MIN_PASSWORD_LENGTH = 8;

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
