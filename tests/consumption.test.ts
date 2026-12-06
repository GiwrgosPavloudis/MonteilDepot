// Υπολογισμός κατανάλωσης και ανωμαλίας. Τρέχει με `npm test` (node --test, χωρίς dependencies).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  anomalyAverage,
  bottleLabels,
  bottleCost,
  bottleToRemove,
  changeDraftCount,
  consumedAmount,
  costOfProducts,
  formatAmount,
  formatCost,
  formatDuration,
  formatJobPeriod,
  groupCheckinProducts,
  isCheckoutReady,
  isValidFraction,
  isValidPackageSize,
  JOB_CONFIG,
  jobStep,
  MAX_BOTTLES_PER_PRODUCT,
  PACKAGE_SIZE_CHIPS,
  PACKAGE_SIZE_MAX,
  PACKAGE_SIZE_MIN,
  packageLabel,
  parseCheckinDraft,
  parseLastSizes,
  parsePackageSize,
  periodBounds,
  consumedFor,
  finishedLabel,
  liquidTotals,
  pieceText,
  productCost,
  rejectedBottlesMessage,
  returningCount,
  returningText,
  usageOf,
  sortBottles,
  summarizeBottles,
  workerSizeSuggestions,
} from '../src/lib/consumption.ts';
import {
  anomalyAverage as serverAnomalyAverage,
  applyTotals,
  bottleCost as serverBottleCost,
  costOfProducts as serverCostOfProducts,
  productCost as serverProductCost,
  isMissingPhoto,
  JOB_CONFIG as SERVER_CONFIG,
  totalsByProduct,
} from '../functions/src/jobs-logic.ts';
import { inferMeasureMode, parseMeasureMode } from '../src/lib/measure.ts';
import { isRowComplete, rowsToAssigned } from '../src/lib/assignedRows.ts';
import { assignedProductsText, draftFromAssigned, formatAssignedProduct, parseAssignedProducts } from '../src/lib/consumption.ts';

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

describe('τρόπος μέτρησης', () => {
  it('αρχική τιμή: εξοπλισμός, τεμάχιο ή υγρό', () => {
    const cases: Array<[string, string, number | undefined, string]> = [
      ['Κάδος με ρόδες', 'Σακούλες', 240000, 'equipment'],
      ['Κουβάς με στίφτη', 'Σκούπες', 25000, 'equipment'],
      ['Σκούπα χειρός', 'Σκούπες', undefined, 'equipment'],
      ['Σφουγγαρίστρα με κρόσσι', 'Σκούπες', undefined, 'equipment'],
      ['Τηλεσκοπικό κοντάρι', 'Τζάμια', undefined, 'equipment'],
      ['Σκάλα αλουμινίου', 'Βοηθητικά', undefined, 'equipment'],
      ['Καρότσι καθαριότητας', 'Βοηθητικά', undefined, 'equipment'],
      ['Βούρτσα χειρός', 'Πανιά', undefined, 'equipment'],
      ['Κενές φιάλες ψεκασμού', 'Βοηθητικά', 750, 'equipment'],
      ['Θήκη χαρτιού ή σαπουνιού', 'Χαρτικά', undefined, 'equipment'],
      ['Απολυμαντικά μαντηλάκια', 'Απολυμαντικά', undefined, 'piece'],
      ['Βιομηχανικό ρολό', 'Χαρτικά', 3000, 'piece'],
      ['Αποσμητικά λεκάνης', 'Χαρτικά', undefined, 'piece'],
      ['Μικρές σακούλες κάδων', 'Σακούλες', undefined, 'piece'],
      ['Καλύμματα παπουτσιών', 'Προστασία', undefined, 'piece'],
      ['Σφουγγάρια μελαμίνης', 'Πανιά', undefined, 'piece'],
      ['Γάντια νιτριλίου', 'Προστασία', undefined, 'piece'],
      ['Χλωρίνη', 'Απολυμαντικά', 4000, 'liquid'],
      ['Κρεμοσάπουνο', 'Χαρτικά', 4000, 'liquid'],
      ['Νέο προϊόν', 'Υγρά και απορρυπαντικά καθαρισμού', undefined, 'liquid'],
      ['Υγρό τζαμιών', 'Άλλο', undefined, 'liquid'],
      ['Κάτι άλλο', 'Άλλο', 500, 'liquid'],
      ['Κάτι άλλο', 'Άλλο', undefined, 'piece'],
    ];
    cases.forEach(([name, category, packageSizeMl, expected]) => assert.equal(inferMeasureMode({ name, category, packageSizeMl }), expected, name));
  });

  it('χωρίς πεδίο ή με άγνωστη τιμή: Υγρό, όπως στα rules', () => {
    assert.equal(parseMeasureMode(undefined), 'liquid');
    assert.equal(parseMeasureMode('κάτι'), 'liquid');
    assert.equal(parseMeasureMode('piece'), 'piece');
    assert.equal(parseMeasureMode('equipment'), 'equipment');
  });
});

describe('τεμάχια σε εργασία', () => {
  const piece = (id: string, productId: string, remaining: number | null) => ({
    ...bottle(id, productId, 0, remaining),
    measureMode: 'piece' as const,
    consumedAmount: remaining === null ? null : 1 - remaining,
  });

  it('τελείωσε = 1, επέστρεψε = 0', () => {
    assert.equal(consumedFor(piece('a', 'p', 0), 0), 1);
    assert.equal(consumedFor(piece('a', 'p', 1), 1), 0);
    assert.equal(consumedFor(bottle('a', 'p', 1000, 0.5), 0.5), 500);
  });

  it('τα σύνολα γράφουν τεμ. και τελείωσε/επέστρεψε, ποτέ ml', () => {
    const [total] = summarizeBottles([piece('a', 'p', 0), piece('b', 'p', 1), piece('c', 'p', 1)]);
    assert.deepEqual({ measure: total.measure, consumed: total.consumed, finished: total.finished, returning: total.returning }, { measure: 'piece', consumed: 1, finished: 1, returning: 2 });
    assert.equal(pieceText(total), '1 τεμ. τελείωσε · 2 τεμ. επέστρεψαν');
    assert.equal(pieceText({ bottles: 2, finished: 2, returning: 0 }), '2 τεμ. τελείωσαν');
    assert.equal(pieceText({ bottles: 1, finished: 0, returning: 1 }), '1 τεμ. επέστρεψε');
    assert.equal(pieceText({ bottles: 3, finished: 0, returning: 0 }), '3 τεμ.');
  });

  it('το «Επιστρέφουν» μετρά χωριστά μπουκάλια και τεμάχια', () => {
    assert.equal(returningText([bottle('a', 'x', 1000, 0.5), piece('b', 'p', 1), piece('c', 'p', 0)]), '1 μπουκάλι · 1 τεμ.');
    assert.equal(returningText([piece('b', 'p', 1), piece('c', 'q', 1)]), '2 τεμ.');
    assert.equal(returningText([bottle('a', 'x', 1000, 0.5), bottle('b', 'x', 1000, 0.5)]), '2 μπουκάλια');
    assert.equal(returningText([bottle('a', 'x', 1000, 0), piece('b', 'p', 1)]), '0 μπουκάλια · 1 τεμ.');
  });

  it('η ετικέτα γράφει «Τεμάχιο i/n»', () => {
    const labels = bottleLabels([piece('a', 'p', null), piece('b', 'p', null)]);
    assert.equal(labels.get('a'), 'Τεμάχιο 1/2');
    assert.equal(labels.get('b'), 'Τεμάχιο 2/2');
  });

  it('η αναφορά ενώνει ml και τεμάχια', () => {
    const rows = [{ ...bottle('a', 'x', 1000, 0.5), consumedAmount: 500 }, piece('b', 'p', 0), piece('c', 'p', 1)];
    assert.equal(usageOf(rows).text, '500 ml · 1 τεμ. τελείωσε · 1 τεμ. επέστρεψε');
    assert.equal(usageOf([piece('b', 'p', 0)]).text, '1 τεμ. τελείωσε');
  });

  it('κόστος: ολόκληρη η τιμή αν τελείωσε, 0 αν όχι, null χωρίς τιμή', () => {
    assert.equal(productCost(2, 5, undefined, 'piece'), 10);
    assert.equal(productCost(0, 5, undefined, 'piece'), 0);
    assert.equal(productCost(0, undefined, undefined, 'piece'), 0);
    assert.equal(productCost(1, undefined, undefined, 'piece'), null);
    assert.equal(productCost(500, 2, 1000), 1);
  });

  it('client και server υπολογίζουν ακριβώς το ίδιο', () => {
    const bottles = [
      { ...bottle('a', 'x', 1000, 0.5), consumedAmount: 500 },
      piece('b', 'p', 0),
      piece('c', 'p', 1),
      piece('d', 'q', 0),
      piece('e', 'r', 1),
    ];
    const prices = { x: 2, p: 5, r: 9 };
    const sizes = { x: 1000 };
    const client = summarizeBottles(bottles).map(({ productId, productName, consumed, measure }) => ({ productId, productName, consumed, measure }));
    const server = totalsByProduct(bottles);
    const byId = (rows: Array<{ productId: string }>) => [...rows].sort((a, b) => a.productId.localeCompare(b.productId));
    assert.deepEqual(byId(server).map((row) => [row.productId, row.consumed]), byId(client).map((row) => [row.productId, row.consumed]));
    const fromClient = costOfProducts(client, prices, sizes);
    assert.deepEqual(byId(serverCostOfProducts(server, prices, sizes).products), byId(fromClient.products));
    assert.equal(fromClient.costTotal, 1 + 5 + 0);
    assert.equal(fromClient.uncosted, 1);
    [[1, 5, undefined, 'piece'], [0, 5, undefined, 'piece'], [1, undefined, undefined, 'piece'], [500, 2, 1000, undefined]].forEach((args) => {
      const [consumed, price, size, measure] = args as [number, number | undefined, number | undefined, string | undefined];
      assert.equal(serverProductCost(consumed, price, size, measure), productCost(consumed, price, size, measure));
    });
  });

  it('η ανωμαλία και το ιστορικό αφορούν μόνο τα υγρά', () => {
    const totals = totalsByProduct([
      { productId: 'x', productName: 'Χ', consumedAmount: 900 },
      { productId: 'p', productName: 'Π', consumedAmount: 1, measureMode: 'piece' },
    ]);
    const { anomalies, history } = applyTotals(totals, { x: [100, 100, 100], p: [0, 0, 0] });
    assert.deepEqual(anomalies.map((a) => a.productId), ['x']);
    assert.deepEqual(history.p, [0, 0, 0]);
    assert.equal(history.x.length, 4);
    assert.equal(liquidTotals(summarizeBottles([piece('a', 'p', 0), bottle('b', 'x', 1000, 0)])).length, 1);
  });

  it('«Μεγέθη από εργάτες»: μόνο υγρά χωρίς μέγεθος', () => {
    const rows = [
      { productId: 'x', productName: 'Χ', packageSizeSnapshot: 750 },
      { productId: 'p', productName: 'Π', packageSizeSnapshot: 750 },
      { productId: 'e', productName: 'Ε', packageSizeSnapshot: 750 },
      { productId: 'x', productName: 'Χ', packageSizeSnapshot: 0, measureMode: 'piece' },
    ];
    const items = [
      { id: 'x', kind: 'consumable' },
      { id: 'p', kind: 'consumable', measureMode: 'piece' },
      { id: 'e', kind: 'consumable', measureMode: 'equipment' },
    ];
    assert.deepEqual(workerSizeSuggestions(rows, items), [{ productId: 'x', productName: 'Χ', sizes: [{ size: 750, bottles: 1 }] }]);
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

  it('missingPhoto: κοιτά τη διαδρομή της φωτογραφίας στο Storage του οργανισμού', () => {
    const required = { requireCheckoutPhoto: true };
    const path = 'organizations/org-a/jobPhotos/u1/j1/checkout.jpg';
    assert.equal(isMissingPhoto({ checkoutPhotoPath: path }, required), false);
    assert.equal(isMissingPhoto({}, required), true);
    assert.equal(isMissingPhoto({ checkoutPhotoPath: '' }, required), true);
    // Τραβήχτηκε και περιμένει να ανέβει: δεν λείπει.
    assert.equal(isMissingPhoto({ photoPending: true }, required), false);
    // Ένα παλιό download URL δεν μετρά ως φωτογραφία.
    assert.equal(isMissingPhoto({ checkoutPhotoUrl: 'https://example.com/x.jpg' } as never, required), true);
    // Με τη σημερινή ρύθμιση (false) δεν σημειώνεται ποτέ.
    assert.equal(SERVER_CONFIG.requireCheckoutPhoto, false);
    assert.equal(isMissingPhoto({}), false);
  });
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

  it('έτοιμο check-out: όλα με τιμή, τουλάχιστον ένα μπουκάλι, με ή χωρίς φωτογραφία', () => {
    const done = [bottle('a', 'p', 1000, 0.5), bottle('b', 'p', 1000, 0)];
    assert.equal(JOB_CONFIG.requireCheckoutPhoto, false);
    assert.equal(isCheckoutReady(done, true), true);
    assert.equal(isCheckoutReady(done, false), true);
    assert.equal(isCheckoutReady(done, false, { ...JOB_CONFIG, requireCheckoutPhoto: true }), false);
    assert.equal(isCheckoutReady([...done, bottle('c', 'p', 1000, null)], true), false);
    assert.equal(isCheckoutReady([], true), false);
  });

  it('«τελείωσε» μόνο για μπουκάλια με τιμή 0, όχι για όσα δεν έχουν τιμή', () => {
    const label = (...values: Array<number | null>) =>
      finishedLabel(summarizeBottles(values.map((value, i) => bottle(String(i), 'p', 1000, value)))[0]);
    assert.equal(label(0), 'τελείωσε');
    assert.equal(label(0, 0), 'τελείωσαν');
    assert.equal(label(0, 0.5), 'το 1 τελείωσε');
    assert.equal(label(0, 0, 1), 'τα 2 τελείωσαν');
    assert.equal(label(0.25), null);
    assert.equal(label(null), null);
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
    assert.deepEqual(
      parseCheckinDraft('{"a":{"count":2},"b":{"count":0},"c":{"count":-1},"d":{"count":1.5},"e":{"count":"3"},"f":2}'),
      { a: { count: 2 } }
    );
    assert.deepEqual(parseCheckinDraft('{"a":{"count":999}}'), { a: { count: MAX_BOTTLES_PER_PRODUCT } });
    assert.deepEqual(parseCheckinDraft('{"a":{"count":1,"size":750},"b":{"count":1,"size":10}}'), { a: { count: 1, size: 750 }, b: { count: 1 } });
    assert.deepEqual(parseCheckinDraft(''), {});
    assert.deepEqual(parseCheckinDraft('όχι json'), {});
    assert.deepEqual(parseCheckinDraft('[1,2]'), {});
  });

  it('το πρόχειρο αλλάζει κατά ένα και το μηδέν βγάζει το προϊόν', () => {
    assert.deepEqual(changeDraftCount({}, 'a', 1), { a: { count: 1 } });
    assert.deepEqual(changeDraftCount({ a: { count: 1 }, b: { count: 2 } }, 'b', 1), { a: { count: 1 }, b: { count: 3 } });
    assert.deepEqual(changeDraftCount({ a: { count: 1 }, b: { count: 2 } }, 'a', -1), { b: { count: 2 } });
    assert.deepEqual(changeDraftCount({ a: { count: MAX_BOTTLES_PER_PRODUCT } }, 'a', 1), { a: { count: MAX_BOTTLES_PER_PRODUCT } });
  });

  it('το μέγεθος μπαίνει με την πρώτη προσθήκη και κρατιέται στις επόμενες', () => {
    const first = changeDraftCount({}, 'a', 1, 750);
    assert.deepEqual(first, { a: { count: 1, size: 750 } });
    assert.deepEqual(changeDraftCount(first, 'a', 1), { a: { count: 2, size: 750 } });
    assert.deepEqual(changeDraftCount({ a: { count: 2, size: 750 } }, 'a', -1), { a: { count: 1, size: 750 } });
  });
});

describe('μέγεθος συσκευασίας από τον εργάτη', () => {
  it('δέχεται μόνο ακέραια ml μέσα στα όρια', () => {
    for (const size of [50, 500, 750, 1000, 4000, 20000]) assert.equal(isValidPackageSize(size), true, String(size));
    for (const size of [49, 20001, 750.5, 0, -500, NaN, '750', null, undefined]) assert.equal(isValidPackageSize(size), false, String(size));
  });

  it('τα chips είναι σε ml και όλα έγκυρα', () => {
    assert.deepEqual([...PACKAGE_SIZE_CHIPS], [500, 750, 1000, 4000]);
    assert.equal(PACKAGE_SIZE_CHIPS.every(isValidPackageSize), true);
  });

  it('το «Άλλο» στρογγυλεύει σε ακέραιο και απορρίπτει ό,τι είναι εκτός ορίων', () => {
    assert.equal(parsePackageSize('750'), 750);
    assert.equal(parsePackageSize('750.5'), 751);
    assert.equal(parsePackageSize('750,4'), 750);
    assert.equal(parsePackageSize(' 1000 '), 1000);
    assert.equal(parsePackageSize('49'), null);
    assert.equal(parsePackageSize('20001'), null);
    assert.equal(parsePackageSize('abc'), null);
    assert.equal(parsePackageSize(''), null);
  });

  it('τα όρια είναι ίδια με των firestore.rules', () => {
    const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
    assert.match(rules, new RegExp(`size is int && size >= ${PACKAGE_SIZE_MIN} && size <= ${PACKAGE_SIZE_MAX}`));
  });

  it('το τελευταίο μέγεθος κρατά μόνο έγκυρες τιμές', () => {
    assert.deepEqual(parseLastSizes('{"a":750,"b":10,"c":"500"}'), { a: 750 });
    assert.deepEqual(parseLastSizes('όχι json'), {});
  });

  it('η ανωμαλία μετρά ml ανά προϊόν, όποιο κι αν είναι το μέγεθος', () => {
    const [total] = summarizeBottles([bottle('a', 'p', 750, 0), bottle('b', 'p', 4000, 0.75)]);
    assert.equal(total.consumed, 1750);
    assert.equal(anomalyAverage(total.consumed, [400, 400, 400]), 400);
    assert.equal(anomalyAverage(500, [400, 400, 400]), null);
  });
});

describe('σειρά προϊόντων στο check-in', () => {
  const product = (id: string, name: string, usageActive = false) => ({ id, name, usageActive });
  const names = (list: Array<{ name: string }>) => list.map((p) => p.name);

  it('πρώτα του έργου, μετά τα ενεργά, μετά τα υπόλοιπα, αλφαβητικά σε κάθε ομάδα', () => {
    const { used, active, others } = groupCheckinProducts(
      [product('1', 'Ωμέγα'), product('2', 'Βήτα', true), product('3', 'Άλφα'), product('4', 'Γάμμα', true), product('5', 'Ζήτα'), product('6', 'Δέλτα')],
      new Set(['5', '1'])
    );
    assert.deepEqual(names(used), ['Ζήτα', 'Ωμέγα']);
    assert.deepEqual(names(active), ['Βήτα', 'Γάμμα']);
    assert.deepEqual(names(others), ['Άλφα', 'Δέλτα']);
  });

  it('είδος του έργου που είναι και ενεργό μετρά μία φορά, στην πρώτη ομάδα', () => {
    const { used, active, others } = groupCheckinProducts([product('1', 'Β', true), product('2', 'Α', true)], new Set(['1']));
    assert.deepEqual(names(used), ['Β']);
    assert.deepEqual(names(active), ['Α']);
    assert.deepEqual(others, []);
  });
});

describe('κόστος υλικών', () => {
  it('κόστος = ποσότητα × τιμή / επίσημο μέγεθος', () => {
    assert.equal(bottleCost(1000, 2.4, 1000), 2.4);
    assert.equal(bottleCost(375, 2.4, 750), 1.2);
    assert.equal(bottleCost(0, 2.4, 1000), 0);
  });

  it('χωρίς τιμή ή επίσημο μέγεθος: null', () => {
    assert.equal(bottleCost(500, undefined, 1000), null);
    assert.equal(bottleCost(500, 0, 1000), null);
    assert.equal(bottleCost(500, 2.4, undefined), null);
    assert.equal(bottleCost(500, 2.4, 0), null);
    assert.equal(bottleCost(null, 2.4, 1000), null);
  });

  it('ο server υπολογίζει ακριβώς το ίδιο', () => {
    const totals = [
      { productId: 'a', productName: 'Α', consumed: 1125 },
      { productId: 'b', productName: 'Β', consumed: 333 },
      { productId: 'c', productName: 'Γ', consumed: 100 },
      { productId: 'd', productName: 'Δ', consumed: 50 },
    ];
    const prices = { a: 2.4, b: 3.33, d: 1 };
    const sizes = { a: 750, b: 1000, c: 500 };
    assert.deepEqual(costOfProducts(totals, prices, sizes), serverCostOfProducts(totals, prices, sizes));
    assert.equal(serverBottleCost(375, 2.4, 750), bottleCost(375, 2.4, 750));
  });

  it('το σύνολο αθροίζει όσα υπολογίζονται και μετρά τα υπόλοιπα', () => {
    const totals = [
      { productId: 'a', productName: 'Α', consumed: 1000 },
      { productId: 'b', productName: 'Β', consumed: 500 },
      { productId: 'c', productName: 'Γ', consumed: 500 },
    ];
    const result = costOfProducts(totals, { a: 2, b: 4 }, { a: 1000, b: 1000 });
    assert.equal(result.costTotal, 4);
    assert.equal(result.uncosted, 1);
    assert.equal(result.products[2].cost, null);
  });

  it('χωρίς κανένα υπολογίσιμο προϊόν το σύνολο είναι null, όχι 0', () => {
    const result = costOfProducts([{ productId: 'a', productName: 'Α', consumed: 1 }], {}, {});
    assert.equal(result.costTotal, null);
    assert.equal(result.uncosted, 1);
  });

  it('στρογγυλοποίηση μόνο στην εμφάνιση', () => {
    assert.equal(bottleCost(1, 1, 3), 1 / 3);
    assert.equal(formatCost(1 / 3), '0,33 €');
    assert.equal(formatCost(1.2), '1,20 €');
    assert.equal(formatCost(1234.5), '1.234,50 €');
    assert.equal(formatCost(0), '0,00 €');
    assert.equal(formatCost(null), '—');
    assert.equal(formatCost(undefined), '—');
  });

  it('περίοδος: το «Έως» μετρά ολόκληρη την ημέρα', () => {
    const { start, end } = periodBounds('2026-11-02', '2026-11-03');
    assert.equal(start, new Date(2026, 10, 2).getTime());
    assert.equal(end, new Date(2026, 10, 4).getTime());
    assert.equal(new Date(2026, 10, 3, 23, 59).getTime() < end, true);
    assert.deepEqual(periodBounds('', ''), { start: -Infinity, end: Infinity });
  });
});

describe('λεπτομέρειες εργασίας', () => {
  const athens = 'Europe/Athens';
  const at = (day: number, hour: number, minute: number) => Date.UTC(2026, 10, day, hour - 2, minute);

  it('ημερομηνία, ώρες έναρξης–υποβολής και διάρκεια', () => {
    assert.equal(formatJobPeriod(at(7, 10, 30), at(7, 12, 15), athens), '7 Νοεμβρίου 2026 · 10:30–12:15 · 1 ώρα 45 λεπτά');
  });

  it('κάτω από ένα λεπτό δεν γράφει «Μόλις τώρα» για παλιά εργασία', () => {
    assert.equal(formatJobPeriod(at(7, 10, 30), at(7, 10, 30) + 20000, athens), '7 Νοεμβρίου 2026 · 10:30–10:30 · Κάτω από 1 λεπτό');
  });

  it('εργασία που περνά τα μεσάνυχτα γράφει και τις δύο ημερομηνίες', () => {
    assert.equal(formatJobPeriod(at(7, 23, 30), at(8, 1, 0), athens), '7 Νοεμβρίου 2026 23:30 – 8 Νοεμβρίου 2026 01:00 · 1 ώρα 30 λεπτά');
  });

  it('χωρίς κάποια ώρα δείχνει όποια υπάρχει', () => {
    assert.equal(formatJobPeriod(at(7, 10, 30), undefined, athens), '7 Νοεμβρίου 2026 · Έναρξη 10:30');
    assert.equal(formatJobPeriod(undefined, at(7, 12, 15), athens), '7 Νοεμβρίου 2026 · Υποβολή 12:15');
    assert.equal(formatJobPeriod(undefined, undefined, athens), '');
  });

  it('τα μπουκάλια κατά προϊόν και μετά με σειρά προσθήκης', () => {
    const row = (id: string, productName: string, createdAt: number) => ({ ...bottle(id, productName, 1000, null), productName, createdAt });
    const sorted = sortBottles([row('c', 'Χλωρίνη', 2), row('b', 'Χλωρίνη', 1), row('a', 'Ακουα', 9), row('e', 'Χλωρίνη', 2), row('d', 'Χλωρίνη', 2)]);
    assert.deepEqual(sorted.map((b) => b.id), ['a', 'b', 'c', 'd', 'e']);
  });
});

describe('μεγέθη από εργάτες', () => {
  const b = (productId: string, size: number) => ({ productId, productName: productId, packageSizeSnapshot: size });

  it('μόνο είδη χωρίς συσκευασία, το πιο συχνό μέγεθος πρώτο', () => {
    const list = workerSizeSuggestions(
      [b('χωρίς', 1000), b('χωρίς', 750), b('χωρίς', 750), b('με', 500), b('μηχανή', 500), b('σβησμένο', 500)],
      [{ id: 'χωρίς', kind: 'consumable' }, { id: 'με', kind: 'consumable', packageSizeMl: 500 }, { id: 'μηχανή', kind: 'machine' }]
    );
    assert.deepEqual(list, [
      { productId: 'χωρίς', productName: 'χωρίς', sizes: [{ size: 750, bottles: 2 }, { size: 1000, bottles: 1 }] },
    ]);
  });

  it('μήνυμα απόρριψης με το όνομα και το πλήθος', () => {
    assert.equal(rejectedBottlesMessage(['Χλωρίνη']), 'Το «Χλωρίνη» δεν αποθηκεύτηκε. Πρόσθεσέ το ξανά.');
    assert.equal(rejectedBottlesMessage(['Χλωρίνη', 'Χλωρίνη', 'Κερί']), '3 μπουκάλια δεν αποθηκεύτηκαν (Χλωρίνη, Κερί). Πρόσθεσέ τα ξανά.');
  });
});

describe('προϊόντα ανάθεσης', () => {
  const items = [
    { id: 'a', name: 'Σαπούνι', kind: 'consumable', packageSizeMl: 1000 },
    { id: 'b', name: 'Απορρυπαντικό', kind: 'consumable' },
    { id: 'c', name: 'Σφουγγάρι', kind: 'consumable', measureMode: 'piece' },
    { id: 'd', name: 'Σκούπα', kind: 'consumable', measureMode: 'equipment' },
    { id: 'e', name: 'Μηχάνημα', kind: 'machine' },
  ] as never[];

  it('parser: κρατά έγκυρες γραμμές, χωρίς διπλά και χωρίς κακά μεγέθη', () => {
    const parsed = parseAssignedProducts([
      { productId: 'a', productName: 'Σαπούνι', count: 2, sizeMl: 1000 },
      { productId: 'a', productName: 'Διπλό', count: 1 },
      { productId: 'b', productName: 'Χ', count: 0 },
      { productId: 'c', productName: 'Σφουγγάρι', count: 3, sizeMl: 5 },
      'x',
    ]);
    assert.deepEqual(parsed, [
      { productId: 'a', productName: 'Σαπούνι', count: 2, sizeMl: 1000 },
      { productId: 'c', productName: 'Σφουγγάρι', count: 3 },
    ]);
    assert.equal(parseAssignedProducts(undefined), undefined);
    assert.equal(parseAssignedProducts([]), undefined);
  });

  it('κείμενα', () => {
    assert.equal(formatAssignedProduct({ productId: 'a', productName: 'Σαπούνι', count: 2, sizeMl: 1000 }), '2 × Σαπούνι · 1 L');
    assert.equal(formatAssignedProduct({ productId: 'c', productName: 'Σφουγγάρι', count: 3 }), '3 × Σφουγγάρι');
    assert.equal(assignedProductsText(1), '1 προϊόν');
    assert.equal(assignedProductsText(3), '3 προϊόντα');
  });

  it('προσυμπλήρωση check-in: το μέγεθος του είδους υπερισχύει, ο εξοπλισμός και οι ανύπαρκτοι αγνοούνται', () => {
    const draft = draftFromAssigned(
      [
        { productId: 'a', productName: 'Σαπούνι', count: 2, sizeMl: 500 },
        { productId: 'b', productName: 'Απορρυπαντικό', count: 1, sizeMl: 750 },
        { productId: 'c', productName: 'Σφουγγάρι', count: 3 },
        { productId: 'd', productName: 'Σκούπα', count: 1 },
        { productId: 'z', productName: 'Διαγράφηκε', count: 1 },
      ],
      items
    );
    assert.deepEqual(draft, { a: { count: 2 }, b: { count: 1, size: 750 }, c: { count: 3 } });
    assert.deepEqual(draftFromAssigned(undefined, items), {});
  });

  it('φόρμα: υγρό χωρίς συσκευασία θέλει μέγεθος, και το μέγεθος του είδους γράφεται ως έχει', () => {
    const row = (productId: string, count: number, size = '') => ({ key: 1, productId, count, size });
    assert.equal(isRowComplete(row('a', 2), items), true);
    assert.equal(isRowComplete(row('b', 2), items), false);
    assert.equal(isRowComplete(row('b', 2, '1000'), items), true);
    assert.equal(isRowComplete(row('b', 21, '1000'), items), false);
    assert.equal(isRowComplete(row('c', 1), items), true);
    assert.equal(isRowComplete(row('d', 1), items), false);
    assert.equal(isRowComplete(row('e', 1), items), false);
    assert.deepEqual(rowsToAssigned([row('a', 2, '500'), row('b', 1, '750'), row('c', 3)], items), [
      { productId: 'a', productName: 'Σαπούνι', count: 2, sizeMl: 1000 },
      { productId: 'b', productName: 'Απορρυπαντικό', count: 1, sizeMl: 750 },
      { productId: 'c', productName: 'Σφουγγάρι', count: 3 },
    ]);
  });
});

