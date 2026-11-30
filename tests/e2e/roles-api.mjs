// Διαχωρισμός ρόλων — έλεγχος στον server με απευθείας κλήσεις API (χωρίς UI).
import { call, emailFor, passwordFor, provision, signInWithPassword } from './helpers/auth.mjs';
import { writeFile } from 'node:fs/promises';
import { COMMIT, DOCS, FS } from './paths.mjs';

const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const section = (t) => results.push(`— ${t} —`);
const save = () => writeFile(new URL('./.output/roles-api.txt', import.meta.url), `${results.join('\n')}\n\n${results.length - failures - results.filter((r) => r.startsWith('—')).length} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('uncaughtException', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`); failures++; await save(); process.exit(1); });
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`); failures++; await save(); process.exit(1); });

const outcome = (r) => (r.error ? r.error.status : 'OK');
const login = async (label, code) => {
  const s = await provision(label, code);
  return { token: s.token, uid: s.uid, label, code };
};
const S = (v) => ({ stringValue: v });
const auth = (u) => ({ Authorization: `Bearer ${u.token}`, 'Content-Type': 'application/json' });
const commit = async (u, writes) => (await fetch(`${COMMIT}`, { method: 'POST', headers: auth(u), body: JSON.stringify({ writes }) })).status;
const patch = async (u, path, fields) => {
  const mask = Object.keys(fields).map((f) => `updateMask.fieldPaths=${f}`).join('&');
  return (await fetch(`${FS}/${path}?${mask}`, { method: 'PATCH', headers: auth(u), body: JSON.stringify({ fields }) })).status;
};
const getDoc = async (path) => (await (await fetch(`${FS}/${path}`, { headers: OWNER })).json()).fields || {};
const newId = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

// Γραφή αναφοράς όπως ο client: είδος + κίνηση σε ένα batch.
const reportWrites = (u, itemId, status, before, overrides = {}) => {
  const movId = overrides.movId ?? newId('rep');
  const itemFields = { status: S(status), statusBy: S(overrides.statusBy ?? u.label), statusReportId: S(movId), updatedBy: S(u.label) };
  const mov = {
    itemId: S(itemId), itemName: S('x'), type: S('αναφορά'), amount: { integerValue: '0' }, quantityBefore: { integerValue: '3' }, quantityAfter: { integerValue: '3' }, status: S(status), previousStatus: S(before.status?.stringValue ?? 'none'),
    userId: S(overrides.userId ?? u.uid), userDisplayName: S(overrides.userDisplayName ?? u.label),
    ...(overrides.extraMov ?? {}),
    ...(overrides.note !== undefined ? { note: overrides.note } : {}),
    ...(before.statusBy ? { previousStatusBy: before.statusBy } : {}),
    ...(before.statusReportId ? { previousReportId: before.statusReportId } : {}),
  };
  return {
    movId,
    writes: [
      { update: { name: `${DOCS}/items/${itemId}`, fields: itemFields }, updateMask: { fieldPaths: [...Object.keys(itemFields)] },
        updateTransforms: [{ fieldPath: 'statusAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
      { update: { name: `${DOCS}/movements/${movId}`, fields: overrides.clientTimestamp ? { ...mov, timestamp: { timestampValue: overrides.clientTimestamp } } : mov }, currentDocument: { exists: false },
        updateTransforms: overrides.clientTimestamp ? [] : [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] },
    ],
  };
};
// Αναίρεση όπως ο client: επαναφορά των previous* + undone στην κίνηση.
const undoWrites = (u, itemId, movId, before) => {
  const fields = { status: before.status ?? S('none'), updatedBy: S(u.label) };
  if (before.statusBy) fields.statusBy = before.statusBy;
  if (before.statusReportId) fields.statusReportId = before.statusReportId;
  return [
    { update: { name: `${DOCS}/items/${itemId}`, fields }, updateMask: { fieldPaths: ['status', 'statusBy', 'statusAt', 'statusReportId', 'updatedBy'] },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
    { update: { name: `${DOCS}/movements/${movId}`, fields: { undone: { booleanValue: true } } }, updateMask: { fieldPaths: ['undone'] } },
  ];
};

// ── Setup ──
const admin = await login('Διαχειριστής', '9999');
const worker = await login('Μαρία', '1111');
const other = await login('Νίκος', '2222');
const adminDoc = await getDoc(`accessCodes/${admin.uid}`);
check('Setup: ο πρώτος κωδικός είναι Διαχειριστής', adminDoc.role?.stringValue === 'admin', adminDoc.role?.stringValue);
check('Setup: η Μαρία είναι Εργάτης', (await getDoc(`accessCodes/${worker.uid}`)).role?.stringValue === 'worker');

const createItem = async (name, extra = {}) => {
  const res = await fetch(`${FS}/items`, { method: 'POST', headers: auth(admin), body: JSON.stringify({ fields: {
    name: S(name), category: S(extra.category ?? 'Υγρά'), unit: S('τεμ.'), quantity: { integerValue: '3' }, minQuantity: { integerValue: '1' },
    location: S('Αποθήκη'), status: S('none'), updatedBy: S('Διαχειριστής'), kind: S(extra.kind ?? 'consumable'),
  } }) });
  return (await res.json()).name.split('/').pop();
};
const itemA = await createItem('Δοκιμή Α');
const itemB = await createItem('Δοκιμή Β');
const machine = await createItem('Δοκιμή Μηχάνημα', { category: 'Μηχανήματα', kind: 'machine' });

section('Εργάτης: ενέργειες Διαχειριστή → απορρίπτονται (403 / PERMISSION_DENIED)');
check('Επεξεργασία είδους (όνομα)', (await patch(worker, `items/${itemA}`, { name: S('Χακαρισμένο') })) === 403);
check('Επεξεργασία είδους (ποσότητα)', (await patch(worker, `items/${itemA}`, { quantity: { integerValue: '99' } })) === 403);
check('Διαγραφή είδους', (await fetch(`${FS}/items/${itemA}`, { method: 'DELETE', headers: auth(worker) })).status === 403);
check('Νέο είδος', (await fetch(`${FS}/items`, { method: 'POST', headers: auth(worker), body: JSON.stringify({ fields: { name: S('x'), status: S('none') } }) })).status === 403);
check('Αλλαγή ρόλου (setAccessCodeRole → admin στον εαυτό του)', outcome(await call('setAccessCodeRole', { id: worker.uid, role: 'admin' }, worker.token)) === 'PERMISSION_DENIED');
check('Νέος χρήστης (createAccessCode)', outcome(await call('createAccessCode', { label: 'Χ', email: 'x@e2e.test', password: 'E2e-5555-pw!', role: 'admin' }, worker.token)) === 'PERMISSION_DENIED');
check('Νέος κωδικός άλλου (resetAccessCode)', outcome(await call('resetAccessCode', { uid: other.uid, password: 'E2e-hacked-pw!' }, worker.token)) === 'PERMISSION_DENIED');
check('Αλλαγή email (setAccessCodeEmail)', outcome(await call('setAccessCodeEmail', { uid: other.uid, email: 'hacked@e2e.test' }, worker.token)) === 'PERMISSION_DENIED');
check('Διαγραφή κωδικού (deleteAccessCode)', outcome(await call('deleteAccessCode', { id: other.uid }, worker.token)) === 'PERMISSION_DENIED');
check('Αποστολή σύνοψης (sendSummaryNow)', outcome(await call('sendSummaryNow', {}, worker.token)) === 'PERMISSION_DENIED');
check('Δοκιμαστική ειδοποίηση (sendTestNotification)', outcome(await call('sendTestNotification', {}, worker.token)) === 'PERMISSION_DENIED');
check('Ανάγνωση Ιστορικού', (await fetch(`${FS}/movements`, { headers: auth(worker) })).status === 403);
check('Λίστα κωδικών', (await fetch(`${FS}/accessCodes`, { headers: auth(worker) })).status === 403);
check('Κωδικός άλλου χρήστη', (await fetch(`${FS}/accessCodes/${other.uid}`, { headers: auth(worker) })).status === 403);
check('Εγγραφή στο accessCodes (ρόλος στον εαυτό του)', (await patch(worker, `accessCodes/${worker.uid}`, { role: S('admin') })) === 403);
check('«Παραγγέλθηκε» (orderedAt)', (await patch(worker, `items/${itemA}`, { orderedBy: S('Μαρία') })) === 403);
check('Ρυθμίσεις ειδοποιήσεων', (await patch(worker, `notificationSettings/${worker.uid}`, { email: S('a@b.gr') })) === 403);

section('Εργάτης: αναφορές — μόνο με κίνηση, μόνο στο δικό του όνομα');
check('Αλλαγή κατάστασης χωρίς κίνηση στο Ιστορικό', (await patch(worker, `items/${itemA}`, { status: S('out') })) === 403);
{
  const before = await getDoc(`items/${itemA}`);
  const forged = reportWrites(worker, itemA, 'out', before, { statusBy: 'Νίκος' });
  check('Αναφορά με «Το δήλωσε» άλλου', (await commit(worker, forged.writes)) === 403);
  const asOther = reportWrites(worker, itemA, 'out', before, { userId: other.uid });
  check('Αναφορά με κίνηση στο όνομα άλλου', (await commit(worker, asOther.writes)) === 403);
}
let workerReport;
{
  const before = await getDoc(`items/${itemA}`);
  // Σχήμα και όρια κίνησης Εργάτη (SEC4 §4): κάθε παραβίαση → 403, χωρίς να αλλάξει το είδος.
  const bad = (name, overrides) => commit(worker, reportWrites(worker, itemA, 'out', before, overrides).writes).then((st) => check(name, st === 403, String(st)));
  await bad('Κίνηση αναφοράς με επιπλέον πεδίο', { extraMov: { isAdmin: { booleanValue: true } } });
  await bad('Κίνηση αναφοράς με πλαστό userDisplayName', { userDisplayName: 'Νίκος' });
  await bad('Κίνηση αναφοράς με note 5000 χαρακτήρων', { note: S('x'.repeat(5000)) });
  await bad('Κίνηση αναφοράς με amount string', { extraMov: { amount: S('5') } });
  await bad('Κίνηση αναφοράς με amount ≠ 0', { extraMov: { amount: { integerValue: '5' } } });
  await bad('Κίνηση αναφοράς με quantityBefore string', { extraMov: { quantityBefore: S('3') } });
  await bad('Κίνηση αναφοράς με quantityAfter εκτός εύρους', { extraMov: { quantityAfter: { integerValue: '2000000' } } });
  await bad('Κίνηση αναφοράς με ώρα συσκευής αντί για ώρα server', { clientTimestamp: new Date(Date.now() - 3600_000).toISOString() });
  check('…το είδος δεν άλλαξε από τις απορριφθείσες αναφορές', (await getDoc(`items/${itemA}`)).status?.stringValue === 'none');
  workerReport = reportWrites(worker, itemA, 'out', before);
  check('Κανονική αναφορά «Τελείωσε» (είδος + κίνηση)', (await commit(worker, workerReport.writes)) === 200);
}

section('Εργάτης: αναίρεση μόνο της δικής του, μέσα στο όριο');
{
  // Ο Διαχειριστής δηλώνει «Λίγο έμεινε» στο Β· η Μαρία δεν μπορεί να το αναιρέσει/ακυρώσει.
  const beforeB = await getDoc(`items/${itemB}`);
  const adminReport = reportWrites(admin, itemB, 'low', beforeB);
  check('(Ο Διαχειριστής δηλώνει «Λίγο έμεινε» στο Β)', (await commit(admin, adminReport.writes)) === 200);
  check('Αναίρεση αναφοράς άλλου', (await commit(worker, undoWrites(worker, itemB, adminReport.movId, beforeB))) === 403);
  check('«Ακύρωση αναφοράς» (κατάσταση → καμία, χωρίς κίνηση)', (await patch(worker, `items/${itemB}`, { status: S('none') })) === 403);
  const cancelMov = newId('cancel');
  check('Κίνηση «ακύρωση» από Εργάτη', (await commit(worker, [
    { update: { name: `${DOCS}/items/${itemB}`, fields: { status: S('none') } }, updateMask: { fieldPaths: ['status', 'statusBy', 'statusAt', 'statusReportId'] } },
    { update: { name: `${DOCS}/movements/${cancelMov}`, fields: { itemId: S(itemB), type: S('ακύρωση'), userId: S(worker.uid) } } },
  ])) === 403);
  check('«Αναιρέθηκε» σε αναφορά άλλου (μόνο η κίνηση)', (await patch(worker, `movements/${adminReport.movId}`, { undone: { booleanValue: true } })) === 403);

  // Ακύρωση αναφοράς ΑΛΛΟΥ από Εργάτη (χωρίς παραγγελία): επιτρέπεται, με κίνηση <αναφορά>_c και «Ακυρώθηκε από» στο είδος.
  const cancelWrites = [
    { update: { name: `${DOCS}/items/${itemB}`, fields: { status: S('none'), cancelledBy: S(worker.label), updatedBy: S(worker.label) } },
      updateMask: { fieldPaths: ['status', 'statusBy', 'statusAt', 'statusReportId', 'cancelledBy', 'cancelledAt', 'updatedBy'] },
      updateTransforms: [{ fieldPath: 'cancelledAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
    { update: { name: `${DOCS}/movements/${adminReport.movId}_c`, fields: {
      itemId: S(itemB), itemName: S('x'), type: S('ακύρωση'), amount: { integerValue: '0' }, quantityBefore: { integerValue: '3' }, quantityAfter: { integerValue: '3' },
      status: S('none'), previousStatus: S('low'), previousStatusBy: S('Διαχειριστής'), previousReportId: S(adminReport.movId),
      userId: S(worker.uid), userDisplayName: S(worker.label) } }, currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] },
  ];
  check('Ακύρωση αναφοράς Διαχειριστή από Εργάτη (είδος + κίνηση _c)', (await commit(worker, cancelWrites)) === 200);
  const cancelled = await getDoc(`items/${itemB}`);
  check('…το είδος είναι «καμία» με «Ακυρώθηκε από» τη Μαρία', cancelled.status?.stringValue === 'none' && cancelled.cancelledBy?.stringValue === worker.label);
  const cancelMovDoc = await getDoc(`movements/${adminReport.movId}_c`);
  check('…και η κίνηση «ακύρωση» καταγράφει ποιος ακύρωσε και ποιος είχε δηλώσει', cancelMovDoc.userDisplayName?.stringValue === worker.label && cancelMovDoc.previousStatusBy?.stringValue === 'Διαχειριστής');
  // Το Β ξαναδηλώνεται από τον Διαχειριστή, για τα επόμενα τεστ.
  check('(Ο Διαχειριστής ξαναδηλώνει «Λίγο έμεινε» στο Β)', (await commit(admin, reportWrites(admin, itemB, 'low', await getDoc(`items/${itemB}`)).writes)) === 200);
}
{
  const beforeA = { status: S('none') }; // πριν την αναφορά της Μαρίας
  check('Αναίρεση της δικής της αναφοράς μέσα σε 5"', (await commit(worker, undoWrites(worker, itemA, workerReport.movId, beforeA))) === 200);
  const after = await getDoc(`items/${itemA}`);
  check('…το είδος γύρισε σε «καμία» χωρίς «Το δήλωσε»', after.status?.stringValue === 'none' && !after.statusBy && !after.statusReportId);
  check('…η κίνηση μένει στο Ιστορικό ως αναιρεμένη', (await getDoc(`movements/${workerReport.movId}`)).undone?.booleanValue === true);
}
{
  const before = await getDoc(`items/${itemA}`);
  const late = reportWrites(worker, itemA, 'low', before);
  await commit(worker, late.writes);
  await sleep(11_000);
  check('Αναίρεση μετά από 11" (εκτός ορίου)', (await commit(worker, undoWrites(worker, itemA, late.movId, before))) === 403);
}

section('Εργάτης: βλάβη μόνο με κίνηση');
check('Βλάβη χωρίς κίνηση', (await patch(worker, `items/${machine}`, { faultDescription: S('Δεν ανάβει'), faultBy: S('Μαρία') })) === 403);
{
  const NUM = { amount: { integerValue: '0' }, quantityBefore: { integerValue: '3' }, quantityAfter: { integerValue: '3' } };
  const faultWrites = (movId, desc, mov = {}) => [
    { update: { name: `${DOCS}/items/${machine}`, fields: { faultDescription: S(desc), faultBy: S('Μαρία'), faultReportId: S(movId), updatedBy: S('Μαρία') } },
      updateMask: { fieldPaths: ['faultDescription', 'faultBy', 'faultReportId', 'updatedBy'] },
      updateTransforms: [{ fieldPath: 'faultAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
    { update: { name: `${DOCS}/movements/${movId}`, fields: { itemId: S(machine), itemName: S('x'), type: S('βλάβη'), ...NUM, note: S(desc), userId: S(worker.uid), userDisplayName: S(worker.label), ...mov } },
      currentDocument: { exists: false }, updateTransforms: mov.timestamp ? [] : [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] },
  ];
  const badFault = async (name, desc, mov) => check(name, (await commit(worker, faultWrites(newId('fault'), desc, mov))) === 403);
  await badFault('Κίνηση βλάβης με επιπλέον πεδίο', 'Δεν ανάβει', { isAdmin: { booleanValue: true } });
  await badFault('Κίνηση βλάβης με πλαστό userDisplayName', 'Δεν ανάβει', { userDisplayName: S('Νίκος') });
  await badFault('Κίνηση βλάβης με note 5000 χαρακτήρων', 'x'.repeat(5000));
  await badFault('Κίνηση βλάβης με amount string', 'Δεν ανάβει', { amount: S('5') });
  await badFault('Κίνηση βλάβης με quantityAfter string', 'Δεν ανάβει', { quantityAfter: S('3') });
  await badFault('Κίνηση βλάβης με ώρα συσκευής', 'Δεν ανάβει', { timestamp: { timestampValue: new Date(Date.now() - 3600_000).toISOString() } });
  check('Κανονική βλάβη (είδος + κίνηση)', (await commit(worker, faultWrites(newId('fault'), 'Δεν ανάβει'))) === 200);
  check('«Επισκευάστηκε» από Εργάτη', (await patch(worker, `items/${machine}`, { faultAt: { nullValue: null } })) === 403);
}

section('Εργάτης: δικά του «Συχνά» μόνο');
check('Δικά του «Συχνά»', (await patch(worker, `userPrefs/${worker.uid}`, { favorites: { arrayValue: { values: [S(itemA)] } } })) === 200);
check('«Συχνά» άλλου', (await patch(worker, `userPrefs/${other.uid}`, { favorites: { arrayValue: { values: [S(itemA)] } } })) === 403);

section('Διαχειριστής');
check('Επεξεργασία είδους', (await patch(admin, `items/${itemA}`, { quantity: { integerValue: '7' } })) === 200);
check('Αλλαγή ρόλου: Μαρία → Διαχειριστής', outcome(await call('setAccessCodeRole', { id: worker.uid, role: 'admin' }, admin.token)) === 'OK');
check('…ισχύει αμέσως: η Μαρία διαβάζει το Ιστορικό', (await fetch(`${FS}/movements`, { headers: auth(worker) })).status === 200);
check('Αλλαγή ρόλου: Μαρία → Εργάτης', outcome(await call('setAccessCodeRole', { id: worker.uid, role: 'worker' }, admin.token)) === 'OK');
check('…και χάνει αμέσως την πρόσβαση στο Ιστορικό', (await fetch(`${FS}/movements`, { headers: auth(worker) })).status === 403);
const demote = await call('setAccessCodeRole', { id: admin.uid, role: 'worker' }, admin.token);
check('Ο τελευταίος Διαχειριστής δεν γίνεται Εργάτης', outcome(demote) === 'FAILED_PRECONDITION', demote.error?.message);
check('Άκυρος ρόλος', outcome(await call('setAccessCodeRole', { id: worker.uid, role: 'root' }, admin.token)) === 'INVALID_ARGUMENT');
{
  // Ακύρωση αναφοράς από Διαχειριστή (όπως ο client): είδος → καμία + κίνηση «ακύρωση».
  const movId = newId('cancel');
  check('«Ακύρωση αναφοράς» από Διαχειριστή', (await commit(admin, [
    { update: { name: `${DOCS}/items/${itemB}`, fields: { status: S('none'), updatedBy: S('Διαχειριστής') } },
      updateMask: { fieldPaths: ['status', 'statusBy', 'statusAt', 'statusReportId', 'orderedBy', 'orderedAt', 'updatedBy'] } },
    { update: { name: `${DOCS}/movements/${movId}`, fields: { itemId: S(itemB), itemName: S('x'), type: S('ακύρωση'), status: S('none'), previousStatus: S('low'), userId: S(admin.uid) } },
      updateTransforms: [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] },
  ])) === 200);
}

section('Διαχειριστής: δημιουργία χρήστη, κωδικοί και email');
{
  const label = 'Δοκιμαστικός';
  const email = emailFor(label);
  const dup = await call('createAccessCode', { label: 'Αντίγραφο', email: emailFor('Μαρία'), password: 'E2e-dup-pass!', role: 'worker' }, admin.token);
  check('createAccessCode με email που υπάρχει → ALREADY_EXISTS', outcome(dup) === 'ALREADY_EXISTS', dup.error?.message);
  check('createAccessCode με κωδικό < 8 χαρακτήρες → INVALID_ARGUMENT', outcome(await call('createAccessCode', { label, email, password: '1234567', role: 'worker' }, admin.token)) === 'INVALID_ARGUMENT');
  for (const weak of ['abcdefg1!', 'Abcdefgh1', 'Αβγδεζη!1']) {
    check(`createAccessCode με αδύναμο κωδικό «${weak}» → INVALID_ARGUMENT`, outcome(await call('createAccessCode', { label, email, password: weak, role: 'worker' }, admin.token)) === 'INVALID_ARGUMENT');
  }
  check('createAccessCode με άκυρο email → INVALID_ARGUMENT', outcome(await call('createAccessCode', { label, email: 'xyz', password: 'E2e-valid-pw!', role: 'worker' }, admin.token)) === 'INVALID_ARGUMENT');
  check('createAccessCode με άκυρο ρόλο → INVALID_ARGUMENT', outcome(await call('createAccessCode', { label, email, password: 'E2e-valid-pw!', role: 'root' }, admin.token)) === 'INVALID_ARGUMENT');
  check('(Κανένας λογαριασμός δεν έμεινε από τις αποτυχημένες κλήσεις)', !(await signInWithPassword(email, 'E2e-valid-pw!')).idToken);
  const made = await call('createAccessCode', { label, email: ` ${email.toUpperCase()} `, password: 'E2e-first-pw!', role: 'worker' }, admin.token);
  check('createAccessCode: ο χρήστης φτιάχνεται (email σε πεζά)', outcome(made) === 'OK' && made.result?.email === email, JSON.stringify(made));
  const doc = await getDoc(`accessCodes/${made.result?.id}`);
  check('…έγγραφο με email, ρόλο και οργανισμό, χωρίς hash ή salt', doc.email?.stringValue === email && doc.role?.stringValue === 'worker' && doc.orgId?.stringValue && !doc.hash && !doc.salt, Object.keys(doc).join(','));
  const first = await signInWithPassword(email, 'E2e-first-pw!');
  check('…και συνδέεται με τον αρχικό κωδικό', Boolean(first.idToken));
  check('…το token έχει το orgId', JSON.parse(Buffer.from(first.idToken.split('.')[1], 'base64url').toString()).orgId === doc.orgId.stringValue);
  const lookup = async () => (await (await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/projects/demo-stocktracer/accounts:lookup', { method: 'POST', headers: OWNER, body: JSON.stringify({ localId: [made.result.id] }) })).json()).users?.[0];
  const validSinceBefore = Number((await lookup()).validSince ?? 0);
  await sleep(1100);
  const reset = await call('resetAccessCode', { uid: made.result.id, password: 'E2e-second-pw!' }, admin.token);
  check('resetAccessCode: νέος κωδικός', outcome(reset) === 'OK');
  check('…ο παλιός κωδικός δεν ισχύει πια', !(await signInWithPassword(email, 'E2e-first-pw!')).idToken);
  check('…ο νέος ισχύει', Boolean((await signInWithPassword(email, 'E2e-second-pw!')).idToken));
  // Ο emulator δεν απορρίπτει το παλιό refresh token, αλλά καταγράφει την ακύρωση (validSince): στην παραγωγή το Auth το επιβάλλει.
  const validSinceAfter = Number((await lookup()).validSince ?? 0);
  check('…και τα παλιά refresh tokens ακυρώθηκαν (validSince μετακινήθηκε)', validSinceAfter > validSinceBefore, `${validSinceBefore} → ${validSinceAfter}`);
  for (const weak of ['abcdefg1!', 'Abcdefgh1', 'Αβγδεζη!1']) {
    check(`resetAccessCode με αδύναμο κωδικό «${weak}» → INVALID_ARGUMENT`, outcome(await call('resetAccessCode', { uid: made.result.id, password: weak }, admin.token)) === 'INVALID_ARGUMENT');
  }
  check('resetAccessCode: κωδικός < 8 χαρακτήρες → INVALID_ARGUMENT', outcome(await call('resetAccessCode', { uid: made.result.id, password: 'short' }, admin.token)) === 'INVALID_ARGUMENT');
  check('resetAccessCode: άγνωστος χρήστης → NOT_FOUND', outcome(await call('resetAccessCode', { uid: 'nobody', password: 'E2e-second-pw!' }, admin.token)) === 'NOT_FOUND');
  const newEmail = emailFor('Δοκιμαστικός 2');
  check('setAccessCodeEmail: αλλαγή email', outcome(await call('setAccessCodeEmail', { uid: made.result.id, email: newEmail }, admin.token)) === 'OK');
  check('…έγγραφο και λογαριασμός Auth έχουν το νέο', (await getDoc(`accessCodes/${made.result.id}`)).email?.stringValue === newEmail && Boolean((await signInWithPassword(newEmail, 'E2e-second-pw!')).idToken) && !(await signInWithPassword(email, 'E2e-second-pw!')).idToken);
  check('setAccessCodeEmail με email άλλου → ALREADY_EXISTS', outcome(await call('setAccessCodeEmail', { uid: made.result.id, email: emailFor('Μαρία') }, admin.token)) === 'ALREADY_EXISTS');
  check('setAccessCodeEmail με άκυρο email → INVALID_ARGUMENT', outcome(await call('setAccessCodeEmail', { uid: made.result.id, email: 'xyz' }, admin.token)) === 'INVALID_ARGUMENT');
  check('Ο Διαχειριστής δεν υποβιβάζει τον εαυτό του', outcome(await call('setAccessCodeRole', { id: admin.uid, role: 'worker' }, admin.token)) === 'FAILED_PRECONDITION');
  check('Ο Διαχειριστής δεν διαγράφει τον εαυτό του', outcome(await call('deleteAccessCode', { id: admin.uid }, admin.token)) === 'FAILED_PRECONDITION');
  check('Διαγραφή του χρήστη: ο λογαριασμός Auth φεύγει', outcome(await call('deleteAccessCode', { id: made.result.id }, admin.token)) === 'OK' && !(await signInWithPassword(newEmail, 'E2e-second-pw!')).idToken);
}

section('Διαγραμμένος χρήστης');
check('(Ο Νίκος διαβάζει είδη πριν τη διαγραφή)', (await fetch(`${FS}/items`, { headers: auth(other) })).status === 200);
check('Διαγραφή του Νίκου από τον Διαχειριστή', outcome(await call('deleteAccessCode', { id: other.uid }, admin.token)) === 'OK');
check('Ο Νίκος: επόμενο αίτημα στη βάση → 403', (await fetch(`${FS}/items`, { headers: auth(other) })).status === 403);
check('Ο Νίκος: αναφορά → 403', (await commit(other, reportWrites(other, itemA, 'out', await getDoc(`items/${itemA}`)).writes)) === 403);
const refresh = await fetch('http://127.0.0.1:9199/securetoken.googleapis.com/v1/token?key=demo-api-key', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=invalid',
});
check('Ο Νίκος: δεν μπορεί να συνδεθεί ξανά με τον παλιό κωδικό', !(await signInWithPassword(emailFor('Νίκος'), passwordFor('2222'))).idToken);
void refresh;

// Καθαρισμός ειδών δοκιμής
for (const id of [itemA, itemB, machine]) await fetch(`${FS}/items/${id}`, { method: 'DELETE', headers: OWNER });
await save();
