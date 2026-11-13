/**
 * Καθαρισμός υπολειμμάτων της παλιάς σύνδεσης (κωδικός οργανισμού + όνομα + 4ψήφιο) από μια βάση που τη χρησιμοποιούσε:
 *   - `orgCodes/*` και `loginAttempts/*` (global)·
 *   - `organizations/{id}/nameIndex/*` (hash των 4ψήφιων) σε κάθε οργανισμό·
 *   - το πεδίο `code` του εγγράφου `organizations/{id}`.
 * Τίποτα άλλο δεν σβήνεται: ούτε χρήστες Auth ούτε δεδομένα οργανισμών. Ο κώδικας της εφαρμογής δεν διαβάζει πια αυτά τα
 * δεδομένα, και τα rules τα αρνούνται (δεν έχουν match). Το χρησιμοποιεί το script `cleanup-legacy`.
 *
 * Idempotent: σε βάση χωρίς υπολείμματα δεν κάνει τίποτα. Διατρέχει έναν-έναν τους οργανισμούς (καμία αναζήτηση σε όλη τη βάση).
 *
 * Φορτώνεται και απευθείας από το Node (χωρίς build), γι' αυτό τα σχετικά imports έχουν κατάληξη `.ts` και από το
 * firebase-admin παίρνει μόνο τύπους: τη βάση και την τιμή «σβήσε το πεδίο» τα δίνει ο καλών.
 */
import type { Firestore } from 'firebase-admin/firestore';

import {
  LEGACY_GLOBAL_COLLECTIONS,
  LEGACY_ORG_COLLECTIONS,
  globalCollectionPath,
  globalDocPath,
  legacyGlobalCollectionPath,
  legacyOrgCollectionPath,
  orgCollectionPath,
} from './paths.ts';

export interface LegacyTarget {
  db: Firestore;
  /** `FieldValue.delete()` του firebase-admin. */
  deleteField: () => unknown;
}

export interface LegacyOrgPlan {
  orgId: string;
  name: string;
  /** Πόσα έγγραφα `nameIndex` έχει ο οργανισμός. */
  nameIndex: number;
  /** Αν το έγγραφο του οργανισμού έχει ακόμη το πεδίο `code`. */
  hasCode: boolean;
  /** Τα ονόματα των χρηστών χωρίς email στο έγγραφό τους: δεν μπορούν να συνδεθούν (βλ. migrate-emails). */
  usersWithoutEmail: string[];
}

export interface LegacyPlan {
  /** Ανά global συλλογή, πόσα έγγραφα έχει. */
  global: Record<string, number>;
  orgs: LegacyOrgPlan[];
  /** Πόσα έγγραφα θα σβηστούν και πόσα πεδία `code`. */
  documents: number;
  codeFields: number;
  /** Ο οργανισμός και το όνομα κάθε χρήστη χωρίς email (για προειδοποίηση, δεν σβήνονται). */
  usersWithoutEmail: Array<{ orgId: string; label: string }>;
}

const hasEmail = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';

/** Τι υπάρχει, χωρίς να γράψει τίποτα (και για το `--dry-run`). */
export const planLegacyCleanup = async (db: Firestore): Promise<LegacyPlan> => {
  const global: Record<string, number> = {};
  for (const name of LEGACY_GLOBAL_COLLECTIONS) {
    global[name] = (await db.collection(legacyGlobalCollectionPath(name)).listDocuments()).length;
  }

  const orgs: LegacyOrgPlan[] = [];
  for (const orgRef of await db.collection(globalCollectionPath('organizations')).listDocuments()) {
    const snap = await orgRef.get();
    let nameIndex = 0;
    for (const name of LEGACY_ORG_COLLECTIONS) {
      nameIndex += (await db.collection(legacyOrgCollectionPath(orgRef.id, name)).listDocuments()).length;
    }
    const users = await db.collection(orgCollectionPath(orgRef.id, 'accessCodes')).get();
    orgs.push({
      orgId: orgRef.id,
      name: String(snap.get('name') ?? ''),
      nameIndex,
      hasCode: snap.exists && snap.get('code') !== undefined,
      usersWithoutEmail: users.docs.filter((doc) => !hasEmail(doc.get('email'))).map((doc) => String(doc.get('label') ?? doc.id)),
    });
  }

  return {
    global,
    orgs,
    documents: Object.values(global).reduce((sum, count) => sum + count, 0) + orgs.reduce((sum, org) => sum + org.nameIndex, 0),
    codeFields: orgs.filter((org) => org.hasCode).length,
    usersWithoutEmail: orgs.flatMap((org) => org.usersWithoutEmail.map((label) => ({ orgId: org.orgId, label }))),
  };
};

export const isClean = (plan: LegacyPlan): boolean => plan.documents === 0 && plan.codeFields === 0;

export interface LegacyResult {
  documents: number;
  codeFields: number;
}

/** Σβήνει τα υπολείμματα και στο τέλος ξαναμετρά: αν έμεινε κάτι, πετά σφάλμα (ξανατρέξιμο συνεχίζει). */
export const cleanupLegacy = async (target: LegacyTarget, log: (line: string) => void = () => {}): Promise<LegacyResult> => {
  const { db, deleteField } = target;
  const plan = await planLegacyCleanup(db);

  const writer = db.bulkWriter();
  const failures: string[] = [];
  writer.onWriteError((error) => {
    failures.push(`${error.documentRef.path}: ${error.message}`);
    return false;
  });

  for (const name of LEGACY_GLOBAL_COLLECTIONS) {
    for (const ref of await db.collection(legacyGlobalCollectionPath(name)).listDocuments()) void writer.delete(ref);
    log(`${name}: ${plan.global[name]} έγγραφα.`);
  }
  for (const org of plan.orgs) {
    for (const name of LEGACY_ORG_COLLECTIONS) {
      for (const ref of await db.collection(legacyOrgCollectionPath(org.orgId, name)).listDocuments()) void writer.delete(ref);
    }
    if (org.nameIndex > 0) log(`organizations/${org.orgId}/nameIndex: ${org.nameIndex} έγγραφα.`);
    if (org.hasCode) void writer.update(db.doc(globalDocPath('organizations', org.orgId)), { code: deleteField() });
  }
  await writer.close();
  if (failures.length > 0) throw new Error(`Δεν σβήστηκαν ${failures.length} εγγραφές: ${failures.slice(0, 3).join(' | ')}`);

  const left = await planLegacyCleanup(db);
  if (!isClean(left)) {
    throw new Error(`Ο καθαρισμός δεν ολοκληρώθηκε: έμειναν ${left.documents} έγγραφα και ${left.codeFields} πεδία code.`);
  }
  return { documents: plan.documents, codeFields: plan.codeFields };
};
