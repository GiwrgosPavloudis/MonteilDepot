// Ακύρωση αναφοράς από Εργάτη (διακόπτης «Λίγο έμεινε»/«Τελείωσε») — έλεγχος των rules με απευθείας κλήσεις API.
// Ο Εργάτης ακυρώνει ΜΟΝΟ τη δική του αναφορά (userId της κίνησης αναφοράς = uid) ΧΩΡΙΣ παραγγελία, με κίνηση «ακύρωση»
// id = <id αναφοράς>_c στο ίδιο batch· αναφορά άλλου Εργάτη ή του Διαχειριστή → 403. Ο Διαχειριστής ακυρώνει οποιαδήποτε,
// και με παραγγελία (orderedAt), οπότε σβήνει και τα ordered*.
import { provision } from './helpers/auth.mjs';
import { writeFile } from 'node:fs/promises';
import { COMMIT, DOCS, FS } from './paths.mjs';

const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const section = (t) => results.push(`— ${t} —`);
const save = () => writeFile(new URL('./.output/report-cancel.txt', import.meta.url), `${results.join('\n')}\n\n${results.length - failures - results.filter((r) => r.startsWith('—')).length} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('uncaughtException', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`); failures++; await save(); process.exit(1); });
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`); failures++; await save(); process.exit(1); });

const login = async (label, code) => {
  const s = await provision(label, code);
  return { token: s.token, uid: s.uid, label };
};
const S = (v) => ({ stringValue: v });
const N = (v) => ({ integerValue: String(v) });
const auth = (u) => ({ Authorization: `Bearer ${u.token}`, 'Content-Type': 'application/json' });
const commit = async (u, writes) => (await fetch(COMMIT, { method: 'POST', headers: auth(u), body: JSON.stringify({ writes }) })).status;
const getDoc = async (path) => (await (await fetch(`${FS}/${path}`, { headers: OWNER })).json()).fields || {};
const newId = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const statusOf = async (itemId) => (await getDoc(`items/${itemId}`)).status?.stringValue;

// Αναφορά όπως ο client: είδος + κίνηση σε ένα batch.
const report = (u, itemId, status, before) => {
  const movId = newId('rep');
  const itemFields = { status: S(status), statusBy: S(u.label), statusReportId: S(movId), updatedBy: S(u.label) };
  const mov = {
    itemId: S(itemId), itemName: S('x'), type: S('αναφορά'), amount: N(0), quantityBefore: N(3), quantityAfter: N(3), status: S(status),
    previousStatus: S(before.status?.stringValue ?? 'none'), userId: S(u.uid), userDisplayName: S(u.label),
    ...(before.statusBy ? { previousStatusBy: before.statusBy } : {}),
    ...(before.statusReportId ? { previousReportId: before.statusReportId } : {}),
  };
  return {
    movId,
    writes: [
      { update: { name: `${DOCS}/items/${itemId}`, fields: itemFields }, updateMask: { fieldPaths: [...Object.keys(itemFields), ...(before.cancelledBy ? ['cancelledBy', 'cancelledAt'] : [])] }, // όπως ο client: νέα δήλωση σβήνει το «Ακυρώθηκε από»
        updateTransforms: [{ fieldPath: 'statusAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
      { update: { name: `${DOCS}/movements/${movId}`, fields: mov }, currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] },
    ],
  };
};

// Ακύρωση όπως ο client. `byOther` = ακυρώνει αναφορά ΑΛΛΟΥ (το είδος κρατά cancelledBy/cancelledAt).
// Οι υπόλοιπες παράμετροι κάνουν «κακές» εκδοχές για τα αρνητικά τεστ.
const cancel = (u, itemId, { reportId, previousStatus, previousStatusBy = u.label, byOther = false, cancelledBy = u.label, fakeCancelledAt = null, movId = `${reportId}_c`, userId = u.uid, withMovement = true, withItem = true, extraItem = {}, extraMask = [] }) => {
  const itemFields = { status: S('none'), updatedBy: S(u.label), ...(byOther ? { cancelledBy: S(cancelledBy), ...(fakeCancelledAt ? { cancelledAt: { timestampValue: fakeCancelledAt } } : {}) } : {}), ...extraItem };
  const mov = {
    itemId: S(itemId), itemName: S('x'), type: S('ακύρωση'), amount: N(0), quantityBefore: N(3), quantityAfter: N(3), status: S('none'),
    previousStatus: S(previousStatus), previousStatusBy: S(previousStatusBy), previousReportId: S(reportId),
    note: S(`Ήταν: x — ${previousStatusBy}`), userId: S(userId), userDisplayName: S(u.label),
  };
  return [
    ...(withItem ? [{ update: { name: `${DOCS}/items/${itemId}`, fields: itemFields }, updateMask: { fieldPaths: ['status', 'statusBy', 'statusAt', 'statusReportId', 'updatedBy', ...(byOther ? ['cancelledBy', 'cancelledAt'] : []), ...extraMask] },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }, ...(byOther && !fakeCancelledAt ? [{ fieldPath: 'cancelledAt', setToServerValue: 'REQUEST_TIME' }] : [])] }] : []),
    ...(withMovement ? [{ update: { name: `${DOCS}/movements/${movId}`, fields: mov }, currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] }] : []),
  ];
};

// ── Setup ──
const admin = await login('Διαχειριστής', '9999');
const worker = await login('Μαρία', '1111');
const other = await login('Νίκος', '2222');
const createItem = async (name) => {
  const res = await fetch(`${FS}/items`, { method: 'POST', headers: auth(admin), body: JSON.stringify({ fields: {
    name: S(name), category: S('Υγρά'), unit: S('τεμ.'), quantity: N(3), minQuantity: N(1), location: S('Αποθήκη'), status: S('none'), updatedBy: S('Διαχειριστής'), kind: S('consumable'),
  } }) });
  return (await res.json()).name.split('/').pop();
};
const itemA = await createItem('Ακύρωση Α');
const itemB = await createItem('Ακύρωση Β');
const itemC = await createItem('Ακύρωση Γ');
const itemD = await createItem('Ακύρωση Δ');

section('Εργάτης: ακύρωση της δικής του αναφοράς');
const first = report(worker, itemA, 'out', await getDoc(`items/${itemA}`));
check('Αναφορά «Τελείωσε» από τη Μαρία', (await commit(worker, first.writes)) === 200);
check('Ακύρωση δικής του (είδος → καμία + κίνηση _c)', (await commit(worker, cancel(worker, itemA, { reportId: first.movId, previousStatus: 'out' }))) === 200);
check('…το είδος είναι «καμία»', (await statusOf(itemA)) === 'none');
const stillThere = await getDoc(`items/${itemA}`);
check('…χωρίς statusBy / statusReportId', !stillThere.statusBy && !stillThere.statusReportId);
check('…και η κίνηση «ακύρωση» υπάρχει με id _c', (await getDoc(`movements/${first.movId}_c`)).type?.stringValue === 'ακύρωση');

section('Εργάτης: ακύρωση → νέα δήλωση → ακύρωση ξανά (νέο _c)');
const second = report(worker, itemA, 'low', await getDoc(`items/${itemA}`));
check('Νέα δήλωση «Λίγο έμεινε» (νέο statusReportId)', (await commit(worker, second.writes)) === 200 && second.movId !== first.movId);
check('Δεύτερη ακύρωση με νέο _c', (await commit(worker, cancel(worker, itemA, { reportId: second.movId, previousStatus: 'low' }))) === 200);
check('…το είδος είναι ξανά «καμία»', (await statusOf(itemA)) === 'none');

section('Εργάτης: ό,τι δεν επιτρέπεται → 403');
const third = report(worker, itemA, 'out', await getDoc(`items/${itemA}`));
await commit(worker, third.writes);
check('Update σε «καμία» ΧΩΡΙΣ την κίνηση _c στο batch', (await commit(worker, cancel(worker, itemA, { reportId: third.movId, previousStatus: 'out', withMovement: false }))) === 403);
check('Κίνηση _c με λάθος id (όχι <αναφορά>_c)', (await commit(worker, cancel(worker, itemA, { reportId: third.movId, previousStatus: 'out', movId: newId('cancel') }))) === 403);
check('Κίνηση _c στο όνομα άλλου (userId άλλου)', (await commit(worker, cancel(worker, itemA, { reportId: third.movId, previousStatus: 'out', userId: other.uid }))) === 403);
check('Κίνηση _c με λάθος previousStatus', (await commit(worker, cancel(worker, itemA, { reportId: third.movId, previousStatus: 'low' }))) === 403);
check('Αλλαγή άλλου πεδίου μαζί (ποσότητα → 0)', (await commit(worker, cancel(worker, itemA, { reportId: third.movId, previousStatus: 'out', extraItem: { quantity: N(0) }, extraMask: ['quantity'] }))) === 403);
check('Αλλαγή ordered* μαζί (orderedBy)', (await commit(worker, cancel(worker, itemA, { reportId: third.movId, previousStatus: 'out', extraItem: { orderedBy: S('Μαρία') }, extraMask: ['orderedBy'] }))) === 403);
check('Μόνο η κίνηση _c, χωρίς αλλαγή του είδους', (await commit(worker, cancel(worker, itemA, { reportId: third.movId, previousStatus: 'out', withItem: false }))) === 403);
check('…το είδος μένει «Τελείωσε» μετά από όλες τις απορρίψεις', (await statusOf(itemA)) === 'out');

section('Εργάτης: ΔΕΝ ακυρώνει αναφορά ΑΛΛΟΥ (Διαχειριστή ή άλλου Εργάτη) → 403');
const adminReport = report(admin, itemB, 'low', await getDoc(`items/${itemB}`));
check('(Ο Διαχειριστής δηλώνει «Λίγο έμεινε» στο Β)', (await commit(admin, adminReport.writes)) === 200);
const adminLabel = admin.label;
// Ό,τι θα έστελνε ο παλιός client (ακύρωση αναφοράς άλλου με cancelledBy/cancelledAt) και κάθε παραλλαγή του.
const cancelB = (over = {}) => cancel(worker, itemB, { reportId: adminReport.movId, previousStatus: 'low', previousStatusBy: adminLabel, byOther: true, ...over });
check('Η Μαρία ακυρώνει αναφορά του Διαχειριστή (είδος + _c, με cancelledBy/At)', (await commit(worker, cancelB())) === 403);
check('…χωρίς cancelledBy/cancelledAt', (await commit(worker, cancel(worker, itemB, { reportId: adminReport.movId, previousStatus: 'low', previousStatusBy: adminLabel }))) === 403);
check('…μόνο η κίνηση _c (χωρίς το είδος)', (await commit(worker, cancelB({ withItem: false }))) === 403);
check('…μόνο το είδος (χωρίς κίνηση _c)', (await commit(worker, cancelB({ withMovement: false }))) === 403);
check('…με πλαστό previousStatusBy (το δικό της όνομα)', (await commit(worker, cancel(worker, itemB, { reportId: adminReport.movId, previousStatus: 'low', previousStatusBy: worker.label }))) === 403);
check('…με cancelledBy στο όνομα άλλου', (await commit(worker, cancelB({ cancelledBy: other.label }))) === 403);
check('…με cancelledAt ώρας συσκευής', (await commit(worker, cancelB({ fakeCancelledAt: new Date(Date.now() - 3600_000).toISOString() }))) === 403);
check('…το Β μένει «Λίγο έμεινε» του Διαχειριστή μετά από τις απορρίψεις', (await statusOf(itemB)) === 'low' && (await getDoc(`items/${itemB}`)).statusBy?.stringValue === adminLabel);
check('…και δεν γράφτηκε κίνηση _c', !(await getDoc(`movements/${adminReport.movId}_c`)).type);

section('Διαχειριστής ακυρώνει αναφορά Εργάτη (με «Ακυρώθηκε από»), Εργάτης μόνο τη δική του');
check('Ο Διαχειριστής ακυρώνει τη δική του αναφορά στο Β', (await commit(admin, cancel(admin, itemB, { reportId: adminReport.movId, previousStatus: 'low' }))) === 200);
const nikosReport = report(other, itemB, 'low', await getDoc(`items/${itemB}`));
check('(Ο Νίκος δηλώνει «Λίγο έμεινε» στο Β)', (await commit(other, nikosReport.writes)) === 200);
const cancelNikos = (u, over = {}) => cancel(u, itemB, { reportId: nikosReport.movId, previousStatus: 'low', previousStatusBy: other.label, ...over });
check('Η Μαρία ΔΕΝ ακυρώνει αναφορά του Νίκου (είδος + _c)', (await commit(worker, cancelNikos(worker))) === 403);
check('Η Μαρία ΔΕΝ ακυρώνει αναφορά του Νίκου, ούτε με cancelledBy', (await commit(worker, cancelNikos(worker, { byOther: true }))) === 403);
check('…το Β μένει «Λίγο έμεινε» του Νίκου', (await statusOf(itemB)) === 'low' && (await getDoc(`items/${itemB}`)).statusBy?.stringValue === other.label);
check('Ο Διαχειριστής ακυρώνει αναφορά του Νίκου, με cancelledBy/At', (await commit(admin, cancelNikos(admin, { byOther: true, cancelledBy: admin.label }))) === 200);
const cancelledB = await getDoc(`items/${itemB}`);
check('…το Β είναι «καμία», με «Ακυρώθηκε από» τον Διαχειριστή και ώρα', cancelledB.status?.stringValue === 'none' && cancelledB.cancelledBy?.stringValue === admin.label && !!cancelledB.cancelledAt && !cancelledB.statusBy);
const movB = await getDoc(`movements/${nikosReport.movId}_c`);
check('…η κίνηση «ακύρωση» καταγράφει ποιος ακύρωσε και ποιος είχε δηλώσει', movB.type?.stringValue === 'ακύρωση' && movB.userDisplayName?.stringValue === admin.label && movB.previousStatusBy?.stringValue === other.label);
check('Ο Νίκος δηλώνει ξανά στο Β και ακυρώνει ΤΗ ΔΙΚΗ ΤΟΥ (είδος + _c)', await (async () => {
  const again = report(other, itemB, 'low', await getDoc(`items/${itemB}`));
  if ((await commit(other, again.writes)) !== 200) return false;
  return (await commit(other, cancel(other, itemB, { reportId: again.movId, previousStatus: 'low' }))) === 200;
})());
check('…το Β είναι «καμία» χωρίς «Ακυρώθηκε από» (δική του ακύρωση)', (await statusOf(itemB)) === 'none' && !(await getDoc(`items/${itemB}`)).cancelledBy);

section('Εργάτης: αναφορά ΜΕ εκκρεμή παραγγελία (orderedAt) → 403');
const forC = report(worker, itemC, 'out', await getDoc(`items/${itemC}`));
check('(Η Μαρία δηλώνει «Τελείωσε» στο Γ)', (await commit(worker, forC.writes)) === 200);
check('(Ο Διαχειριστής το παραγγέλλει)', (await fetch(`${FS}/items/${itemC}?updateMask.fieldPaths=orderedBy&updateMask.fieldPaths=orderedAt`, {
  method: 'PATCH', headers: auth(admin), body: JSON.stringify({ fields: { orderedBy: S('Διαχειριστής'), orderedAt: { timestampValue: new Date().toISOString() } } }),
})).status === 200);
check('Ακύρωση δικής του αναφοράς με orderedAt', (await commit(worker, cancel(worker, itemC, { reportId: forC.movId, previousStatus: 'out' }))) === 403);
check('Ακύρωση αναφοράς άλλου με orderedAt (Νίκος)', (await commit(other, cancel(other, itemC, { reportId: forC.movId, previousStatus: 'out', previousStatusBy: worker.label }))) === 403);
check('…το Γ μένει «Τελείωσε» και «Παραγγέλθηκε»', (await statusOf(itemC)) === 'out' && !!(await getDoc(`items/${itemC}`)).orderedAt);

section('Διαχειριστής: ακύρωση, χωρίς regression');
{
  // Όπως ο client του Διαχειριστή: τυχαίο id, καθαρίζει και τα ordered*.
  const adminCancel = (itemId, previousStatus) => commit(admin, [
    { update: { name: `${DOCS}/items/${itemId}`, fields: { status: S('none'), updatedBy: S('Διαχειριστής') } },
      updateMask: { fieldPaths: ['status', 'statusBy', 'statusAt', 'statusReportId', 'orderedBy', 'orderedAt', 'updatedBy'] },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
    { update: { name: `${DOCS}/movements/${newId('cancel')}`, fields: { itemId: S(itemId), itemName: S('x'), type: S('ακύρωση'), amount: N(0), quantityBefore: N(3), quantityAfter: N(3), status: S('none'), previousStatus: S(previousStatus), userId: S(admin.uid), userDisplayName: S('Διαχειριστής') } },
      currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] },
  ]);
  check('Ακύρωση αναφοράς της Μαρίας (Α, τυχαίο id)', (await adminCancel(itemA, 'out')) === 200);
  check('Ακύρωση αναφοράς με παραγγελία (Γ — σβήνει και τα ordered*)', (await adminCancel(itemC, 'out')) === 200);
  const c = await getDoc(`items/${itemC}`);
  check('…Α, Γ είναι «καμία», το Γ χωρίς orderedAt/orderedBy', (await statusOf(itemA)) === 'none' && c.status?.stringValue === 'none' && !c.orderedAt && !c.orderedBy);
  // Ο Διαχειριστής μπορεί να γράψει και κίνηση _c (απλώς δεν το χρειάζεται).
  const adminOwn = report(admin, itemD, 'out', await getDoc(`items/${itemD}`));
  check('(Διαχειριστής: δήλωση στο Δ)', (await commit(admin, adminOwn.writes)) === 200);
  check('Ο Διαχειριστής ακυρώνει και με _c (ίδιο σχήμα με τον Εργάτη)', (await commit(admin, cancel(admin, itemD, { reportId: adminOwn.movId, previousStatus: 'out' }))) === 200);
}

for (const id of [itemA, itemB, itemC, itemD]) await fetch(`${FS}/items/${id}`, { method: 'DELETE', headers: OWNER });
await save();
