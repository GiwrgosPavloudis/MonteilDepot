// Διακόπτης «Λίγο έμεινε» / «Τελείωσε»: τι κάνει ένα πάτημα. Τρέχει με `npm test`.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { decideReportToggle, orderedToggleMessage, workerCancelMovementId } from '../src/lib/reportToggle.ts';

const worker = { isAdmin: false, label: 'Μαρία' };
const admin = { isAdmin: true, label: 'Διαχειριστής' };
const item = (over: Record<string, unknown> = {}) =>
  ({ status: 'none', statusBy: undefined, orderedAt: undefined, kind: 'consumable', ...over }) as Parameters<typeof decideReportToggle>[0];

describe('διακόπτης αναφοράς', () => {
  it('είδος χωρίς αναφορά → νέα αναφορά', () => {
    assert.deepEqual(decideReportToggle(item(), 'low', worker), { kind: 'report' });
    assert.deepEqual(decideReportToggle(item(), 'out', worker), { kind: 'report' });
  });

  it('low → ξαναπάτημα «Λίγο έμεινε» (δική του αναφορά) → ακύρωση', () => {
    assert.deepEqual(decideReportToggle(item({ status: 'low', statusBy: 'Μαρία' }), 'low', worker), { kind: 'cancel' });
  });

  it('out → ξαναπάτημα «Τελείωσε» (δική του αναφορά) → ακύρωση', () => {
    assert.deepEqual(decideReportToggle(item({ status: 'out', statusBy: 'Μαρία' }), 'out', worker), { kind: 'cancel' });
  });

  it('low → «Τελείωσε» και out → «Λίγο έμεινε» αλλάζουν κατάσταση (δεν ακυρώνουν), ακόμη και σε αναφορά άλλου', () => {
    assert.deepEqual(decideReportToggle(item({ status: 'low', statusBy: 'Μαρία' }), 'out', worker), { kind: 'report' });
    assert.deepEqual(decideReportToggle(item({ status: 'out', statusBy: 'Νίκος' }), 'low', worker), { kind: 'report' });
  });

  it('με orderedAt: ίδιο κουμπί → μπλοκάρισμα (καμία ακύρωση)', () => {
    const ordered = item({ status: 'out', statusBy: 'Μαρία', orderedAt: 1 });
    assert.deepEqual(decideReportToggle(ordered, 'out', worker), { kind: 'ordered' });
    assert.deepEqual(decideReportToggle(ordered, 'out', admin), { kind: 'ordered' });
  });

  it('αναφορά άλλου: ο Εργάτης δεν ακυρώνει, ο Διαχειριστής ναι', () => {
    const others = item({ status: 'low', statusBy: 'Νίκος' });
    assert.deepEqual(decideReportToggle(others, 'low', worker), { kind: 'not-owner', reportedBy: 'Νίκος' });
    assert.deepEqual(decideReportToggle(others, 'low', admin), { kind: 'cancel' });
  });

  it('αναφορά χωρίς όνομα: ο Εργάτης δεν ακυρώνει', () => {
    assert.deepEqual(decideReportToggle(item({ status: 'low' }), 'low', worker), { kind: 'not-owner', reportedBy: '' });
  });

  it('το id της κίνησης ακύρωσης Εργάτη είναι <αναφορά>_c', () => {
    assert.equal(workerCancelMovementId('abc'), 'abc_c');
  });

  it('toast για είδος με παραγγελία: διαφορετικό κείμενο ανά ρόλο', () => {
    assert.equal(orderedToggleMessage(true), 'Έχει παραγγελθεί· ακύρωση από τη Λίστα παραγγελίας');
    assert.equal(orderedToggleMessage(false), 'Έχει ήδη παραγγελθεί· ακύρωση μόνο από τον Διαχειριστή');
  });
});
