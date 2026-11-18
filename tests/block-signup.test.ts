import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SIGNUP_BLOCKED_CODE, SIGNUP_BLOCKED_MESSAGE } from '../functions/src/block-signup-logic.ts';

describe('blocking function εγγραφής', () => {
  it('απορρίπτει με permission-denied και το σωστό μήνυμα', () => {
    assert.equal(SIGNUP_BLOCKED_CODE, 'permission-denied');
    assert.equal(SIGNUP_BLOCKED_MESSAGE, 'Η εγγραφή γίνεται μόνο μέσω αίτησης');
  });
});
