// Εισαγωγή αρχείων: πραγματικό PDF (fixture) μέσω pdf.js, τεχνητές γραμμές PDF για τις οριακές
// περιπτώσεις, και CSV/JSON/Word. Τρέχει με `npm test`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';

import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import {
  extractPackageSizeMl,
  IMPORT_TEMPLATE_HEADERS,
  parseImport,
  parsePrice,
  pdfRowsToParsedImport,
  tablesToParsedImport,
} from '../src/lib/importFile.ts';
import type { ParsedImport } from '../src/lib/importFile.ts';
import { extractRowsFromDocument } from '../src/lib/pdf.ts';
import type { PdfRowData } from '../src/lib/pdf.ts';

const LIQUIDS = 'Υγρά και απορρυπαντικά';
const PAPER = 'Χαρτικά και εξοπλισμός';
const EXPECTED: Array<[string, string]> = [
  ['Χλωρίνη παχύρρευστη 750ml', LIQUIDS],
  ['Υγρό τζαμιών 1L', LIQUIDS],
  ['Υγρό δαπέδου 1 lt', LIQUIDS],
  ['Απολυμαντικό επιφανειών 4 λίτρα', LIQUIDS],
  ['Σκόνη πλυντηρίου 5kg', LIQUIDS],
  ['Απορρυπαντικό βιομηχανικό 4x5L', LIQUIDS],
  ['Κρεμοσάπουνο', LIQUIDS],
  ['Αποσκληρυντικό', LIQUIDS],
  ['Σετ καθαρισμού 500ml + 1L', LIQUIDS],
  ['Γυαλιστικό επίπλων', LIQUIDS],
  ['Χαρτί υγείας 8 τεμ.', PAPER],
  ['Χειροπετσέτες ζιγκ-ζαγκ', PAPER],
  ['Σφουγγαρίστρα με κρόσσι', PAPER],
  ['Γάντια νιτριλίου Μ', PAPER],
];

describe('PDF: δοκιμαστικός κατάλογος', () => {
  let result: ParsedImport;

  before(async () => {
    const data = new Uint8Array(readFileSync(new URL('./fixtures/katalogos-dokimi.pdf', import.meta.url)));
    const doc = await getDocument({ data, useSystemFonts: true, verbosity: 0 }).promise;
    result = pdfRowsToParsedImport(await extractRowsFromDocument(doc));
  });

  it('14 είδη, με σωστά ονόματα και κατηγορίες', () => {
    assert.equal(result.error, null);
    assert.deepEqual(
      result.items.map((item) => [item.name, item.category]),
      EXPECTED
    );
  });

  it('τιμές χωρίς τη στήλη αξίας, και μεγέθη από όνομα ή στήλη', () => {
    assert.deepEqual(
      result.items.map((item) => [item.price, item.packageSizeMl, item.sizeFromKg]),
      [
        [1.2, 750, undefined],
        [2.4, 1000, undefined],
        [3.15, 1000, undefined],
        [12.9, 4000, undefined],
        [18.5, 5000, true],
        [1234.5, 20000, undefined],
        [1.85, 500, undefined],
        [9.9, 10000, undefined],
        [6, undefined, undefined],
        [undefined, undefined, undefined],
        [3.6, undefined, undefined],
        [21, undefined, undefined],
        [4.75, undefined, undefined],
        [undefined, undefined, undefined],
      ]
    );
  });

  it('τιμή που δεν είναι αριθμός: χωρίς τιμή, με προειδοποίηση', () => {
    assert.equal(result.warnings.some((warning) => warning.includes('κατόπιν ζήτησης')), true);
  });

  it('πλήθος ανά ενότητα', () => {
    assert.deepEqual(result.sections, [
      { title: LIQUIDS, items: 10 },
      { title: PAPER, items: 4 },
    ]);
  });

  it('οι γραμμές ΣΥΝΟΛΟ και ΦΠΑ δεν γίνονται είδη και φαίνονται στα αγνοημένα', () => {
    assert.equal(result.items.some((item) => /ΣΥΝΟΛΟ|ΦΠΑ/.test(item.name)), false);
    const totals = result.ignored.filter((entry) => entry.reason === 'γραμμή συνόλων');
    assert.equal(totals.length, 2);
    assert.match(totals[0].text, /ΣΥΝΟΛΟ/);
    assert.match(totals[1].text, /ΦΠΑ/);
  });

  it('οι γραμμές του αρχείου δεν κρύβουν απώλειες', () => {
    assert.equal(result.rows, 16);
    assert.equal(result.skipped, 2);
    assert.equal(result.ignored.length, result.skipped);
  });

  it('το «Σετ» με δύο μεγέθη είναι είδος, αλλά ύποπτο όνομα', () => {
    assert.deepEqual(result.suspect, [{ name: 'Σετ καθαρισμού 500ml + 1L', reason: 'μοιάζει με δύο ενωμένα είδη' }]);
  });
});

// Στήλες: Α/Α (x=40), Όνομα (x=80), Ποσότητα (x=300), Τιμή (x=400). Το y μεγαλώνει προς τα πάνω.
const cell = (text: string, x: number, width = text.length * 5) => ({ text, x, width, size: 10 });
const line = (y: number, cells: Array<ReturnType<typeof cell>>, page = 1): PdfRowData => ({ page, y, cells });
const HEADER = line(700, [cell('Α/Α', 40), cell('Όνομα', 80), cell('Ποσότητα', 300), cell('Τιμή', 400)]);
const row = (y: number, id: string, name: string, qty = '5') =>
  line(y, [cell(id, 40), cell(name, 80), cell(qty, 300), cell('1,20', 400)]);
const nameOnly = (y: number, name: string) => line(y, [cell(name, 80)]);
const parse = (rows: PdfRowData[]) => pdfRowsToParsedImport([HEADER, ...rows]);
const names = (result: ParsedImport) => result.items.map((item) => item.name);

describe('PDF: χωρισμός γραμμών', () => {
  it('κάθε γραμμή με όνομα είναι είδος, ακόμη κι αν οι άλλες στήλες είναι κενές', () => {
    const result = parse([row(670, '1', 'Α'), nameOnly(640, 'Β'), row(610, '3', 'Γ')]);
    assert.deepEqual(names(result), ['Α', 'Β', 'Γ']);
    assert.deepEqual(result.suspect, []);
  });

  it('πυκνός πίνακας: διαδοχικές γραμμές δεν ενώνονται ποτέ', () => {
    const result = parse([row(690, '1', 'Α'), row(678, '2', 'Β'), row(666, '3', 'Γ'), row(654, '4', 'Δ')]);
    assert.deepEqual(names(result), ['Α', 'Β', 'Γ', 'Δ']);
    assert.deepEqual(result.ignored, []);
  });

  it('γραμμές μόνο με όνομα ίσα ανάμεσα σε είδη: καμία ένωση, φαίνονται ως ασαφείς', () => {
    const result = parse([row(690, '1', 'Α'), nameOnly(678, 'Β'), row(666, '3', 'Γ'), nameOnly(654, 'Δ'), row(642, '5', 'Ε')]);
    assert.deepEqual(names(result), ['Α', 'Γ', 'Ε']);
    assert.deepEqual(result.ignored.map((entry) => [entry.text, entry.reason]), [
      ['Β', 'ασαφές σε ποιο είδος ανήκει'],
      ['Δ', 'ασαφές σε ποιο είδος ανήκει'],
    ]);
  });

  it('πραγματική συνέχεια: ίδια στήλη, πολύ κοντά, τίποτα αλλού, με προειδοποίηση', () => {
    const result = parse([row(670, '1', 'Υγρό πολύ'), nameOnly(658, 'μεγάλο'), row(630, '2', 'Β'), row(600, '3', 'Γ')]);
    assert.deepEqual(names(result), ['Υγρό πολύ μεγάλο', 'Β', 'Γ']);
    assert.deepEqual(result.joined, [{ name: 'Υγρό πολύ μεγάλο', lines: 2 }]);
    assert.deepEqual(result.suspect, []);
  });

  it('συνέχεια προς τα πάνω, όταν είναι σαφώς πιο κοντά στο από κάτω είδος', () => {
    const result = parse([row(680, '1', 'Α'), nameOnly(652, 'Υγρό πολύ'), row(640, '2', 'μεγάλο'), row(610, '3', 'Γ')]);
    assert.deepEqual(names(result), ['Α', 'Υγρό πολύ μεγάλο', 'Γ']);
    assert.deepEqual(result.joined, [{ name: 'Υγρό πολύ μεγάλο', lines: 2 }]);
  });

  it('στοίχιση στο κέντρο: όνομα πάνω και κάτω από τα δεδομένα', () => {
    const data = line(658, [cell('1', 40), cell('5', 300), cell('1,20', 400)]);
    const result = parse([nameOnly(670, 'Υγρό'), data, nameOnly(646, 'μεγάλο'), row(620, '2', 'Β'), row(590, '3', 'Γ')]);
    assert.deepEqual(names(result), ['Υγρό μεγάλο', 'Β', 'Γ']);
    assert.equal(result.items[0].quantity, 5);
  });

  it('στοίχιση στο κέντρο σε όλον τον πίνακα: καμία γραμμή δεν έχει όνομα και δεδομένα μαζί', () => {
    const group = (y: number, id: string, first: string, second: string) => [
      nameOnly(y, first),
      line(y - 12, [cell(id, 40), cell('5', 300), cell('1,20', 400)]),
      nameOnly(y - 24, second),
    ];
    const result = parse([...group(680, '1', 'Α1', 'Α2'), ...group(630, '2', 'Β1', 'Β2'), ...group(580, '3', 'Γ1', 'Γ2')]);
    assert.deepEqual(names(result), ['Α1 Α2', 'Β1 Β2', 'Γ1 Γ2']);
    assert.deepEqual(result.ignored, []);
  });

  it('ασαφές σε ποιο είδος ανήκει: δεν ενώνεται πουθενά και φαίνεται με τον λόγο', () => {
    const result = parse([row(670, '1', 'Α'), nameOnly(658, 'κάτι'), row(646, '2', 'Β'), row(616, '3', 'Γ'), row(586, '4', 'Δ')]);
    assert.deepEqual(names(result), ['Α', 'Β', 'Γ', 'Δ']);
    assert.deepEqual(result.ignored, [{ where: 'Σελίδα 1', text: 'κάτι', reason: 'ασαφές σε ποιο είδος ανήκει' }]);
    assert.deepEqual(result.suspect, [{ name: 'κάτι', reason: 'ασαφές σε ποιο είδος ανήκει' }]);
  });

  it('ποτέ δεν ενώνονται δύο γραμμές με δεδομένα, όσο κοντά κι αν είναι', () => {
    const result = parse([row(670, '1', 'Α'), row(658, '2', 'Β'), row(628, '3', 'Γ'), row(598, '4', 'Δ')]);
    assert.deepEqual(names(result), ['Α', 'Β', 'Γ', 'Δ']);
    assert.deepEqual(result.suspect, [{ name: 'Β', reason: 'ίσως συνέχεια του «Α»' }]);
  });

  it('κείμενο αριστερότερα από τα ονόματα του πίνακα: εκτός πίνακα', () => {
    const result = parse([row(670, '1', 'Α'), row(640, '2', 'Β'), line(612, [cell('ΟΔΗΓΙΕΣ ΠΑΡΑΔΟΣΗΣ:', 50)])]);
    assert.deepEqual(names(result), ['Α', 'Β']);
    assert.deepEqual(result.ignored.map((entry) => entry.reason), ['εκτός πίνακα']);
  });

  it('υποσημείωση κάτω από τον πίνακα: εκτός πίνακα, με τον λόγο', () => {
    const result = parse([row(670, '1', 'Α'), row(640, '2', 'Β'), nameOnly(500, 'Οι τιμές ισχύουν έως τις 31/12.')]);
    assert.deepEqual(names(result), ['Α', 'Β']);
    assert.equal(result.ignored[0].reason, 'εκτός πίνακα');
  });

  it('κείμενο πλάτους πολλών στηλών: εκτός στηλών, με τον λόγο', () => {
    const note = line(610, [cell('Παρατήρηση που πιάνει όλο το πλάτος του πίνακα', 80, 400)]);
    const result = parse([row(670, '1', 'Α'), row(640, '2', 'Β'), note]);
    assert.deepEqual(names(result), ['Α', 'Β']);
    assert.equal(result.ignored[0].reason, 'κείμενο εκτός στηλών');
  });

  it('μετά τα σύνολα μόνο πλήρης γραμμή συνεχίζει τον πίνακα', () => {
    const total = line(640, [cell('ΣΥΝΟΛΟ', 80), cell('100', 400)]);
    const result = parse([row(670, '1', 'Α'), total, nameOnly(610, 'Ευχαριστούμε'), row(580, '2', 'Β')]);
    assert.deepEqual(names(result), ['Α', 'Β']);
    assert.deepEqual(result.ignored.map((entry) => entry.reason), ['γραμμή συνόλων', 'εκτός πίνακα']);
  });

  it('δεδομένα χωρίς όνομα μακριά από είδος: χωρίς όνομα, με τον λόγο', () => {
    const orphan = line(640, [cell('99', 40), cell('7', 300), cell('2,00', 400)]);
    const result = parse([row(670, '1', 'Α'), orphan, row(610, '2', 'Β')]);
    assert.deepEqual(names(result), ['Α', 'Β']);
    assert.equal(result.ignored[0].reason, 'χωρίς όνομα');
  });

  it('το ίδιο όνομα δύο φορές: το δεύτερο φαίνεται ως υπάρχον', () => {
    const result = parse([row(670, '1', 'Α'), row(640, '2', 'Α'), row(610, '3', 'Β')]);
    assert.deepEqual(names(result), ['Α', 'Β']);
    assert.equal(result.skipped, 1);
    assert.equal(result.ignored[0].reason, 'υπάρχει ήδη');
  });
});

describe('PDF: συνέχεια κελιών σε πολλές στήλες', () => {
  // Όπως ο πραγματικός κατάλογος: Προϊόν, Χρήση, Συσκευασία, χωρίς Α/Α και κωδικό.
  const HEAD = line(700, [cell('Προϊόν', 63), cell('Χρήση', 219), cell('Συσκευασία', 420)]);
  const item = (y: number, name: string, usage: string, pack = '1 L') =>
    line(y, [cell(name, 63), cell(usage, 219), cell(pack, 420)]);
  const wrap = (y: number, name: string, usage?: string) =>
    line(y, [cell(name, 63), ...(usage ? [cell(usage, 219)] : [])]);
  const catalog = (rows: PdfRowData[]) => pdfRowsToParsedImport([HEAD, ...rows]);
  const usageOf = (result: ParsedImport) => result.items.map((entry) => entry.description);

  it('«Απολυμαντικό με τεταρτοταγή / αμμωνιακά άλατα»: πεζό γράμμα', () => {
    const result = catalog([
      item(670, 'Απολυμαντικό με τεταρτοταγή', 'Δάπεδα και επιφάνειες, π.χ. σε ιατρεία και'),
      wrap(657.2, 'αμμωνιακά άλατα', 'σχολεία'),
      item(635.9, 'Αντισηπτικό χεριών', 'Υγιεινή χεριών'),
      item(614.6, 'Απολυμαντικά μαντηλάκια', 'Γρήγορη απολύμανση'),
    ]);
    assert.deepEqual(names(result), ['Απολυμαντικό με τεταρτοταγή αμμωνιακά άλατα', 'Αντισηπτικό χεριών', 'Απολυμαντικά μαντηλάκια']);
    assert.equal(usageOf(result)[0]?.includes('ιατρεία και σχολεία'), true);
    assert.deepEqual(result.joined, [{ name: 'Απολυμαντικό με τεταρτοταγή αμμωνιακά άλατα', lines: 2 }]);
    assert.deepEqual(result.suspect, []);
  });

  it('«Επίπεδη σφουγγαρίστρα (flat / mop)»: ανοιχτή παρένθεση', () => {
    const result = catalog([
      item(670, 'Σφουγγαρίστρα με κρόσσι', 'Σφουγγάρισμα μεγάλων επιφανειών'),
      item(648.7, 'Επίπεδη σφουγγαρίστρα (flat', 'Γρήγορη κάλυψη και καθαρισμός κάτω από'),
      wrap(635.9, 'mop)', 'έπιπλα'),
      item(614.6, 'Σκούπα σκόνης (dust mop)', 'Ξηρό ξεσκόνισμα'),
    ]);
    assert.deepEqual(names(result), ['Σφουγγαρίστρα με κρόσσι', 'Επίπεδη σφουγγαρίστρα (flat mop)', 'Σκούπα σκόνης (dust mop)']);
  });

  it('ανοιχτό τέλος ενώνει και με κεφαλαίο: παύλα, ενωτικό, κόμμα', () => {
    for (const first of ['Καθαριστικό -', 'Καθαριστικό αλάτων,', 'Καθαριστικό—']) {
      const result = catalog([item(670, first, 'Χρήση'), wrap(657.2, 'Βιομηχανικό', 'συνέχεια'), item(635.9, 'Β', 'Χρήση'), item(614.6, 'Γ', 'Χρήση')]);
      assert.equal(result.items.length, 3, first);
    }
  });

  it('ξεχωριστό είδος χωρίς κωδικό και τιμή, με κείμενο στη «Χρήση», ΔΕΝ ενώνεται', () => {
    const result = catalog([
      item(670, 'Υγρό τζαμιών', 'Τζάμια και καθρέφτες'),
      wrap(657.2, 'Κερί δαπέδου', 'Γυάλισμα'),
      item(635.9, 'Χλωρίνη', 'Λευκά δάπεδα'),
      item(614.6, 'Σαπούνι', 'Χέρια'),
    ]);
    assert.deepEqual(names(result), ['Υγρό τζαμιών', 'Κερί δαπέδου', 'Χλωρίνη', 'Σαπούνι']);
    assert.deepEqual(result.joined, []);
    assert.deepEqual(result.suspect, [{ name: 'Κερί δαπέδου', reason: 'ίσως συνέχεια του «Υγρό τζαμιών»' }]);
  });

  it('δεν ενώνεται αν η δεύτερη γραμμή έχει αριθμό, ακόμη κι αν αρχίζει με πεζό', () => {
    const result = catalog([item(670, 'Υγρό', 'Τζάμια'), wrap(657.2, 'τύπου 2', 'Καθρέφτες'), item(635.9, 'Β', 'Χρήση'), item(614.6, 'Γ', 'Χρήση')]);
    assert.equal(result.items.length, 4);
  });

  it('δεν ενώνεται αν η δεύτερη γραμμή έχει κείμενο σε στήλη που η πρώτη έχει κενή', () => {
    const first = line(670, [cell('Υγρό', 63), cell('Τζάμια', 219)]);
    const result = catalog([first, wrap(657.2, 'τζαμιών', 'συνέχεια'), line(657.2, []), item(635.9, 'Β', 'Χρήση'), item(614.6, 'Γ', 'Χρήση')].filter((entry) => entry.cells.length > 0));
    assert.equal(result.items.length, 3);
    const noPack = catalog([first, line(657.2, [cell('τζαμιών', 63), cell('5 L', 420)]), item(635.9, 'Β', 'Χρήση'), item(614.6, 'Γ', 'Χρήση')]);
    assert.equal(noPack.items.length, 4);
  });

  it('δεν ενώνεται με Α/Α ή κωδικό στη δεύτερη γραμμή', () => {
    const result = parse([row(670, '1', 'Υγρό', 'x'), line(658, [cell('Β', 40), cell('τζαμιών', 80), cell('y', 300)]), row(628, '3', 'Γ', 'z'), row(598, '4', 'Δ', 'w')]);
    assert.equal(result.items.length, 4);
  });

  it('κεφαλίδα «Είδος» αναγνωρίζεται ως στήλη ονόματος, με κεφαλαία και τόνους', () => {
    for (const title of ['Είδος', 'ΕΙΔΟΣ', 'είδος']) {
      const result = pdfRowsToParsedImport([line(700, [cell(title, 80), cell('Ποσότητα', 300)]), line(670, [cell('Χλωρίνη', 80), cell('5', 300)])]);
      assert.equal(result.error, null, title);
      assert.deepEqual(result.items.map((entry) => [entry.name, entry.quantity]), [['Χλωρίνη', 5]], title);
    }
  });

  it('«Κωδικός είδους» παραμένει στήλη που αγνοείται', () => {
    const result = pdfRowsToParsedImport([
      line(700, [cell('Κωδικός είδους', 40), cell('Όνομα', 160), cell('Ποσότητα', 300)]),
      line(670, [cell('Y-1', 40), cell('Χλωρίνη', 160), cell('5', 300)]),
    ]);
    assert.deepEqual(result.items.map((entry) => entry.name), ['Χλωρίνη']);
  });
});

describe('τιμή στην εισαγωγή', () => {
  it('ελληνική και αγγλική μορφή', () => {
    const cases: Array<[string, number]> = [
      ['2,40', 2.4],
      ['2,40 €', 2.4],
      ['€ 2,40', 2.4],
      ['1.234,50', 1234.5],
      ['1.234,50 €', 1234.5],
      ['1,234.50', 1234.5],
      ['2.40', 2.4],
      ['1.200', 1200],
      ['1.200.000,50', NaN],
      ['7', 7],
    ];
    for (const [text, expected] of cases.slice(0, -2)) assert.equal(parsePrice(text).value, expected, text);
    assert.equal(parsePrice('7').value, 7);
    assert.equal(parsePrice('1.200.000,50').invalid, true);
  });

  it('κενό ή μηδέν: χωρίς τιμή. Κείμενο: μη έγκυρη', () => {
    assert.deepEqual(parsePrice(''), { value: undefined, invalid: false });
    assert.deepEqual(parsePrice('0,00'), { value: undefined, invalid: false });
    assert.deepEqual(parsePrice('κατόπιν ζήτησης'), { value: undefined, invalid: true });
  });

  const csv = (header: string, value: string) => parseImport(`Όνομα;${header}\nΧλωρίνη;${value}\n`);

  it('αναγνωρίζει τις στήλες τιμής', () => {
    for (const header of ['Τιμή', 'Τιμή μονάδας', 'Τιμή μον.', 'ΤΙΜΗ (€)', '€', 'Price', 'Unit price', 'Τιμή χωρίς ΦΠΑ', 'Τιμή προ ΦΠΑ']) {
      assert.equal(csv(header, '2,40').items[0].price, 2.4, header);
    }
  });

  it('η «Τιμή μονάδας» δεν γίνεται στήλη μονάδας', () => {
    assert.equal(csv('Τιμή μονάδας', '2,40').items[0].unit, 'τεμ.');
  });

  it('αξία και σύνολο δεν είναι τιμή', () => {
    for (const header of ['Αξία', 'Αξία (€)', 'Σύνολο €', 'Συνολική τιμή', 'Total price']) {
      assert.equal(csv(header, '12,00').items[0].price, undefined, header);
    }
  });

  it('μόνη στήλη «με ΦΠΑ»: δεν εισάγεται, με προειδοποίηση', () => {
    for (const header of ['Τιμή με ΦΠΑ', 'Τελική', 'Τελική τιμή', 'Price incl. VAT']) {
      const result = csv(header, '2,98');
      assert.equal(result.items[0].price, undefined, header);
      assert.match(result.warnings[0], /με ΦΠΑ και δεν εισήχθη/, header);
    }
  });

  it('στήλη χωρίς και με ΦΠΑ μαζί: παίρνει τη χωρίς, χωρίς προειδοποίηση', () => {
    const result = parseImport('Όνομα;Τιμή με ΦΠΑ;Τιμή χωρίς ΦΠΑ\nΧλωρίνη;2,98;2,40\n');
    assert.equal(result.items[0].price, 2.4);
    assert.deepEqual(result.warnings, []);
  });

  it('JSON: ο αριθμός 1.234 είναι δεκαδικός, όχι χιλιάδες', () => {
    assert.equal(parseImport(JSON.stringify([{ name: 'Α', price: 1.234 }])).items[0].price, 1.234);
  });

  it('PDF: «Τιμή με ΦΠΑ» ως μόνη στήλη δεν εισάγεται, με προειδοποίηση', () => {
    const header = line(700, [cell('Όνομα', 80), cell('Τιμή με ΦΠΑ', 300)]);
    const result = pdfRowsToParsedImport([header, line(670, [cell('Χλωρίνη', 80), cell('2,98', 300)])]);
    assert.equal(result.items[0].price, undefined);
    assert.match(result.warnings[0], /με ΦΠΑ/);
  });

  it('το πρότυπο CSV έχει τιμή και μέγεθος, και ξαναδιαβάζεται', () => {
    assert.equal(IMPORT_TEMPLATE_HEADERS.includes('Τιμή (€)'), true);
    assert.equal(IMPORT_TEMPLATE_HEADERS.includes('Μέγεθος'), true);
    const row = IMPORT_TEMPLATE_HEADERS.map((header) => ({ Όνομα: 'Α', 'Τιμή (€)': '2,40', Μέγεθος: '750 ml' })[header] ?? '');
    const result = parseImport(`${IMPORT_TEMPLATE_HEADERS.join(';')}\n${row.join(';')}\n`);
    assert.equal(result.items[0].price, 2.4);
    assert.equal(result.items[0].packageSizeMl, 750);
  });
});

describe('μέγεθος συσκευασίας από τον κατάλογο', () => {
  it('από το όνομα', () => {
    const cases: Array<[string, number]> = [
      ['Χλωρίνη 750ml', 750],
      ['Υγρό 1L', 1000],
      ['Υγρό 1 lt', 1000],
      ['Υγρό 1,5 L', 1500],
      ['Υγρό 0.75L', 750],
      ['Απολυμαντικό 4 λίτρα', 4000],
      ['Απολυμαντικό 1 λίτρο', 1000],
      ['Απορρυπαντικό 4x5L', 20000],
      ['Απορρυπαντικό 4 x 5 L', 20000],
      ['Σκόνη 5kg', 5000],
      ['Σκόνη 5 κιλά', 5000],
    ];
    for (const [name, expected] of cases) assert.equal(extractPackageSizeMl('', name).ml, expected, name);
  });

  it('τα κιλά σημειώνονται', () => {
    assert.equal(extractPackageSizeMl('', 'Σκόνη 5kg').fromKg, true);
    assert.equal(extractPackageSizeMl('', 'Υγρό 5L').fromKg, false);
  });

  it('κενό όταν είναι ασαφές ή δεν είναι όγκος', () => {
    for (const name of ['Σετ 500ml + 1L', 'Χαρτί 8 τεμ.', 'Καλώδιο 100m', 'Κερί 500gr', 'Κερί 500 g', 'Κερί 500 γρ', 'Γάντια Μ', 'Κουτί 100x100x50mm']) {
      assert.equal(extractPackageSizeMl('', name).ml, undefined, name);
    }
  });

  it('η στήλη υπερισχύει του ονόματος', () => {
    assert.equal(extractPackageSizeMl('Φιάλη 500 ml', 'Υγρό 1L').ml, 500);
  });

  it('στήλη με ασαφές μέγεθος: κενό, δεν πέφτει στο όνομα', () => {
    assert.equal(extractPackageSizeMl('1 L, 5 L', 'Υγρό 1L').ml, undefined);
    assert.equal(extractPackageSizeMl('500 gr', 'Υγρό 1L').ml, undefined);
  });

  it('στήλη χωρίς ένδειξη όγκου: κοιτά το όνομα', () => {
    assert.equal(extractPackageSizeMl('Τεμάχιο', 'Υγρό 1L').ml, 1000);
  });

  it('από στήλες CSV, χωρίς να αλλάζει το usageActive', () => {
    for (const header of ['Συσκευασία', 'Μέγεθος', 'Περιεκτικότητα']) {
      const item = parseImport(`Όνομα;${header}\nΥγρό;750 ml\n`).items[0];
      assert.equal(item.packageSizeMl, 750, header);
      assert.equal(item.usageActive, undefined, header);
    }
  });

  it('παίρνει τον ίδιο τρόπο μέτρησης με τη φόρμα, όχι σε μηχανήματα', () => {
    const items = parseImport('Όνομα;Κατηγορία;Συσκευασία\nΥγρό πιάτων;Υγρά;1 L\nΣφουγγάρια;Πανιά;\nΚουβάς με στίφτη;Βοηθητικά;25 L\nΣκούπα ατμού;Μηχανήματα;\n').items;
    assert.deepEqual(items.map((item) => item.measureMode), ['liquid', 'piece', 'equipment', undefined]);
  });

  it('η «Συσκευασία» μένει και στην περιγραφή', () => {
    assert.equal(parseImport('Όνομα;Συσκευασία\nΥγρό;Φιάλη 750 ml\n').items[0].description, 'Φιάλη 750 ml');
  });

  it('μηχάνημα: χωρίς μέγεθος', () => {
    assert.equal(parseImport('Όνομα;Κατηγορία\nΣκούπα 5L;Μηχανήματα\n').items[0].packageSizeMl, undefined);
  });
});

describe('αντιστοίχιση ονομάτων στην Προσθήκη', () => {
  const file = 'Όνομα;Τιμή\nΧΛΩΡΙΝΗ   ΠΑΧΥΡΡΕΥΣΤΗ;2,40\n';

  it('χωρίς τόνους, πεζά/κεφαλαία και διπλά κενά: ενημέρωση, όχι νέο είδος', () => {
    const result = parseImport(file, ['Χλωρίνη παχύρρευστη']);
    assert.deepEqual(result.items, []);
    assert.deepEqual(result.updates.map((update) => [update.name, update.price]), [['ΧΛΩΡΙΝΗ   ΠΑΧΥΡΡΕΥΣΤΗ', 2.4]]);
    assert.deepEqual(result.ignored, []);
    assert.equal(result.skipped, 0);
  });

  it('όνομα που ταιριάζει με πολλά είδη: κανένα δεν παίρνει τιμή και φαίνεται στα ύποπτα', () => {
    const result = parseImport(file, ['Χλωρίνη παχύρρευστη', 'χλωρινη  παχυρρευστη']);
    assert.deepEqual(result.updates, []);
    assert.deepEqual(result.items, []);
    assert.equal(result.suspect[0].reason, 'ταιριάζει με πολλά υπάρχοντα είδη — δεν πήρε τιμή');
    assert.equal(result.ignored[0].reason, 'ταιριάζει με πολλά είδη');
  });

  it('το ίδιο όνομα δύο φορές στο αρχείο: το δεύτερο αγνοείται', () => {
    const result = parseImport('Όνομα;Τιμή\nΧλωρίνη;2\nΧΛΩΡΙΝΗ;3\n');
    assert.deepEqual(result.items.map((item) => item.price), [2]);
    assert.equal(result.ignored[0].reason, 'υπάρχει ήδη');
  });

  it('υπάρχον είδος χωρίς τιμή και μέγεθος στο αρχείο: απλώς αγνοείται', () => {
    const result = parseImport('Όνομα;Ποσότητα\nΧλωρίνη;3\n', ['χλωρινη']);
    assert.deepEqual(result.updates, []);
    assert.equal(result.ignored[0].reason, 'υπάρχει ήδη');
  });

  it('PDF: ίδια αντιστοίχιση, και οι ενημερώσεις μετρούν στις γραμμές', () => {
    const header = line(700, [cell('Όνομα', 80), cell('Τιμή', 300)]);
    const result = pdfRowsToParsedImport([header, line(670, [cell('χλωρινη', 80), cell('2,40', 300)]), line(640, [cell('Νέο', 80), cell('1,00', 300)])], ['Χλωρίνη']);
    assert.deepEqual(result.items.map((item) => item.name), ['Νέο']);
    assert.equal(result.updates[0].price, 2.4);
    assert.equal(result.rows, 2);
    assert.equal(result.skipped, 0);
  });
});

describe('CSV, JSON και Word', () => {
  it('CSV: ίδια είδη, με ενότητες και λόγους αντί για σιωπηλή απώλεια', () => {
    const result = parseImport('Όνομα;Κατηγορία;Ποσότητα;Μονάδα\nΧλωρίνη;Υγρά;5;τεμ.\n;Υγρά;2;τεμ.\nΣφουγγάρι;Εξοπλισμός;1,200;τεμ.\nχλωρίνη;Υγρά;1;τεμ.\n');
    assert.equal(result.error, null);
    assert.deepEqual(
      result.items.map((item) => [item.name, item.category, item.quantity]),
      [
        ['Χλωρίνη', 'Υγρά', 5],
        ['Σφουγγάρι', 'Εξοπλισμός', 1200],
      ]
    );
    assert.deepEqual(result.sections, [
      { title: 'Υγρά', items: 1 },
      { title: 'Εξοπλισμός', items: 1 },
    ]);
    assert.equal(result.rows, 4);
    assert.equal(result.skipped, 2);
    assert.deepEqual(result.ignored.map((entry) => [entry.where, entry.reason]), [
      ['Γραμμή 3', 'χωρίς όνομα'],
      ['Γραμμή 5', 'υπάρχει ήδη'],
    ]);
  });

  it('CSV: υπάρχοντα ονόματα παραλείπονται', () => {
    const result = parseImport('Όνομα;Ποσότητα\nΑ;1\nΒ;2\n', ['α']);
    assert.deepEqual(result.items.map((item) => item.name), ['Β']);
    assert.equal(result.ignored[0].reason, 'υπάρχει ήδη');
  });

  it('CSV: σφάλμα χωρίς στήλη ονόματος', () => {
    assert.match(parseImport('Ποσότητα;Μονάδα\n1;τεμ.\n').error ?? '', /στήλη με το όνομα/);
  });

  it('JSON: λίστα ειδών, με λόγο για μη έγκυρη εγγραφή', () => {
    const result = parseImport(JSON.stringify([{ name: 'Α', quantity: 3 }, 7, { name: '' }]));
    assert.deepEqual(result.items.map((item) => [item.name, item.quantity]), [['Α', 3]]);
    assert.deepEqual(result.ignored.map((entry) => entry.reason), ['μη έγκυρη εγγραφή', 'χωρίς όνομα']);
  });

  it('Word: πίνακες με κεφαλίδα, και ο τίτλος μέσα στον πίνακα αγνοείται', () => {
    const result = tablesToParsedImport([
      [['Τίτλος εγγράφου'], ['Όνομα', 'Ποσότητα'], ['Α', '1'], ['Β', '2']],
      [['Χωρίς σχετική κεφαλίδα'], ['κάτι']],
      [['Είδος', 'Κατηγορία'], ['Γ', 'Υγρά']],
    ]);
    assert.deepEqual(result.items.map((item) => item.name), ['Α', 'Β', 'Γ']);
    assert.equal(result.rows, 3);
    assert.equal(result.skipped, 0);
  });
});
