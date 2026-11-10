import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  isActiveOrg,
  isFreshEvent,
  isValidOrgCode,
  isValidOrgId,
  MAX_EVENT_AGE_MS,
  MAX_ORG_CODE_LENGTH,
  normalizeOrgCode,
  runEach,
} from '../functions/src/org-logic.ts';

describe('οργανισμός από το token', () => {
  it('μόνο ένα τμήμα διαδρομής', () => {
    for (const id of ['org-e2e', 'abc123', 'A_b-9']) assert.equal(isValidOrgId(id), true, id);
    for (const id of ['', 'a/b', '../x', '.', '..', '__x__', '!none', 'α', 'a'.repeat(65)]) assert.equal(isValidOrgId(id), false, id);
  });

  it('χωρίς πεδίο active ο οργανισμός είναι ενεργός', () => {
    assert.equal(isActiveOrg({}), true);
    assert.equal(isActiveOrg({ active: true }), true);
    assert.equal(isActiveOrg({ active: false }), false);
    assert.equal(isActiveOrg(undefined), false);
  });
});

describe('triggers', () => {
  const now = Date.UTC(2026, 10, 10, 9, 0);
  it('δέχονται μόνο πρόσφατα γεγονότα', () => {
    assert.equal(isFreshEvent(now, now), true);
    assert.equal(isFreshEvent(now - MAX_EVENT_AGE_MS, now), true);
    assert.equal(isFreshEvent(now - MAX_EVENT_AGE_MS - 1, now), false);
    assert.equal(isFreshEvent(now - 24 * 3600_000, now), false);
    assert.equal(isFreshEvent(now + 24 * 3600_000, now), false);
    assert.equal(isFreshEvent(null, now), false);
    assert.equal(isFreshEvent(Number.NaN, now), false);
  });

  it('ένα σφάλμα σε έναν οργανισμό δεν σταματά τους υπόλοιπους', async () => {
    const ran: string[] = [];
    const results = await runEach(['a', 'b', 'c'], async (id) => {
      ran.push(id);
      if (id === 'b') throw new Error('χάλασε');
      return id.toUpperCase();
    });
    assert.deepEqual(ran, ['a', 'b', 'c']);
    assert.deepEqual(results, [
      { id: 'a', ok: true, value: 'A' },
      { id: 'b', ok: false, error: 'χάλασε' },
      { id: 'c', ok: true, value: 'C' },
    ]);
  });
});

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
