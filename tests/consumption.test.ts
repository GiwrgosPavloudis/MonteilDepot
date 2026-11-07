// Υπολογισμός κατανάλωσης και ανωμαλίας. Τρέχει με `npm test` (node --test, χωρίς dependencies).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  anomalyAverage,
  bottleLabels,
  bottleToRemove,
  changeDraftCount,
  consumedAmount,
  formatAmount,
  formatDuration,
  historyFromJobs,
  isCheckoutReady,
  isValidFraction,
  JOB_CONFIG,
  jobStep,
  MAX_BOTTLES_PER_PRODUCT,
  packageLabel,
  parseCheckinDraft,
  returningCount,
  summarizeBottles,
} from '../src/lib/consumption.ts';
import {
  anomalyAverage as serverAnomalyAverage,
  applyTotals,
  JOB_CONFIG as SERVER_CONFIG,
  totalsByProduct,
} from '../functions/src/jobs-logic.ts';

const bottle = (id: string, productId: string, size: number, remaining: number | null) => ({
  id,
  productId,
  productName: productId,
  packageSizeSnapshot: size,
  remainingFraction: remaining,
});

describe('κατανάλωση μπουκαλιού', () => {
  it('μέγεθος × (1 − υπόλοιπο)', () => {
    assert.equal(consumedAmount(1000, 1), 0);
    assert.equal(consumedAmount(1000, 0.75), 250);
    assert.equal(consumedAmount(1000, 0.5), 500);
    assert.equal(consumedAmount(750, 0.25), 562.5);
    assert.equal(consumedAmount(750, 0), 750);
  });

  it('δέχεται μόνο 0, ¼, ½, ¾, 1', () => {
    [0, 0.25, 0.5, 0.75, 1].forEach((value) => assert.equal(isValidFraction(value), true));
    [0.1, 0.3, -1, 2, null, '0.5', undefined].forEach((value) => assert.equal(isValidFraction(value), false));
  });
});

describe('μορφή ποσότητας', () => {
  it('ml κάτω από το 1 L, αλλιώς L με κόμμα', () => {
    assert.equal(formatAmount(0), '0 ml');
    assert.equal(formatAmount(250), '250 ml');
    assert.equal(formatAmount(562.5), '563 ml');
    assert.equal(formatAmount(999), '999 ml');
    assert.equal(formatAmount(1000), '1 L');
    assert.equal(formatAmount(1500), '1,5 L');
    assert.equal(formatAmount(2250), '2,25 L');
  });

  it('ετικέτα συσκευασίας', () => {
    assert.equal(packageLabel(1000), 'Μπουκάλι 1 L');
    assert.equal(packageLabel(750), 'Μπουκάλι 750 ml');
  });
});

describe('σύνοψη ανά προϊόν', () => {
  it('αθροίζει ανά προϊόν και μετρά όσα επιστρέφουν', () => {
    const [a, b] = summarizeBottles([
      bottle('1', 'Α', 1000, 0.5),
      bottle('2', 'Α', 1000, 0),
      bottle('3', 'Β', 750, 1),
    ]);
    assert.deepEqual(
      { consumed: a.consumed, bottles: a.bottles, returning: a.returning },
      { consumed: 1500, bottles: 2, returning: 1 }
    );
    assert.deepEqual(
      { consumed: b.consumed, bottles: b.bottles, returning: b.returning },
      { consumed: 0, bottles: 1, returning: 1 }
    );
  });

  it('μπουκάλι χωρίς τιμή δεν μετρά στην κατανάλωση ούτε στην επιστροφή', () => {
    const [a] = summarizeBottles([bottle('1', 'Α', 1000, null)]);
    assert.deepEqual({ consumed: a.consumed, bottles: a.bottles, returning: a.returning }, { consumed: 0, bottles: 1, returning: 0 });
  });

  it('«Μπουκάλι i/n» μόνο όταν υπάρχουν πολλά από το ίδιο', () => {
    const labels = bottleLabels([bottle('1', 'Α', 1000, null), bottle('2', 'Β', 750, null), bottle('3', 'Α', 1000, null)]);
    assert.equal(labels.get('1'), 'Μπουκάλι 1/2');
    assert.equal(labels.get('3'), 'Μπουκάλι 2/2');
    assert.equal(labels.get('2'), null);
  });
});

// Οι ίδιες περιπτώσεις πρέπει να ισχύουν και στον client και στον server.
for (const [name, check] of [
  ['client', anomalyAverage],
  ['server', serverAnomalyAverage],
] as const) {
  describe(`ανωμαλία (${name})`, () => {
    it('όχι με λιγότερες από 3 προηγούμενες εργασίες', () => {
      assert.equal(check(9999, []), null);
      assert.equal(check(9999, [100, 100]), null);
    });

    it('ναι πάνω από 1,5× τον μέσο όρο, με τον μέσο όρο', () => {
      assert.equal(check(151, [100, 100, 100]), 100);
    });

    it('όχι ακριβώς στο 1,5× ούτε από κάτω', () => {
      assert.equal(check(150, [100, 100, 100]), null);
      assert.equal(check(100, [100, 100, 100]), null);
    });

    it('μετρούν μόνο οι τελευταίες 10 εργασίες', () => {
      const history = [10000, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100];
      assert.equal(check(200, history), 100);
    });
  });
}

describe('ίδιες ρυθμίσεις σε client και server', () => {
  it('JOB_CONFIG', () => assert.deepEqual(SERVER_CONFIG, JOB_CONFIG));
});

describe('ιστορικό τοποθεσίας', () => {
  it('server: σύνολα, ανωμαλία και νέο ιστορικό έως 10', () => {
    const totals = totalsByProduct([
      { productId: 'Α', productName: 'Α', consumedAmount: 500 },
      { productId: 'Α', productName: 'Α', consumedAmount: 500 },
      { productId: 'Β', productName: 'Β', consumedAmount: null },
    ]);
    assert.equal(totals.find((t) => t.productId === 'Α')?.consumed, 1000);
    const past = Array.from({ length: 10 }, () => 100);
    const { anomalies, history } = applyTotals(totals, { Α: past });
    assert.deepEqual(anomalies.map((a) => [a.productId, a.average]), [['Α', 100]]);
    assert.equal(history.Α.length, 10);
    assert.equal(history.Α.at(-1), 1000);
    assert.deepEqual(history.Β, [0]);
  });

  it('local mode: μόνο ολοκληρωμένες εργασίες της τοποθεσίας που χρησιμοποίησαν το προϊόν', () => {
    const jobs = [
      { id: 'j1', locationId: 'L', status: 'submitted', checkoutAt: 2 },
      { id: 'j2', locationId: 'L', status: 'submitted', checkoutAt: 1 },
      { id: 'j3', locationId: 'L', status: 'in_progress' },
      { id: 'j4', locationId: 'Άλλη', status: 'submitted', checkoutAt: 3 },
      { id: 'j5', locationId: 'L', status: 'submitted', checkoutAt: 4 },
    ];
    const bottles = [
      { jobId: 'j1', productId: 'Α', consumedAmount: 100 },
      { jobId: 'j1', productId: 'Α', consumedAmount: 50 },
      { jobId: 'j2', productId: 'Α', consumedAmount: 200 },
      { jobId: 'j3', productId: 'Α', consumedAmount: 999 },
      { jobId: 'j4', productId: 'Α', consumedAmount: 999 },
      { jobId: 'j5', productId: 'Β', consumedAmount: 999 },
    ];
    assert.deepEqual(historyFromJobs(jobs, bottles, 'L', 'Α'), [200, 150]);
    assert.deepEqual(historyFromJobs(jobs, bottles, 'L', 'Α', 'j1'), [200]);
  });
});

describe('ροή τριών βημάτων', () => {
  it('το βήμα προκύπτει από την κατάσταση της εργασίας', () => {
    assert.equal(jobStep(undefined, null, false), 1);
    assert.equal(jobStep('assigned', null, false), 1);
    assert.equal(jobStep('in_progress', null, false), 2);
    assert.equal(jobStep('submitted', 'summary', true), 1);
  });

  it('πίσω στο check-in και μπροστά στη σύνοψη, μόνο αν το check-out είναι έτοιμο', () => {
    assert.equal(jobStep('in_progress', 'checkin', true), 1);
    assert.equal(jobStep('in_progress', 'summary', true), 3);
    assert.equal(jobStep('in_progress', 'summary', false), 2);
    assert.equal(jobStep('assigned', 'checkin', false), 1);
  });

  it('έτοιμο check-out: όλα με τιμή, φωτογραφία αν απαιτείται, τουλάχιστον ένα μπουκάλι', () => {
    const done = [bottle('a', 'p', 1000, 0.5), bottle('b', 'p', 1000, 0)];
    assert.equal(isCheckoutReady(done, true), true);
    assert.equal(isCheckoutReady(done, false), false);
    assert.equal(isCheckoutReady(done, false, { ...JOB_CONFIG, requireCheckoutPhoto: false }), true);
    assert.equal(isCheckoutReady([...done, bottle('c', 'p', 1000, null)], true), false);
    assert.equal(isCheckoutReady([], true), false);
  });

  it('επιστρέφουν μόνο όσα έχουν κάτι μέσα και έχουν τιμή', () => {
    assert.equal(
      returningCount([bottle('a', 'p', 1000, 1), bottle('b', 'p', 1000, 0.25), bottle('c', 'p', 1000, 0), bottle('d', 'p', 1000, null)]),
      2
    );
  });

  it('στη διόρθωση φεύγει πρώτα μπουκάλι χωρίς τιμή, αλλιώς το τελευταίο', () => {
    const first = bottle('a', 'p', 1000, 0.5);
    const empty = bottle('b', 'p', 1000, null);
    const last = bottle('c', 'p', 1000, 0);
    assert.equal(bottleToRemove([first, empty, last]), empty);
    assert.equal(bottleToRemove([first, last]), last);
    assert.equal(bottleToRemove([]), undefined);
  });

  it('διάρκεια σε λεπτά και ώρες, στα ελληνικά', () => {
    const minute = 60000;
    assert.equal(formatDuration(0, 30000), 'Μόλις τώρα');
    assert.equal(formatDuration(0, minute), '1 λεπτό');
    assert.equal(formatDuration(0, 45 * minute), '45 λεπτά');
    assert.equal(formatDuration(0, 60 * minute), '1 ώρα');
    assert.equal(formatDuration(0, 135 * minute), '2 ώρες 15 λεπτά');
    assert.equal(formatDuration(minute, 0), 'Μόλις τώρα');
  });

  it('το πρόχειρο κρατά μόνο θετικούς ακέραιους, μέχρι το όριο', () => {
    assert.deepEqual(parseCheckinDraft('{"a":2,"b":0,"c":-1,"d":1.5,"e":"3"}'), { a: 2 });
    assert.deepEqual(parseCheckinDraft('{"a":999}'), { a: MAX_BOTTLES_PER_PRODUCT });
    assert.deepEqual(parseCheckinDraft(''), {});
    assert.deepEqual(parseCheckinDraft('όχι json'), {});
    assert.deepEqual(parseCheckinDraft('[1,2]'), {});
  });

  it('το πρόχειρο αλλάζει κατά ένα και το μηδέν βγάζει το προϊόν', () => {
    assert.deepEqual(changeDraftCount({}, 'a', 1), { a: 1 });
    assert.deepEqual(changeDraftCount({ a: 1, b: 2 }, 'b', 1), { a: 1, b: 3 });
    assert.deepEqual(changeDraftCount({ a: 1, b: 2 }, 'a', -1), { b: 2 });
    assert.deepEqual(changeDraftCount({ a: MAX_BOTTLES_PER_PRODUCT }, 'a', 1), { a: MAX_BOTTLES_PER_PRODUCT });
  });
});