// Διακόπτης «Λίγο έμεινε» / «Τελείωσε»: τι κάνει ένα πάτημα. Τρέχει με `npm test`.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { describeCancel } from '../src/lib/stockStatus.ts';
import { decideReportToggle, ORDERED_TOGGLE_MESSAGE, workerCancelMovementId } from '../src/lib/reportToggle.ts';

const item = (over: Record<string, unknown> = {}) =>
  ({ status: 'none', orderedAt: undefined, kind: 'consumable', ...over }) as Parameters<typeof decideReportToggle>[0];

describe('διακόπτης αναφοράς', () => {
  it('είδος χωρίς αναφορά → νέα αναφορά', () => {
    assert.deepEqual(decideReportToggle(item(), 'low'), { kind: 'report' });
    assert.deepEqual(decideReportToggle(item(), 'out'), { kind: 'report' });
  });

  it('ξαναπάτημα της ίδιας κατάστασης → ακύρωση, ανεξάρτητα από το ποιος τη δήλωσε', () => {
    assert.deepEqual(decideReportToggle(item({ status: 'low' }), 'low'), { kind: 'cancel' });
    assert.deepEqual(decideReportToggle(item({ status: 'out' }), 'out'), { kind: 'cancel' });
  });

  it('low → «Τελείωσε» και out → «Λίγο έμεινε» αλλάζουν κατάσταση (δεν ακυρώνουν)', () => {
    assert.deepEqual(decideReportToggle(item({ status: 'low' }), 'out'), { kind: 'report' });
    assert.deepEqual(decideReportToggle(item({ status: 'out' }), 'low'), { kind: 'report' });
  });

  it('με orderedAt: ίδιο κουμπί → μπλοκάρισμα (καμία ακύρωση από τον διακόπτη)', () => {
    assert.deepEqual(decideReportToggle(item({ status: 'out', orderedAt: 1 }), 'out'), { kind: 'ordered' });
  });

  it('το id της κίνησης ακύρωσης Εργάτη είναι <αναφορά>_c', () => {
    assert.equal(workerCancelMovementId('abc'), 'abc_c');
  });

  it('toast για είδος με παραγγελία (Διαχειριστής): παραπέμπει στη Λίστα παραγγελίας', () => {
    assert.equal(ORDERED_TOGGLE_MESSAGE, 'Έχει παραγγελθεί· ακύρωση από τη Λίστα παραγγελίας');
  });
});

describe('«Ακυρώθηκε από»', () => {
  const now = new Date(2026, 10, 30, 18, 30).getTime();
  const at = new Date(2026, 10, 30, 18, 5).getTime();

  it('δείχνει ποιος και πότε όταν το είδος είναι «καμία» και ακυρώθηκε από άλλον', () => {
    assert.equal(
      describeCancel({ status: 'none', cancelledBy: 'Ηλίας Ρεπανάς', cancelledAt: at }, now),
      'Ακυρώθηκε από: Ηλίας Ρεπανάς, σήμερα 18:05'
    );
  });

  it('τίποτα όταν δεν υπάρχει ακύρωση άλλου ή το είδος έχει νέα δήλωση', () => {
    assert.equal(describeCancel({ status: 'none' }, now), null);
    assert.equal(describeCancel({ status: 'out', cancelledBy: 'Νίκος', cancelledAt: at }, now), null);
  });
});
