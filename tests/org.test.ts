import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  isActiveOrg,
  isFreshEvent,
  cleanLabel,
  isValidOrgId,
  MAX_EVENT_AGE_MS,
  MAX_LABEL_LENGTH,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  passwordLengthProblem,
  normalizeLabel,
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

describe('όνομα χρήστη', () => {
  it('ένα κενό ανάμεσα στις λέξεις, χωρίς κενά στις άκρες', () => {
    assert.equal(cleanLabel('  Νίκος   ο  Β \n'), 'Νίκος ο Β');
  });

  it('ό,τι δεν είναι κείμενο γίνεται κενό', () => {
    for (const input of [undefined, null, 5, {}, []]) assert.equal(cleanLabel(input), '');
  });

  it('κόβεται στο μέγιστο μήκος', () => {
    assert.equal(cleanLabel('α'.repeat(100)).length, MAX_LABEL_LENGTH);
  });

  it('χωρίς διάκριση πεζών, κεφαλαίων, τόνων και κενών· το τελικό σίγμα μετρά ως σ', () => {
    for (const input of ['ΝΙΚΟΣ', 'Νίκος', 'νικοσ', ' νίκος ']) assert.equal(normalizeLabel(input), 'νικοσ', input);
    assert.equal(normalizeLabel('Μαρία  Κ'), normalizeLabel('μαρια κ'));
  });
});

describe('όρια κωδικού', () => {
  it('δέχεται 8 έως 128 χαρακτήρες', () => {
    assert.equal(passwordLengthProblem('a'.repeat(MIN_PASSWORD_LENGTH)), null);
    assert.equal(passwordLengthProblem('a'.repeat(MAX_PASSWORD_LENGTH)), null);
  });

  it('απορρίπτει πολύ σύντομο, πολύ μακρύ και μη κείμενο', () => {
    assert.match(passwordLengthProblem('a'.repeat(MIN_PASSWORD_LENGTH - 1)) ?? '', /τουλάχιστον 8/);
    assert.match(passwordLengthProblem('a'.repeat(MAX_PASSWORD_LENGTH + 1)) ?? '', /το πολύ 128/);
    for (const value of [undefined, null, 12345678, {}]) assert.ok(passwordLengthProblem(value));
  });
});
