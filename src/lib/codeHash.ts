/**
 * Hash κωδικών για το local mode (χωρίς Firebase): PBKDF2-SHA256 με τυχαίο salt ανά χρήστη,
 * μέσω WebCrypto. Με Firebase το hash γίνεται στον server (scrypt, functions/src/index.ts) και ο
 * client δεν βλέπει ποτέ ούτε το hash.
 */
const ITERATIONS = 100_000;

const toHex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

const fromHex = (hex: string) => new Uint8Array((hex.match(/.{2}/g) ?? []).map((b) => parseInt(b, 16)));

const derive = async (code: string, salt: Uint8Array<ArrayBuffer>) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256));
};

export interface CodeSecret {
  salt: string;
  hash: string;
}

export const hashCode = async (code: string): Promise<CodeSecret> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: toHex(salt), hash: await derive(code, salt) };
};

/** Σύγκριση χωρίς πρόωρη έξοδο (ίδιος χρόνος για κάθε θέση). */
export const verifyCode = async (code: string, secret: CodeSecret): Promise<boolean> => {
  const actual = await derive(code, fromHex(secret.salt));
  if (actual.length !== secret.hash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) diff |= actual.charCodeAt(i) ^ secret.hash.charCodeAt(i);
  return diff === 0;
};
