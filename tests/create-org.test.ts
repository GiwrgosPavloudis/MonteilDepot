// Δημιουργία οργανισμού: ο τυχαίος κωδικός, ο έλεγχος «πού γράφει» του script και το σχέδιο εγγραφών.
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { describe, it } from 'node:test';

import { scryptAsync } from '../functions/src/codes.ts';
import { planOrganization } from '../functions/src/create-org.ts';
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
  it('τέσσερις εγγραφές: οργανισμός, κωδικός, Διαχειριστής και hash μέσα στον οργανισμό', async () => {
    const plan = await planOrganization({ name: '  Καθαρότητα   ΑΕ ', adminLabel: ' Μαρία ' });
    assert.equal(plan.name, 'Καθαρότητα ΑΕ');
    assert.equal(plan.adminLabel, 'Μαρία');
    assert.match(plan.pin, /^\d{4}$/);
    assert.equal(plan.orgCode.length, ORG_CODE_LENGTH);
    assert.deepEqual(
      plan.writes.map((write) => write.path.replace(plan.orgId, '{org}').replace(plan.adminUid, '{uid}').replace(plan.orgCode, '{code}').replace(/[0-9a-f]{64}$/, '{name}')),
      ['organizations/{org}', 'orgCodes/{code}', 'organizations/{org}/accessCodes/{uid}', 'organizations/{org}/nameIndex/{name}']
    );
    assert.deepEqual(plan.writes[2].data.role, 'admin');
    assert.deepEqual(plan.writes[2].data.orgId, plan.orgId);
    assert.deepEqual(plan.writes[0].data.active, true);
    // Ο 4ψήφιος δεν γράφεται πουθενά σε καθαρό κείμενο, και το hash τον επαληθεύει.
    assert.ok(!JSON.stringify(plan.writes).includes(`"${plan.pin}"`));
    const { salt, hash } = plan.writes[3].data as { salt: string; hash: string };
    assert.equal((await scryptAsync(plan.pin, Buffer.from(salt, 'hex'), 32)).toString('hex'), hash);
  });

  it('ίδιο όνομα Διαχειριστή δύο φορές: δύο ανεξάρτητοι οργανισμοί', async () => {
    const [a, b] = await Promise.all([planOrganization({ name: 'Α', adminLabel: 'Μαρία' }), planOrganization({ name: 'Α', adminLabel: 'Μαρία' })]);
    assert.notEqual(a.orgId, b.orgId);
    assert.notEqual(a.orgCode, b.orgCode);
    assert.notEqual(a.adminUid, b.adminUid);
  });

  it('αρνείται κενά ή άκυρα στοιχεία', async () => {
    await assert.rejects(planOrganization({ name: ' ', adminLabel: 'Μαρία' }), /όνομα του οργανισμού/);
    await assert.rejects(planOrganization({ name: 'x'.repeat(81), adminLabel: 'Μαρία' }), /όνομα του οργανισμού/);
    await assert.rejects(planOrganization({ name: 'Α', adminLabel: '  ' }), /Διαχειριστή/);
    await assert.rejects(planOrganization({ name: 'Α', adminLabel: 'Μαρία' }, { orgId: 'a/b' }), /id οργανισμού/);
    await assert.rejects(planOrganization({ name: 'Α', adminLabel: 'Μαρία' }, { orgCode: '../x' }), /κωδικός οργανισμού/);
    await assert.rejects(planOrganization({ name: 'Α', adminLabel: 'Μαρία' }, { pin: '12' }), /4 ψηφία/);
  });
});
