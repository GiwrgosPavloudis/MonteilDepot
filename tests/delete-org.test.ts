// Διαγραφή οργανισμού: η επιβεβαίωση με το όνομα και ο προορισμός με Storage. Η ίδια η διαγραφή ελέγχεται στο
// σενάριο browser `delete-org` (δύο οργανισμοί, ο Β μένει ανέγγιχτος).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';

import { orgAttemptKey } from '../functions/src/codes.ts';
import { confirmsName } from '../functions/src/delete-org.ts';
import { orgStoragePrefix } from '../functions/src/paths.ts';
import { resolveTarget } from '../functions/scripts/target.mjs';

describe('επιβεβαίωση με το όνομα του οργανισμού', () => {
  it('μόνο ακριβώς το όνομα, χωρίς τα κενά στις άκρες', () => {
    assert.equal(confirmsName('ΔΟΚΙΜΗ – να σβηστεί', 'ΔΟΚΙΜΗ – να σβηστεί'), true);
    assert.equal(confirmsName('  Καθαρότητα ΑΕ \n', 'Καθαρότητα ΑΕ'), true);
  });

  it('οτιδήποτε άλλο ακυρώνει', () => {
    for (const typed of ['', 'y', 'yes', 'ναι', 'καθαρότητα αε', 'Καθαροτητα ΑΕ', 'Καθαρότητα', 'Καθαρότητα ΑΕ.', undefined, null]) {
      assert.equal(confirmsName(typed, 'Καθαρότητα ΑΕ'), false, String(typed));
    }
    // Οργανισμός χωρίς όνομα: δεν επιβεβαιώνεται ποτέ, ούτε με κενό.
    assert.equal(confirmsName('', ''), false);
    assert.equal(confirmsName('  ', ' '), false);
  });
});

describe('προορισμός με Storage', () => {
  const emulator = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199' };

  it('emulator: χρειάζεται και ο emulator του Storage', () => {
    assert.throws(() => resolveTarget(emulator, { storage: true }), /FIREBASE_STORAGE_EMULATOR_HOST/);
    const target = resolveTarget({ ...emulator, FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1:9290' }, { storage: true });
    assert.equal(target.emulator, true);
    assert.equal(target.bucket, 'demo-stocktracer.appspot.com');
    assert.match(target.description, /Storage 127\.0\.0\.1:9290/);
  });

  it('μόνο ο emulator του Storage, ή μαζί με την παραγωγή: άρνηση', () => {
    assert.throws(() => resolveTarget({ FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1:9290' }, { storage: true }), /και τα δύο/);
    assert.throws(
      () => resolveTarget({ FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1:9290', GCLOUD_PROJECT: 'stocktracer-cleaning' }, { storage: true }),
      /και τα δύο/
    );
  });

  it('παραγωγή: ο προεπιλεγμένος κάδος, ή ρητός', () => {
    const target = resolveTarget({ GCLOUD_PROJECT: 'stocktracer-cleaning' }, { storage: true });
    assert.equal(target.emulator, false);
    assert.equal(target.bucket, 'stocktracer-cleaning.firebasestorage.app');
    assert.match(target.description, /^ΠΑΡΑΓΩΓΗ, project stocktracer-cleaning, κάδος stocktracer-cleaning\.firebasestorage\.app$/);
    assert.equal(resolveTarget({ GCLOUD_PROJECT: 'stocktracer-cleaning', FIREBASE_STORAGE_BUCKET: 'other' }, { storage: true }).bucket, 'other');
    assert.throws(() => resolveTarget({ GCLOUD_PROJECT: 'demo-x' }, { storage: true }), /δοκιμαστικό/);
  });

  it('χωρίς storage τα υπόλοιπα scripts δεν αλλάζουν', () => {
    assert.equal(resolveTarget({ GCLOUD_PROJECT: 'stocktracer-cleaning', FIREBASE_STORAGE_EMULATOR_HOST: 'x' }).bucket, undefined);
    assert.equal(resolveTarget({ GCLOUD_PROJECT: 'stocktracer-cleaning' }).description, 'ΠΑΡΑΓΩΓΗ, project stocktracer-cleaning');
  });
});

describe('διαδρομές της διαγραφής', () => {
  it('τα αρχεία μόνο μέσα στον οργανισμό', () => {
    assert.equal(orgStoragePrefix('org-a'), 'organizations/org-a/');
    for (const bad of ['', 'a/b']) assert.throws(() => orgStoragePrefix(bad), /Άκυρο orgId/);
  });

  it('ο μετρητής αποτυχιών είναι ο ίδιος που γράφει η σύνδεση', () => {
    assert.equal(orgAttemptKey('k7m2p9xa'), `org_${createHash('sha256').update('k7m2p9xa').digest('hex').slice(0, 32)}`);
  });
});
