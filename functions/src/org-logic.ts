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

/** Id οργανισμού από το token: ένα τμήμα διαδρομής, ώστε να μη δείχνει ποτέ έξω από το `organizations/{id}`. */
export const isValidOrgId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id) && !/^__.*__$/.test(id);

/**
 * Πόσο παλιό γεγονός δέχονται τα triggers. Η μεταφορά δεδομένων (βήμα 8) αντιγράφει παλιές κινήσεις
 * και εργασίες: δεν πρέπει να στείλουν ειδοποιήσεις ούτε να μετρηθούν δεύτερη φορά. Οι εγγραφές της
 * εφαρμογής έχουν πάντα ώρα server τη στιγμή που φτάνουν (και μετά από ώρες χωρίς σύνδεση).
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

/** Αν ένα γεγονός με αυτή την ώρα server είναι πρόσφατο. Χωρίς ώρα: όχι (δεν το έγραψε η εφαρμογή). */
export const isFreshEvent = (eventMs: number | null, nowMs: number): boolean =>
  eventMs !== null && Number.isFinite(eventMs) && nowMs - eventMs <= MAX_EVENT_AGE_MS && eventMs - nowMs <= MAX_EVENT_AGE_MS;
