/**
 * Δημιουργία οργανισμού με τον πρώτο του Διαχειριστή. Είναι η μόνη λογική που στήνει οργανισμούς: τη
 * χρησιμοποιούν το script `create-organization` και τα σενάρια browser (tests/e2e/orgs.mjs). Η εφαρμογή δεν έχει
 * δημόσια εγγραφή.
 *
 * Φορτώνεται και απευθείας από το Node (χωρίς build), γι' αυτό τα σχετικά imports έχουν κατάληξη `.ts` και από
 * το firebase-admin παίρνει μόνο τύπους: τη βάση και το Auth τα δίνει ο καλών.
 *
 * Ο Διαχειριστής μπαίνει με email + κωδικό (Firebase Auth). Δεν γράφονται πια `orgCodes` ούτε `nameIndex`, και
 * κανένας κωδικός δεν περνά από hash δικό μας: τον κρατά μόνο το Auth.
 *
 * Όλα ή τίποτα:
 *   1. Ο χρήστης Auth του Διαχειριστή (email, κωδικός, displayName), με claim `orgId`. Το Auth δεν μπαίνει σε
 *      transaction της Firestore.
 *   2. Ένα transaction με `create` για `organizations/{orgId}` και, μέσα στον οργανισμό, `accessCodes/{uid}`.
 *   Αν αποτύχει το 2 (ή το claim), ο χρήστης Auth σβήνεται. Αν η διεργασία κοπεί ανάμεσα στο 1 και το 2, μένει
 *   μόνο ένας χρήστης Auth χωρίς έγγραφο: δεν μπορεί να διαβάσει τίποτα (rules).
 */
import { randomInt } from 'node:crypto';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';

import { cleanLabel, isValidOrgId, MAX_ORG_NAME_LENGTH, MIN_PASSWORD_LENGTH, normalizeEmail } from './org-logic.ts';
import { globalDocPath, orgDocPath } from './paths.ts';

export interface Target {
  db: Firestore;
  auth: Auth;
}

export interface NewOrganization {
  /** Το όνομα του οργανισμού, π.χ. «Καθαρότητα ΑΕ». */
  name: string;
  /** Το όνομα του πρώτου Διαχειριστή (displayName και label). */
  adminLabel: string;
  adminEmail: string;
  /** Σε καθαρό κείμενο μόνο εδώ, μέχρι το `createUser`: ούτε στη βάση ούτε σε plan. */
  adminPassword: string;
}

/** Σταθερό id: μόνο για τα σενάρια browser, που χρειάζονται γνωστές τιμές. Το script παράγει πάντα τυχαίο. */
export interface Fixed {
  orgId?: string;
}

export interface Write {
  path: string;
  data: Record<string, unknown>;
}

/** Ό,τι θα γραφτεί, χωρίς τον κωδικό και χωρίς το uid (το δίνει το Auth κατά τη δημιουργία). */
export interface OrganizationPlan {
  orgId: string;
  name: string;
  adminLabel: string;
  adminEmail: string;
  /** Οι εγγραφές με `{uid}` στη θέση του id του Διαχειριστή (για το `--dry-run`). */
  writes: Write[];
}

export interface CreatedOrganization extends OrganizationPlan {
  adminUid: string;
}

// Ίδιο αλφάβητο με τα αυτόματα id της Firestore.
const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** Νέο id οργανισμού (20 τυχαίοι χαρακτήρες). Το χρησιμοποιεί και η έγκριση αίτησης (approve-signup.ts). */
export const newOrgId = () => Array.from({ length: 20 }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join('');

/**
 * Οι δύο εγγραφές (ο οργανισμός και ο πρώτος Διαχειριστής μέσα του). Όλες οι διαδρομές έρχονται από το paths.ts (το
 * ελέγχει το tests/paths.test.ts). Τις χρησιμοποιεί και η έγκριση αίτησης: ίδιο σχήμα, μία μόνο πηγή.
 */
export const organizationWrites = (plan: Omit<OrganizationPlan, 'writes'>, uid: string, createdAt: number): Write[] => [
  { path: globalDocPath('organizations', plan.orgId), data: { name: plan.name, active: true, createdAt } },
  {
    path: orgDocPath(plan.orgId, 'accessCodes', uid),
    data: { label: plan.adminLabel, email: plan.adminEmail, role: 'admin', createdAt, orgId: plan.orgId },
  },
];

/** Ελέγχει τα στοιχεία και ετοιμάζει ό,τι θα γραφτεί, χωρίς να αγγίξει βάση ή Auth (και για το `--dry-run`). */
export const planOrganization = (input: Omit<NewOrganization, 'adminPassword'> & { adminPassword?: string }, fixed: Fixed = {}): OrganizationPlan => {
  const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > MAX_ORG_NAME_LENGTH) {
    throw new Error(`Το όνομα του οργανισμού χρειάζεται 1 έως ${MAX_ORG_NAME_LENGTH} χαρακτήρες.`);
  }
  const adminLabel = cleanLabel(input.adminLabel);
  if (!adminLabel) throw new Error('Λείπει το όνομα του Διαχειριστή.');
  const adminEmail = normalizeEmail(input.adminEmail);
  if (!adminEmail) throw new Error('Το email του Διαχειριστή δεν είναι έγκυρο.');
  if (input.adminPassword !== undefined && (typeof input.adminPassword !== 'string' || input.adminPassword.length < MIN_PASSWORD_LENGTH)) {
    throw new Error(`Ο κωδικός του Διαχειριστή χρειάζεται τουλάχιστον ${MIN_PASSWORD_LENGTH} χαρακτήρες.`);
  }

  const orgId = fixed.orgId ?? newOrgId();
  if (!isValidOrgId(orgId)) throw new Error(`Άκυρο id οργανισμού: «${orgId}»`);

  const base = { orgId, name, adminLabel, adminEmail };
  return { ...base, writes: organizationWrites(base, '{uid}', Date.now()) };
};

/**
 * Γράφει τον οργανισμό (όλα ή τίποτα, βλ. πάνω). Επιστρέφει το σχέδιο και το uid του Διαχειριστή· ο κωδικός του
 * δεν επιστρέφεται ούτε γράφεται πουθενά.
 */
export const createOrganization = async (target: Target, input: NewOrganization, fixed: Fixed = {}): Promise<CreatedOrganization> => {
  const plan = planOrganization(input, fixed);
  const { db, auth } = target;
  if (typeof input.adminPassword !== 'string') throw new Error('Λείπει ο κωδικός του Διαχειριστή.');

  const { uid } = await auth.createUser({ email: plan.adminEmail, password: input.adminPassword, displayName: plan.adminLabel });
  try {
    // Ίδια μορφή claims με το createAccessCode: μόνο ο οργανισμός.
    await auth.setCustomUserClaims(uid, { orgId: plan.orgId });
    const writes = organizationWrites(plan, uid, Date.now());
    await db.runTransaction(async (tx) => {
      for (const write of writes) tx.create(db.doc(write.path), write.data);
    });
    return { ...plan, adminUid: uid, writes };
  } catch (err) {
    // Τίποτα δεν γράφτηκε στη Firestore (το transaction είναι όλα ή τίποτα): σβήνεται και ο χρήστης Auth.
    await auth.deleteUser(uid).catch((cleanup: unknown) => {
      throw new Error(`${err instanceof Error ? err.message : String(err)} — και δεν σβήστηκε ο χρήστης Auth ${uid}: ${String(cleanup)}`);
    });
    throw err;
  }
};
