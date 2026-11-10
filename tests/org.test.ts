import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isValidOrgCode, MAX_ORG_CODE_LENGTH, normalizeOrgCode } from '../functions/src/org-logic.ts';

describe('κωδικός οργανισμού', () => {
  it('χωρίς διάκριση πεζών, κεφαλαίων, τόνων και κενών', () => {
    const expected = 'καθαροτητα-7k2m';
    for (const input of ['ΚΑΘΑΡΟΤΗΤΑ-7K2M', 'Καθαρότητα-7k2m', ' καθαρότητα-7K2m ', 'καθαρότητα -7k2m', 'ΚΑΘΑΡΌΤΗΤΑ-7k2M']) {
      assert.equal(normalizeOrgCode(input), expected, input);
    }
  });

  it('το τελικό σίγμα μετρά ως σ', () => {
    assert.equal(normalizeOrgCode('Λάμψης-1'), normalizeOrgCode('λαμψησ-1'));
  });

  it('ό,τι δεν είναι κείμενο γίνεται κενό', () => {
    for (const input of [undefined, null, 5, {}, []]) assert.equal(normalizeOrgCode(input), '');
  });

  it('κόβεται στο μέγιστο μήκος', () => {
    assert.equal(normalizeOrgCode('α'.repeat(100)).length, MAX_ORG_CODE_LENGTH);
  });

  it('δέχεται μόνο γράμματα, αριθμούς και παύλα', () => {
    assert.equal(isValidOrgCode('καθαροτητα-7k2m'), true);
    assert.equal(isValidOrgCode('abc123'), true);
    for (const code of ['', '../x', 'a/b', 'a.b', '__x__', '!none']) assert.equal(isValidOrgCode(code), false, code);
  });
});
