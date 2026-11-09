// Έλεγχος της καθαρής λογικής ειδοποιήσεων (functions/lib/notify-logic.js — ο κώδικας του server).
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const L = await import(pathToFileURL(path.join(root, 'functions/lib/notify-logic.js')).href);

const results = [];
let failures = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}: ${JSON.stringify(actual)}${ok ? '' : `  (αναμενόταν ${JSON.stringify(expected)})`}`);
};

const settings = (over = {}) => L.resolveSettings({ dailySummary: { push: true, email: false, time: '08:00' }, ...over });
// Νοέμβριος: χειμερινή ώρα Ελλάδας = UTC+2. Ιούλιος: θερινή = UTC+3.
const nov = (h, m) => new Date(Date.UTC(2026, 10, 4, h - 2, m));
const jul = (h, m) => new Date(Date.UTC(2026, 6, 15, h - 3, m));

results.push('— Πότε στέλνεται η σύνοψη (ώρα σύνοψης 08:00) —');
check('07:45 (νωρίς)', L.isSummaryDue(settings(), nov(7, 45)), false);
check('08:00', L.isSummaryDue(settings(), nov(8, 0)), true);
check('08:15 (ο έλεγχος άργησε)', L.isSummaryDue(settings(), nov(8, 15)), true);
check('09:15 (πέρασε το παράθυρο 60\')', L.isSummaryDue(settings(), nov(9, 15)), false);
check('08:00 αλλά έχει σταλεί σήμερα', L.isSummaryDue({ ...settings(), lastSummaryDate: '2026-11-04' }, nov(8, 0)), false);
check('08:00 και η τελευταία ήταν χθες', L.isSummaryDue({ ...settings(), lastSummaryDate: '2026-11-03' }, nov(8, 0)), true);
check('Θερινή ώρα: 08:00 Ελλάδας (05:00 UTC)', L.isSummaryDue(settings(), jul(8, 0)), true);
check('Θερινή ώρα: 07:00 Ελλάδας', L.isSummaryDue(settings(), jul(7, 0)), false);
check('Σύνοψη απενεργοποιημένη (push & email off)', L.isSummaryDue(settings({ dailySummary: { push: false, email: false, time: '08:00' } }), nov(8, 0)), false);
check('Μόνο email ενεργό', L.isSummaryDue(settings({ dailySummary: { push: false, email: true, time: '08:00' } }), nov(8, 0)), true);
check('Ώρα 23:45, έλεγχος 23:45', L.isSummaryDue(settings({ dailySummary: { push: true, time: '23:45' } }), nov(23, 45)), true);
check('Άκυρη ώρα → προεπιλογή 08:00', L.resolveSettings({ dailySummary: { time: '25:99' } }).dailySummary.time, '08:00');
check('Προεπιλογές χωρίς ρυθμίσεις', L.resolveSettings(undefined).instantOut, { push: true, email: false });

results.push('— Περιεχόμενο —');
check('Καμία έλλειψη → καμία σύνοψη', L.buildSummary([]), null);
const s = L.buildSummary([
  { name: 'Χλωρίνη', status: 'out', ordered: false },
  { name: 'Γάντια M', status: 'out', ordered: false },
  { name: 'Χαρτί υγείας', status: 'low', ordered: false },
  { name: 'Κρεμοσάπουνο', status: 'out', ordered: true },
]);
check('Push τίτλος', s.title, 'Σύνοψη ελλείψεων');
check('Push κείμενο', s.body, '3 προς παραγγελία · 1 αναμένει παραλαβή\nΤελείωσαν: Γάντια M, Χλωρίνη');
check('Email θέμα', s.subject, 'Σύνοψη ελλείψεων: 3 προς παραγγελία · 1 αναμένει παραλαβή');
check('Email: ενότητα «Λίγο έμεινε» στη σύνοψη', /Λίγο έμεινε \(1\):\n  • Χαρτί υγείας/.test(s.text), true);
check('Email: «Αναμένουν παραλαβή» με την κατάσταση', /ΑΝΑΜΕΝΟΥΝ ΠΑΡΑΛΑΒΗ\nΠαραγγέλθηκαν \(1\):\n  • Κρεμοσάπουνο — Τελείωσε/.test(s.text), true);
const onlyLow = L.buildSummary([{ name: 'Υγρό τζαμιών', status: 'low', ordered: false }]);
check('Μόνο «Λίγο έμεινε» → push το αναφέρει', onlyLow.body, '1 προς παραγγελία · 0 αναμένουν παραλαβή\nΛίγο έμειναν: Υγρό τζαμιών');
const i = L.buildInstantOut('Χλωρίνη <4L>', 'Μαρία');
check('Άμεσο: τίτλος/κείμενο', [i.title, i.body], ['Τελείωσε: Χλωρίνη <4L>', 'Το δήλωσε: Μαρία']);
check('Άμεσο: HTML escaping', i.html.includes('Χλωρίνη &lt;4L&gt;') && !i.html.includes('<4L>'), true);

await writeFile(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'notify-logic.txt'),
  `${results.join('\n')}\n\n${results.filter((r) => /^[✓✗]/.test(r)).length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
// HTML της σύνοψης για οπτικό έλεγχο.
await writeFile(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'summary-email.html'), s.html, 'utf8');
