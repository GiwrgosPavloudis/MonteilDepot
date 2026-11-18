import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { appCheckLogEntry, isAppCheckEnforced } from '../functions/src/app-check-logic.ts';

describe('App Check στις callables', () => {
  it('το enforcement είναι κλειστό εκτός από ρητό «true»', () => {
    assert.equal(isAppCheckEnforced(undefined), false);
    assert.equal(isAppCheckEnforced(''), false);
    assert.equal(isAppCheckEnforced('false'), false);
    assert.equal(isAppCheckEnforced('1'), false);
    assert.equal(isAppCheckEnforced('true'), true);
    assert.equal(isAppCheckEnforced(' TRUE '), true);
  });

  it('η γραμμή καταγραφής έχει μόνο όνομα function και αν το token ήταν έγκυρο', () => {
    assert.deepEqual(appCheckLogEntry('requestSignup', false), { message: 'appcheck', function: 'requestSignup', valid: false, enforced: false });
    assert.deepEqual(Object.keys(appCheckLogEntry('x', true)).sort(), ['enforced', 'function', 'message', 'valid']);
  });

  it('κάθε παραγωγική callable περνά από το onAppCheckedCall (μόνο οι e2e* έχουν σκέτο onCall)', () => {
    const dir = new URL('../functions/src/', import.meta.url);
    const files = ['index.ts', 'signup.ts', 'password-reset.ts', 'notifications.ts', 'jobs.ts'];
    for (const file of files) {
      const lines = readFileSync(new URL(file, dir), 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/\bonCall\(/.test(line)) {
          const owner = lines.slice(Math.max(0, i - 2), i + 1).join(' ');
          assert.match(owner, /e2e\w+/, `${file}:${i + 1}: παραγωγική callable με σκέτο onCall — χρησιμοποίησε onAppCheckedCall`);
        }
      });
    }
  });
});
