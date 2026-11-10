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
