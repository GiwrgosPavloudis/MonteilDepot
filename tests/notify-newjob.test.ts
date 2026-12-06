// Push νέας ανάθεσης: κείμενο, ρυθμίσεις και ποιος ειδοποιείται (καθαρή λογική, χωρίς Firebase).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildNewJob, newJobRecipientUid, resolveSettings } from '../functions/src/notify-logic.ts';

describe('push νέας ανάθεσης', () => {
  it('κείμενο: έργο και αριθμός προϊόντων', () => {
    const none = buildNewJob('Γραφεία Αθηνάς', 0);
    assert.equal(none.title, 'Νέο έργο: Γραφεία Αθηνάς');
    assert.equal(none.body, 'Ανατέθηκε σε εσάς');
    assert.equal(buildNewJob('Χ', 1).body, 'Ανατέθηκε σε εσάς · 1 προϊόν');
    assert.equal(buildNewJob('Χ', 3).body, 'Ανατέθηκε σε εσάς · 3 προϊόντα');
    assert.equal(buildNewJob('Χ', 3).url, '/?tab=jobs');
  });

  it('η ρύθμιση newJob είναι ανοιχτή από προεπιλογή και διαβάζεται μόνο ως boolean', () => {
    assert.equal(resolveSettings(undefined).newJob, true);
    assert.equal(resolveSettings({ newJob: false }).newJob, false);
    assert.equal(resolveSettings({ newJob: 'no' }).newJob, true);
  });

  it('παραλήπτης: ο εργάτης, εκτός αν ανέθεσε ο ίδιος, έκλεισε τη ρύθμιση ή η εργασία δεν είναι ανατεθειμένη', () => {
    const on = resolveSettings({});
    const off = resolveSettings({ newJob: false });
    const job = { status: 'assigned', workerId: 'w1', assignedBy: 'a1' };
    assert.equal(newJobRecipientUid(job, on), 'w1');
    assert.equal(newJobRecipientUid({ ...job, assignedBy: 'w1' }, on), null);
    assert.equal(newJobRecipientUid({ ...job, assignedBy: undefined }, on), 'w1');
    assert.equal(newJobRecipientUid(job, off), null);
    assert.equal(newJobRecipientUid({ ...job, status: 'in_progress' }, on), null);
    assert.equal(newJobRecipientUid({ ...job, workerId: '' }, on), null);
    assert.equal(newJobRecipientUid(undefined, on), null);
  });
});
