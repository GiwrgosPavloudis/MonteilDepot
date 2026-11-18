// Preflight: οι καθαροί έλεγχοι του scripts/preflight.mjs, και ότι κανένα μήνυμα δεν δείχνει τιμή κλειδιού.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { checkEnv, checkExports, compareBuilds, EXPECTED_PROJECT, isPlaceholder, REQUIRED_ENV, scanBundle } from '../scripts/preflight.mjs';

type Result = { ok: boolean; label: string };

const SECRET_KEY = 'fake-api-key-for-preflight-test';
const SECRET_VAPID = 'BOtEsTvApIdKeY_0123456789-abcdefghijklmnopqrstuvwxyz';
const GOOD = {
  VITE_FIREBASE_API_KEY: SECRET_KEY,
  VITE_FIREBASE_AUTH_DOMAIN: `${EXPECTED_PROJECT}.firebaseapp.com`,
  VITE_FIREBASE_PROJECT_ID: EXPECTED_PROJECT,
  VITE_FIREBASE_STORAGE_BUCKET: `${EXPECTED_PROJECT}.firebasestorage.app`,
  VITE_FIREBASE_MESSAGING_SENDER_ID: '418273645012',
  VITE_FIREBASE_APP_ID: '1:418273645012:web:7f3e9c1a2b4d6e8f',
  VITE_FIREBASE_VAPID_KEY: SECRET_VAPID,
  VITE_RECAPTCHA_SITE_KEY: '6LcTestSiteKeyForPreflight_abcdefghijklmnop',
};
const failed = (results: Result[]) => results.filter((result) => !result.ok).map((result) => result.label);
const noSecrets = (results: Result[]) => {
  for (const { label } of results) {
    assert.doesNotMatch(label, /fake-api-key|BOtEsT|418273645012|7f3e9c1a/, label);
  }
};

describe('preflight: .env παραγωγής', () => {
  it('σωστό .env: όλα ✓, χωρίς τιμές στα μηνύματα', () => {
    const results = checkEnv(GOOD, { hasEnvFile: true });
    assert.deepEqual(failed(results), []);
    noSecrets(results);
  });

  it('χωρίς αρχείο, κενά και τιμές του προτύπου', () => {
    const results = checkEnv({ ...GOOD, VITE_FIREBASE_VAPID_KEY: '', VITE_FIREBASE_API_KEY: 'AIzaSy...', VITE_FIREBASE_APP_ID: '1:123456789012:web:...' }, { hasEnvFile: false });
    const bad = failed(results);
    assert.equal(bad.length, 4, bad.join(' | '));
    assert.ok(bad.some((label) => label.startsWith('Δεν υπάρχει .env')));
    assert.ok(bad.some((label) => label.startsWith('VITE_FIREBASE_VAPID_KEY λείπει')));
    assert.ok(bad.some((label) => label.startsWith('VITE_FIREBASE_API_KEY έχει τιμή του προτύπου')));
    noSecrets(results);
  });

  it('το .env των emulators ή άλλο project', () => {
    const emulator = {
      VITE_FIREBASE_API_KEY: 'demo-api-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'demo-stocktracer.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'demo-stocktracer',
      VITE_FIREBASE_STORAGE_BUCKET: 'demo-stocktracer.appspot.com',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
      VITE_FIREBASE_APP_ID: '1:000000000000:web:demo',
      VITE_FIREBASE_EMULATORS: 'true',
    };
    const bad = failed(checkEnv(emulator, { hasEnvFile: true }));
    for (const key of REQUIRED_ENV) assert.ok(bad.some((label) => label.startsWith(key)), key);
    assert.ok(bad.some((label) => label.includes('δεν είναι monteil-depot')));
    assert.ok(bad.some((label) => label.includes('VITE_FIREBASE_EMULATORS')));

    const other = failed(checkEnv({ ...GOOD, VITE_FIREBASE_PROJECT_ID: 'other-project' }, { hasEnvFile: true }));
    assert.deepEqual(other, ['VITE_FIREBASE_PROJECT_ID δεν είναι monteil-depot']);
  });

  it('ξεχασμένες θύρες emulator από το τερματικό', () => {
    const bad = failed(checkEnv({ ...GOOD, VITE_EMULATOR_FIRESTORE_PORT: '8180' }, { hasEnvFile: true }));
    assert.equal(bad.length, 1);
    assert.match(bad[0], /VITE_EMULATOR_FIRESTORE_PORT/);
  });

  it('τιμές του προτύπου', () => {
    for (const value of ['', 'AIzaSy...', 'your-project-id', 'demo-x', '123456789012', '000000000000']) assert.equal(isPlaceholder(value), true, value);
    for (const value of [SECRET_KEY, EXPECTED_PROJECT, '418273645012']) assert.equal(isPlaceholder(value), false, value);
  });
});

describe('preflight: build του client', () => {
  const bundle = `const a={apiKey:"${SECRET_KEY}",projectId:"${EXPECTED_PROJECT}"};const v="${SECRET_VAPID}";`;

  it('build με το .env παραγωγής: ✓, χωρίς τιμές', () => {
    const results = scanBundle([bundle, '<html></html>'], GOOD);
    assert.deepEqual(failed(results), []);
    noSecrets(results);
  });

  it('build των emulators ή χωρίς .env', () => {
    assert.match(failed(scanBundle([`${bundle}connect("127.0.0.1",8080)`], GOOD))[0], /ρυθμίσεις emulator \(127\.0\.0\.1\)/);
    assert.equal(failed(scanBundle(['projectId:"demo-stocktracer"'], GOOD)).length, 4);
    // Το «demo-project» του Firebase SDK δεν μετρά.
    assert.deepEqual(failed(scanBundle([`${bundle}r=t||"demo-project"`], GOOD)), []);
  });
});

describe('preflight: functions', () => {
  it('μόνο οι functions της παραγωγής', () => {
    assert.deepEqual(failed(checkExports(['createAccessCode', 'onJobSubmitted', 'requestSignup', 'beforeUserCreated', 'dailySummary'])), []);
    const bad = failed(checkExports(['loginWithCode', 'e2eRunJobSubmitted', 'registerCode', 'legacyOnJobSubmitted']));
    assert.equal(bad.length, 2);
    assert.match(bad[0], /loginWithCode, e2eRunJobSubmitted, registerCode, legacyOnJobSubmitted/);
    assert.match(bad[1], /Λείπουν: createAccessCode, onJobSubmitted, requestSignup, beforeUserCreated/);
  });

  it('σύγκριση build: ίδια, παλιό, με αρχείο που περισσεύει', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'preflight-test-'));
    try {
      const fresh = path.join(root, 'fresh');
      const lib = path.join(root, 'lib');
      for (const dir of [fresh, lib]) {
        mkdirSync(dir);
        writeFileSync(path.join(dir, 'index.js'), 'export const a = 1;');
        writeFileSync(path.join(dir, 'index.js.map'), `{"sources":["${dir}"]}`);
      }
      assert.deepEqual(compareBuilds(fresh, lib), { missing: [], extra: [], differ: [] });
      writeFileSync(path.join(lib, 'index.js'), 'export const a = 2;');
      writeFileSync(path.join(lib, 'legacy.js'), '');
      writeFileSync(path.join(fresh, 'new.js'), '');
      assert.deepEqual(compareBuilds(fresh, lib), { missing: ['new.js'], extra: ['legacy.js'], differ: ['index.js'] });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
