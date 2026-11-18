/**
 * Πολιτική κωδικού του Firebase Auth (Console → Authentication → Password policy), ίδια με το functions/src/org-logic.ts
 * (το ελέγχει το tests/org.test.ts). «Κεφαλαίο» = μόνο λατινικό A–Z (όπως ο έλεγχος του SDK· τα ελληνικά κεφαλαία ΔΕΝ μετρούν).
 * Σύμβολα: η λίστα της τεκμηρίωσης του Firebase (28 χαρακτήρες)· κενό, ` = + - και ελληνικά ΔΕΝ μετρούν.
 */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const PASSWORD_SPECIAL_CHARACTERS = "^$*.[]{}()?\"!@#%&/\\,><':;|_~";

export const PASSWORD_REQUIREMENTS_MESSAGE = `Ο κωδικός θέλει ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} χαρακτήρες, τουλάχιστον ένα κεφαλαίο λατινικό γράμμα και ένα σύμβολο (π.χ. ! @ # ?)`;

export interface PasswordChecks {
  length: boolean;
  upper: boolean;
  special: boolean;
}

export const checkPassword = (value: string): PasswordChecks => {
  const chars = [...value];
  return {
    length: value.length >= MIN_PASSWORD_LENGTH && value.length <= MAX_PASSWORD_LENGTH,
    upper: chars.some((c) => c >= 'A' && c <= 'Z'),
    special: chars.some((c) => PASSWORD_SPECIAL_CHARACTERS.includes(c)),
  };
};

export const passwordProblem = (value: string): string | null => {
  const checks = checkPassword(value);
  return checks.length && checks.upper && checks.special ? null : PASSWORD_REQUIREMENTS_MESSAGE;
};
