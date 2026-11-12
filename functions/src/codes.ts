/**
 * Ονόματα χρηστών, 4ψήφιοι κωδικοί και το hash τους: ίδια για τη σύνδεση (index.ts) και για τη δημιουργία
 * οργανισμού (create-org.ts, που τη χρησιμοποιούν το script και τα σενάρια browser). Χωρίς σχετικά imports, ώστε
 * να φορτώνεται και απευθείας από το Node.
 */
import { createHash, randomBytes, randomInt, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

export const CODE_LENGTH = 4;
export const MAX_LABEL_LENGTH = 40;

export const cleanCode = (value: unknown) => (typeof value === 'string' ? value.replace(/\D/g, '') : '');

export const cleanLabel = (value: unknown) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_LENGTH) : '';

// «ΝΙΚΟΣ», «Νίκος» και «νικοσ» είναι το ίδιο όνομα. Ίδια λογική με το AuthContext.
export const normalizeLabel = (label: string) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('el')
    .replace(/ς/g, 'σ')
    .replace(/\s+/g, ' ')
    .trim();

/** Το id του εγγράφου στο `nameIndex`: ένα όνομα ανά οργανισμό, χωρίς να φαίνεται το ίδιο το όνομα. */
export const nameKey = (label: string) => createHash('sha256').update(normalizeLabel(label)).digest('hex');

/**
 * Το id του μετρητή αποτυχιών ανά οργανισμό στο `loginAttempts`: hash του κωδικού που γράφτηκε (ήδη
 * κανονικοποιημένου), ώστε άγνωστος και υπαρκτός οργανισμός να περνούν από τον ίδιο δρόμο. Το χρησιμοποιούν η
 * σύνδεση και η διαγραφή οργανισμού.
 */
export const orgAttemptKey = (orgCode: string) => `org_${createHash('sha256').update(orgCode).digest('hex').slice(0, 32)}`;

// ── Hash κωδικών ──────────────────────────────────────────────────────────────
// scrypt (N=2^14, r=8, p=1, 32 bytes) με 16 τυχαία bytes salt ανά χρήστη. Με 4 ψηφία ένα hash
// δεν αντέχει σε όποιον κλέψει ολόκληρη τη βάση· ο σκοπός είναι να μη βλέπει κανείς τους
// κωδικούς (Διαχειριστής, κονσόλα, backups). Τις επιθέσεις απ' έξω τις κόβει το rate limit.
export const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
export const HASH_BYTES = 32;

export const hashCode = async (code: string) => {
  const salt = randomBytes(16);
  const hash = await scryptAsync(code, salt, HASH_BYTES);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
};

/** Τυχαίος 4ψήφιος, με κρυπτογραφικά ασφαλή τυχαιότητα (κάθε ένας από τους 10.000 εξίσου πιθανός). */
export const randomPin = () => String(randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');
