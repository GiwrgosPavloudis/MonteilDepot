// Δημιουργία οργανισμού: ο τυχαίος κωδικός, ο έλεγχος «πού γράφει» του script και το σχέδιο εγγραφών.
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { describe, it } from 'node:test';

import { createOrganization, planOrganization } from '../functions/src/create-org.ts';
import {
  formatOrgCode,
  generateOrgCode,
  isValidOrgCode,
  normalizeOrgCode,
  ORG_CODE_ALPHABET,
  ORG_CODE_LENGTH,
} from '../functions/src/org-logic.ts';
import { resolveTarget } from '../functions/scripts/target.mjs';

describe('κωδικός οργανισμού', () => {
  it('αλφάβητο: 31 χαρακτήρες, πεζά λατινικά και ψηφία, χωρίς 0/o και 1/l/i', () => {
    assert.equal(ORG_CODE_ALPHABET.length, 31);
    assert.equal(new Set(ORG_CODE_ALPHABET).size, 31);
    assert.match(ORG_CODE_ALPHABET, /^[a-z2-9]+$/);
    for (const confusing of ['0', 'o', '1', 'l', 'i']) assert.ok(!ORG_CODE_ALPHABET.includes(confusing), confusing);
  });

  it('μήκος 8: 31^8 ≈ 8,5 × 10^11 συνδυασμοί', () => {
    assert.equal(ORG_CODE_LENGTH, 8);
    assert.equal(ORG_CODE_ALPHABET.length ** ORG_CODE_LENGTH, 852_891_037_441);
  });

  it('κάθε θέση παίρνει κάθε χαρακτήρα του αλφαβήτου', () => {
    for (let index = 0; index < ORG_CODE_ALPHABET.length; index += 1) {
      assert.equal(generateOrgCode(() => index), ORG_CODE_ALPHABET[index].repeat(ORG_CODE_LENGTH));
    }
  });

  it('με crypto.randomInt: σωστό μήκος και αλφάβητο, ήδη κανονικοποιημένος, έγκυρο id εγγράφου', () => {
    const codes = Array.from({ length: 2000 }, () => generateOrgCode(randomInt));
    for (const code of codes) {
      assert.equal(code.length, ORG_CODE_LENGTH);
      assert.ok([...code].every((char) => ORG_CODE_ALPHABET.includes(char)), code);
      assert.equal(normalizeOrgCode(code), code);
      assert.equal(isValidOrgCode(code), true);
    }
    // Κανένα διπλό σε 2000 (πιθανότητα σύγκρουσης ≈ 2·10⁻⁶), και όλοι οι χαρακτήρες εμφανίζονται.
    assert.equal(new Set(codes).size, codes.length);
    assert.equal(new Set(codes.join('')).size, ORG_CODE_ALPHABET.length);
  });

  it('όπως εμφανίζεται ή όπως πληκτρολογείται (κεφαλαία, κενά) δίνει το ίδιο id στο orgCodes', () => {
    const code = 'k7m2p9xa';
    assert.equal(formatOrgCode(code), 'k7m2 p9xa');
    for (const typed of ['k7m2 p9xa', 'K7M2 P9XA', ' k7m2p9xa ', 'K7m2  p9Xa']) assert.equal(normalizeOrgCode(typed), code, typed);
  });
});

describe('πού γράφει το script', () => {
  const both = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199' };

  it('emulator: και οι δύο μεταβλητές, project demo-stocktracer αν δεν δοθεί', () => {
    const target = resolveTarget(both);
    assert.equal(target.emulator, true);
    assert.equal(target.project, 'demo-stocktracer');
    assert.match(target.description, /emulator.*8180.*9199/);
  });

  it('μόνο η μία μεταβλητή του emulator: αρνείται (η άλλη υπηρεσία θα πήγαινε στην παραγωγή)', () => {
    assert.throws(() => resolveTarget({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180' }), /και τα δύο/);
    assert.throws(() => resolveTarget({ FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199', GCLOUD_PROJECT: 'real' }), /και τα δύο/);
  });

  it('παραγωγή: μόνο με ρητό project, όχι demo-', () => {
    assert.throws(() => resolveTarget({}), /Δεν είναι σαφές/);
    assert.throws(() => resolveTarget({ GCLOUD_PROJECT: '  ' }), /Δεν είναι σαφές/);
    assert.throws(() => resolveTarget({ GCLOUD_PROJECT: 'demo-stocktracer' }), /δοκιμαστικό/);
    const target = resolveTarget({ GCLOUD_PROJECT: 'stocktracer-prod' });
    assert.equal(target.emulator, false);
    assert.equal(target.description, 'ΠΑΡΑΓΩΓΗ, project stocktracer-prod');
  });
});

describe('σχέδιο εγγραφών (χωρίς βάση)', () => {
  const admin = { adminLabel: ' Μαρία ', adminEmail: '  Maria@Example.COM ' };

  it('δύο εγγραφές: ο οργανισμός και ο Διαχειριστής μέσα του, χωρίς orgCodes και nameIndex', () => {
    const plan = planOrganization({ name: '  Καθαρότητα   ΑΕ ', ...admin, adminPassword: 'κωδικός-δοκιμής' });
    assert.equal(plan.name, 'Καθαρότητα ΑΕ');
    assert.equal(plan.adminLabel, 'Μαρία');
    assert.equal(plan.adminEmail, 'maria@example.com');
    assert.deepEqual(
      plan.writes.map((write) => write.path.replace(plan.orgId, '{org}')),
      ['organizations/{org}', 'organizations/{org}/accessCodes/{uid}']
    );
    assert.deepEqual(plan.writes[0].data.active, true);
    assert.deepEqual(plan.writes[1].data.role, 'admin');
    assert.deepEqual(plan.writes[1].data.orgId, plan.orgId);
    assert.deepEqual(plan.writes[1].data.email, 'maria@example.com');
    const text = JSON.stringify(plan);
    for (const forbidden of ['orgCodes', 'nameIndex', 'salt', 'hash', 'κωδικός-δοκιμής', 'password']) {
      assert.ok(!text.includes(forbidden), forbidden);
    }
  });

  it('ίδια στοιχεία δύο φορές: δύο ανεξάρτητοι οργανισμοί', () => {
    const [a, b] = [planOrganization({ name: 'Α', ...admin }), planOrganization({ name: 'Α', ...admin })];
    assert.notEqual(a.orgId, b.orgId);
  });

  it('αρνείται κενά ή άκυρα στοιχεία', () => {
    const ok = { name: 'Α', ...admin };
    assert.throws(() => planOrganization({ ...ok, name: ' ' }), /όνομα του οργανισμού/);
    assert.throws(() => planOrganization({ ...ok, name: 'x'.repeat(81) }), /όνομα του οργανισμού/);
    assert.throws(() => planOrganization({ ...ok, adminLabel: '  ' }), /Διαχειριστή/);
    assert.throws(() => planOrganization({ ...ok, adminEmail: 'maria' }), /email/);
    assert.throws(() => planOrganization({ ...ok, adminEmail: 'a b@c.gr' }), /email/);
    assert.throws(() => planOrganization({ ...ok, adminPassword: '1234567' }), /τουλάχιστον 8/);
    assert.throws(() => planOrganization(ok, { orgId: 'a/b' }), /id οργανισμού/);
  });
});

describe('createOrganization (ψεύτικα Auth και βάση)', () => {
  const fakeTarget = (failWrite = false) => {
    const calls: string[] = [];
    const created: Record<string, unknown>[] = [];
    const auth = {
      createUser: async (props: Record<string, unknown>) => {
        calls.push('createUser');
        created.push(props);
        return { uid: 'uid1' };
      },
      setCustomUserClaims: async (uid: string, claims: unknown) => void calls.push(`claims ${uid} ${JSON.stringify(claims)}`),
      deleteUser: async (uid: string) => void calls.push(`deleteUser ${uid}`),
    };
    const written: Record<string, unknown> = {};
    const db = {
      doc: (path: string) => ({ path }),
      runTransaction: async (fn: (tx: unknown) => Promise<void>) => {
        if (failWrite) throw new Error('boom');
        await fn({ create: (ref: { path: string }, data: unknown) => void (written[ref.path] = data) });
      },
    };
    return { calls, created, written, target: { auth, db } as unknown as Parameters<typeof createOrganization>[0] };
  };
  const input = { name: 'Α', adminLabel: 'Μαρία', adminEmail: 'maria@example.com', adminPassword: 'κωδικός-δοκιμής' };

  it('createUser με email, κωδικό και displayName, claim orgId, έγγραφο accessCodes/{uid} με email', async () => {
    const { calls, created, written, target } = fakeTarget();
    const org = await createOrganization(target, input, { orgId: 'org1' });
    assert.deepEqual(created, [{ email: 'maria@example.com', password: 'κωδικός-δοκιμής', displayName: 'Μαρία' }]);
    assert.deepEqual(calls, ['createUser', 'claims uid1 {"orgId":"org1"}']);
    assert.equal(org.adminUid, 'uid1');
    assert.deepEqual(Object.keys(written), ['organizations/org1', 'organizations/org1/accessCodes/uid1']);
    assert.equal((written['organizations/org1/accessCodes/uid1'] as { email: string }).email, 'maria@example.com');
    assert.ok(!JSON.stringify([org, written]).includes('κωδικός-δοκιμής'));
  });

  it('αν αποτύχει η εγγραφή, σβήνεται ο χρήστης Auth', async () => {
    const { calls, target } = fakeTarget(true);
    await assert.rejects(createOrganization(target, input), /boom/);
    assert.ok(calls.includes('deleteUser uid1'));
  });
});
