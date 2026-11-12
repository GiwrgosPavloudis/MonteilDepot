/**
 * Δημιουργία οργανισμού με τον πρώτο του Διαχειριστή. Είναι η μόνη λογική που στήνει οργανισμούς: τη
 * χρησιμοποιούν το script `create-organization` και τα σενάρια browser (tests/e2e/orgs.mjs). Η εφαρμογή δεν έχει
 * δημόσια εγγραφή.
 *
 * Φορτώνεται και απευθείας από το Node (χωρίς build), γι' αυτό τα σχετικά imports έχουν κατάληξη `.ts` και από
 * το firebase-admin παίρνει μόνο τύπους: τη βάση και το Auth τα δίνει ο καλών.
 *
 * Όλα ή τίποτα:
 *   1. Ο χρήστης Auth του Διαχειριστή, με claim `orgId`. Το Auth δεν μπαίνει σε transaction της Firestore.
 *   2. Ένα transaction με `create` για `organizations/{orgId}`, `orgCodes/{κωδικός}` και, μέσα στον οργανισμό,
 *      `accessCodes/{uid}` και `nameIndex/{όνομα}`. Αποτυγχάνει ολόκληρο αν υπάρχει έστω και ένα από αυτά.
 *   Αν αποτύχει το 2 (ή το claim), ο χρήστης Auth σβήνεται. Αν η διεργασία κοπεί ανάμεσα στο 1 και το 2, μένει
 *   μόνο ένας χρήστης Auth χωρίς έγγραφο κωδικού: δεν μπορεί να συνδεθεί ούτε να διαβάσει τίποτα (rules).
 */
import { randomInt } from 'node:crypto';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';

import { cleanLabel, hashCode, nameKey, randomPin } from './codes.ts';
import { generateOrgCode, isValidOrgCode, isValidOrgId, MAX_ORG_NAME_LENGTH, normalizeOrgCode } from './org-logic.ts';
import { globalDocPath, orgDocPath } from './paths.ts';

export interface Target {
  db: Firestore;
  auth: Auth;
}

export interface NewOrganization {
  /** Το όνομα του οργανισμού, π.χ. «Καθαρότητα ΑΕ». */
  name: string;
  /** Το όνομα του πρώτου Διαχειριστή, όπως θα το γράφει στη σύνδεση. */
  adminLabel: string;
}

/**
 * Σταθερά id, κωδικός και 4ψήφιο: μόνο για τα σενάρια browser, που χρειάζονται γνωστές τιμές. Το script δεν τα
 * δέχεται: εκεί παράγονται πάντα τυχαία.
 */
export interface Fixed {
  orgId?: string;
  orgCode?: string;
  pin?: string;
}

export interface Write {
  path: string;
  data: Record<string, unknown>;
}

export interface OrganizationPlan {
  orgId: string;
  orgCode: string;
  name: string;
  adminUid: string;
  adminLabel: string;
  /** Ο 4ψήφιος του Διαχειριστή, σε καθαρό κείμενο μόνο εδώ: στη βάση πηγαίνει μόνο το hash. */
  pin: string;
  writes: Write[];
}

// Ίδιο αλφάβητο με τα αυτόματα id της Firestore.
const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const randomId = () => Array.from({ length: 20 }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join('');

/** Νέος κωδικός οργανισμού (κρυπτογραφικά ασφαλής τυχαιότητα). */
export const newOrgCode = () => generateOrgCode(randomInt);

const MAX_CODE_ATTEMPTS = 5;

class CodeTaken extends Error {}

/** Οι τέσσερις εγγραφές. Όλες οι διαδρομές έρχονται από το paths.ts (το ελέγχει το tests/paths.test.ts). */
const organizationWrites = (
  plan: Omit<OrganizationPlan, 'writes' | 'pin'>,
  secret: { salt: string; hash: string },
  createdAt: number
): Write[] => [
  { path: globalDocPath('organizations', plan.orgId), data: { name: plan.name, code: plan.orgCode, active: true, createdAt } },
  { path: globalDocPath('orgCodes', plan.orgCode), data: { orgId: plan.orgId } },
  {
    path: orgDocPath(plan.orgId, 'accessCodes', plan.adminUid),
    data: { label: plan.adminLabel, role: 'admin', createdAt, orgId: plan.orgId },
  },
  { path: orgDocPath(plan.orgId, 'nameIndex', nameKey(plan.adminLabel)), data: { codeId: plan.adminUid, ...secret } },
];

/** Ελέγχει τα στοιχεία και ετοιμάζει ό,τι θα γραφτεί, χωρίς να αγγίξει βάση ή Auth (και για το `--dry-run`). */
export const planOrganization = async (input: NewOrganization, fixed: Fixed = {}): Promise<OrganizationPlan> => {
  const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > MAX_ORG_NAME_LENGTH) {
    throw new Error(`Το όνομα του οργανισμού χρειάζεται 1 έως ${MAX_ORG_NAME_LENGTH} χαρακτήρες.`);
  }
  const adminLabel = cleanLabel(input.adminLabel);
  if (!adminLabel) throw new Error('Λείπει το όνομα του Διαχειριστή.');

  const orgId = fixed.orgId ?? randomId();
  if (!isValidOrgId(orgId)) throw new Error(`Άκυρο id οργανισμού: «${orgId}»`);
  const orgCode = fixed.orgCode !== undefined ? normalizeOrgCode(fixed.orgCode) : newOrgCode();
  if (!isValidOrgCode(orgCode)) throw new Error(`Άκυρος κωδικός οργανισμού: «${orgCode}»`);
  const pin = fixed.pin ?? randomPin();
  if (!/^\d{4}$/.test(pin)) throw new Error('Ο κωδικός του Διαχειριστή πρέπει να έχει 4 ψηφία.');

  const base = { orgId, orgCode, name, adminUid: randomId(), adminLabel };
  return { ...base, pin, writes: organizationWrites(base, await hashCode(pin), Date.now()) };
};

/**
 * Γράφει τον οργανισμό (όλα ή τίποτα, βλ. πάνω). Αν ο τυχαίος κωδικός υπάρχει ήδη, δοκιμάζει νέο. Επιστρέφει
 * τον κωδικό οργανισμού και τον 4ψήφιο: ο καλών τους δείχνει μία φορά και δεν τους αποθηκεύει πουθενά.
 */
export const createOrganization = async (target: Target, input: NewOrganization, fixed: Fixed = {}): Promise<OrganizationPlan> => {
  const plan = await planOrganization(input, fixed);
  const { db, auth } = target;

  await auth.createUser({ uid: plan.adminUid });
  try {
    await auth.setCustomUserClaims(plan.adminUid, { orgId: plan.orgId });
    for (let attempt = 1; ; attempt += 1) {
      try {
        await db.runTransaction(async (tx) => {
          const taken = await tx.get(db.doc(globalDocPath('orgCodes', plan.orgCode)));
          if (taken.exists) throw new CodeTaken();
          for (const write of plan.writes) tx.create(db.doc(write.path), write.data);
        });
        return plan;
      } catch (err) {
        if (!(err instanceof CodeTaken)) throw err;
        if (fixed.orgCode !== undefined) throw new Error(`Ο κωδικός οργανισμού «${plan.orgCode}» υπάρχει ήδη.`);
        if (attempt >= MAX_CODE_ATTEMPTS) throw new Error('Δεν βρέθηκε ελεύθερος κωδικός οργανισμού.');
        plan.orgCode = newOrgCode();
        plan.writes[0].data.code = plan.orgCode;
        plan.writes[1].path = globalDocPath('orgCodes', plan.orgCode);
      }
    }
  } catch (err) {
    // Τίποτα δεν γράφτηκε στη Firestore (το transaction είναι όλα ή τίποτα): σβήνεται και ο χρήστης Auth.
    await auth.deleteUser(plan.adminUid).catch((cleanup: unknown) => {
      throw new Error(`${err instanceof Error ? err.message : String(err)} — και δεν σβήστηκε ο χρήστης Auth ${plan.adminUid}: ${String(cleanup)}`);
    });
    throw err;
  }
};
