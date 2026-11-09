// Μηχανήματα / βλάβες από άκρη σε άκρη, με δύο κινητά (Εργάτης + Διαχειριστής) σε 360px:
// Αναφορά βλάβης (υποχρεωτική περιγραφή) → λίστα «Βλάβες» → Επισκευάστηκε, + Ιστορικό, + server.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5173/';
const FS = 'http://127.0.0.1:8080/v1/projects/demo-stocktracer/databases/(default)/documents';
const FN = 'http://127.0.0.1:5001/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const save = () =>
  writeFile(path.join(HERE, 'fault-flow.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('uncaughtException', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures += 1; await save(); process.exit(1); });
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures += 1; await save(); process.exit(1); });

// ── Αφετηρία: δύο μηχανήματα (ένα μόνο από την κατηγορία, χωρίς `kind`) και καθαρό ιστορικό ──
const MACHINE = 'Σκούπα νερού';
const MACHINE2 = 'Μηχανή πλύσης δαπέδου';
{
  const { documents = [] } = await (await fetch(`${FS}/items?pageSize=300`, { headers: OWNER })).json();
  for (const d of documents.filter((d) => [MACHINE, MACHINE2].includes(d.fields.name?.stringValue))) {
    await fetch(`http://127.0.0.1:8080/v1/${d.name}`, { method: 'DELETE', headers: OWNER });
  }
  const { documents: movs = [] } = await (await fetch(`${FS}/movements?pageSize=500`, { headers: OWNER })).json();
  for (const m of movs.filter((m) => [MACHINE, MACHINE2].includes(m.fields.itemName?.stringValue))) {
    await fetch(`http://127.0.0.1:8080/v1/${m.name}`, { method: 'DELETE', headers: OWNER });
  }
}
const createItem = async (fields) => {
  const res = await fetch(`${FS}/items`, { method: 'POST', headers: OWNER, body: JSON.stringify({ fields }) });
  return (await res.json()).name.split('/').pop();
};
const base = (name) => ({
  name: { stringValue: name }, unit: { stringValue: 'τεμ.' }, quantity: { integerValue: '1' },
  minQuantity: { integerValue: '0' }, location: { stringValue: 'Αποθήκη' }, status: { stringValue: 'none' },
  updatedBy: { stringValue: 'test' },
});
// Χωρίς `kind`: μηχάνημα μόνο επειδή η κατηγορία είναι «Μηχανήματα».
const machineId = await createItem({ ...base(MACHINE), category: { stringValue: 'Μηχανήματα' } });
// Ρητό `kind` σε άλλη κατηγορία· με παλιά κατάσταση «out» που πρέπει να αγνοείται.
const machine2Id = await createItem({ ...base(MACHINE2), category: { stringValue: 'Εξοπλισμός' }, kind: { stringValue: 'machine' }, status: { stringValue: 'out' } });

const workerToken = async () => {
  const { result } = await (await fetch(`${FN}/loginWithCode`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { label: 'Μαρία', code: '1111' } }) })).json();
  const { idToken } = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: result.token, returnSecureToken: true }) })).json();
  return idToken;
};
const workerUid = async (idToken) => JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).user_id;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const login = async (page, name, code) => {
  await page.goto(APP);
  await page.getByText('Εισάγετε τον κωδικό σας').waitFor();
  await page.locator('#login-name').fill(name);
  for (const d of code) await page.getByRole('button', { name: d, exact: true }).click();
  await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
};
const row = (page, name) => page.locator('div.group', { has: page.getByText(name, { exact: true }) });
const toast = (page, text) => page.locator('[role="status"]', { hasText: text }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const noOverflow = async (page, name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${name}: χωρίς οριζόντια κύλιση στα 360px`, over <= 0, over > 0 ? `+${over}px` : '');
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('.panel button, .panel input')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const p = el.closest('.panel').getBoundingClientRect();
        return r.width > 0 && (r.right > p.right + 0.5 || r.left < p.left - 0.5);
      })
      .map((el) => (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 25))
  );
  check(`${name}: κανένα κουμπί δεν κόβεται`, clipped.length === 0, clipped.join(', '));
};

const worker = await phone();
const admin = await phone();
await login(worker, 'Μαρία', '1111');
await login(admin, 'Διαχειριστής', '9999');
await worker.getByRole('button', { name: 'Όλα', exact: true }).first().click();
await worker.getByPlaceholder(/Αναζήτηση/).first().fill('σκουπα');
await worker.waitForTimeout(500);

// 1. Μηχάνημα: μόνο «Αναφορά βλάβης», χωρίς κουμπιά έλλειψης
const wRow = row(worker, MACHINE);
check('1. Η κατηγορία «Μηχανήματα» κάνει το είδος μηχάνημα (κουμπί «Αναφορά βλάβης»)', (await wRow.getByRole('button', { name: 'Αναφορά βλάβης' }).count()) === 1);
check('…χωρίς «Λίγο έμεινε» / «Τελείωσε»', (await wRow.getByRole('button', { name: /Λίγο έμεινε|Τελείωσε/ }).count()) === 0);
const btnBox = await wRow.getByRole('button', { name: 'Αναφορά βλάβης' }).boundingBox();
check('Το κουμπί είναι 48px και σε όλο το πλάτος', Math.round(btnBox.height) === 48 && btnBox.width > 300, `${Math.round(btnBox.width)}×${Math.round(btnBox.height)}`);

// 2. Υποχρεωτική περιγραφή
await wRow.getByRole('button', { name: 'Αναφορά βλάβης' }).click();
await wRow.getByRole('button', { name: 'Αποστολή' }).click();
check('2. Χωρίς περιγραφή: μήνυμα και καμία αποστολή', (await wRow.getByText('Γράψτε μια σύντομη περιγραφή της βλάβης.').count()) === 1);
await noOverflow(worker, '30-fault-form');
await wRow.getByLabel('Τι πρόβλημα έχει; *').fill('Δεν ρουφάει, κάνει θόρυβο');
await wRow.getByRole('button', { name: 'Αποστολή' }).click();
check('…με περιγραφή: toast «Βλάβη: Σκούπα νερού»', await toast(worker, `Βλάβη: ${MACHINE}`));
await worker.waitForTimeout(1200);
const wText = (await wRow.innerText()).replace(/\s+/g, ' ');
check('Στη γραμμή: «Βλάβη: Δεν ρουφάει… — Το δήλωσε: Μαρία»', /Βλάβη: Δεν ρουφάει, κάνει θόρυβο — Το δήλωσε: Μαρία, σήμερα \d\d:\d\d/.test(wText), wText.slice(0, 120));
const toasts = (await worker.locator('[role="status"]').allInnerTexts()).join(' | ');
check('…και κουμπί «Βλάβη δηλώθηκε» ανενεργό', await wRow.getByRole('button', { name: 'Βλάβη δηλώθηκε' }).isDisabled({ timeout: 3000 }).catch(() => false), toasts);
await noOverflow(worker, '31-fault-reported');

// 3. Server: δεύτερη βλάβη / επισκευή από Εργάτη / έλλειψη σε μηχάνημα απορρίπτονται
{
  const idToken = await workerToken();
  const uid = await workerUid(idToken);
  const auth = { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' };
  const docName = (id) => `projects/demo-stocktracer/databases/(default)/documents/items/${id}`;
  const commit = (writes) => fetch(`${FS.replace('/documents', '/documents:commit')}`, { method: 'POST', headers: auth, body: JSON.stringify({ writes }) });
  // Όπως ο client: η βλάβη του είδους δείχνει (faultReportId) στην κίνηση του ίδιου batch.
  const faultBatch = (id, text) => {
    const movId = `test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return [
      { update: { name: docName(id), fields: { faultDescription: { stringValue: text }, faultBy: { stringValue: 'Μαρία' }, faultReportId: { stringValue: movId } } },
        updateMask: { fieldPaths: ['faultDescription', 'faultBy', 'faultReportId'] },
        updateTransforms: [{ fieldPath: 'faultAt', setToServerValue: 'REQUEST_TIME' }] },
      { update: { name: `projects/demo-stocktracer/databases/(default)/documents/movements/${movId}`,
        fields: { itemId: { stringValue: id }, itemName: { stringValue: 'x' }, type: { stringValue: 'βλάβη' }, note: { stringValue: text }, userId: { stringValue: uid } } } },
    ];
  };
  let res = await commit(faultBatch(machineId, 'Δεύτερη βλάβη'));
  check('3. Server: δεύτερη βλάβη ενώ υπάρχει ανοιχτή → απορρίπτεται', res.status === 403, `HTTP ${res.status}`);
  res = await fetch(`${FS}/items/${machineId}?updateMask.fieldPaths=faultAt&updateMask.fieldPaths=faultDescription`, { method: 'PATCH', headers: auth, body: JSON.stringify({ fields: {} }) });
  check('Server: ο Εργάτης δεν μπορεί να κλείσει βλάβη', res.status === 403, `HTTP ${res.status}`);
  res = await fetch(`${FS}/items/${machine2Id}?updateMask.fieldPaths=status`, { method: 'PATCH', headers: auth, body: JSON.stringify({ fields: { status: { stringValue: 'low' } } }) });
  check('Server: «Λίγο έμεινε» σε μηχάνημα απορρίπτεται', res.status === 403, `HTTP ${res.status}`);
  res = await commit(faultBatch(machine2Id, 'ab'));
  check('Server: περιγραφή κάτω από 3 χαρακτήρες απορρίπτεται', res.status === 403, `HTTP ${res.status}`);
  res = await commit(faultBatch(machine2Id, 'Χαλασμένη μπαταρία'));
  check('Server: έγκυρη βλάβη Εργάτη (ρητό kind) → δεκτή', res.status === 200, `HTTP ${res.status}`);
}

// 4. Διαχειριστής: καρτέλα «Βλάβες» με αριθμό, όχι στην Παραγγελία
await admin.waitForTimeout(1500);
const faultsTab = admin.locator('nav button', { hasText: 'Βλάβες' });
check('4. Καρτέλα «Βλάβες» με αριθμό 2', /2/.test(await faultsTab.innerText()), (await faultsTab.innerText()).replace(/\s+/g, ' '));
check('Οι 4 καρτέλες χωράνε (καμία «Κωδικοί»)', (await admin.locator('nav button', { hasText: 'Κωδικοί' }).count()) === 0);
await faultsTab.click();
await admin.getByText('Βλάβες μηχανημάτων').waitFor();
const faultsText = (await admin.locator('main').innerText()).replace(/\s+/g, ' ');
check('Η λίστα δείχνει περιγραφή και ποιος τη δήλωσε', /Δεν ρουφάει, κάνει θόρυβο/.test(faultsText) && /Το δήλωσε: Μαρία/.test(faultsText));
await noOverflow(admin, '32-faults-list');
await admin.locator('nav button', { hasText: 'Παραγγελία' }).click();
await admin.waitForTimeout(400);
check('Τα μηχανήματα δεν μπαίνουν στη λίστα παραγγελίας', (await admin.locator('main').getByText(MACHINE2, { exact: true }).count()) === 0 && (await admin.locator('main').getByText(MACHINE, { exact: true }).count()) === 0);

// 5. Επισκευάστηκε
await faultsTab.click();
const fRow = admin.locator('section div.space-y-2', { has: admin.getByText(MACHINE, { exact: true }) });
await fRow.getByRole('button', { name: 'Επισκευάστηκε' }).click();
check('5. «Επισκευάστηκε»: toast', await toast(admin, `Επισκευάστηκε: ${MACHINE}`));
await admin.waitForTimeout(800);
check('…φεύγει από τη λίστα, ο αριθμός γίνεται 1', (await admin.locator('main').getByText(MACHINE, { exact: true }).count()) === 0 && /1/.test(await faultsTab.innerText()));
await worker.waitForTimeout(1500);
check('Ο Εργάτης βλέπει ξανά ενεργό «Αναφορά βλάβης» (ζωντανά)', !(await wRow.getByRole('button', { name: 'Αναφορά βλάβης' }).isDisabled()) && !/Βλάβη:/.test(await wRow.innerText()));

// 6. Ιστορικό: Βλάβη → Επισκευάστηκε, με φίλτρο «Βλάβες»
await admin.locator('nav button', { hasText: 'Ιστορικό' }).click();
await admin.getByRole('button', { name: 'Βλάβες', exact: true }).click();
await admin.getByPlaceholder('Αναζήτηση σε κινήσεις ή χρήστες').fill(MACHINE);
await admin.waitForTimeout(500);
const lines = (await admin.locator('section .divide-y > div').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
const steps = lines.map((t) => (t.match(/^(Βλάβη|Επισκευάστηκε)/) || ['?'])[0]).reverse();
check('6. Ιστορικό: Βλάβη → Επισκευάστηκε', steps.join(' → ') === 'Βλάβη → Επισκευάστηκε', steps.join(' → '));
check('…με χρήστη και περιγραφή σε κάθε βήμα', /Μαρία.*Δεν ρουφάει/.test(lines[1] || '') && /Διαχειριστής.*Δεν ρουφάει/.test(lines[0] || ''), lines.join(' | ').slice(0, 160));
await noOverflow(admin, '33-history-faults');

// 7. Νέο είδος: κατηγορία «Μηχανήματα» → Τύπος «Μηχάνημα»
await admin.locator('nav button', { hasText: 'Απόθεμα' }).click();
await admin.locator('button[aria-label="Προσθήκη νέου είδους"]').click();
await admin.locator('#item-kind').waitFor();
await admin.getByPlaceholder('π.χ. Υγρά').fill('Μηχανήματα');
check('7. Νέο είδος: «Μηχανήματα» → Τύπος «Μηχάνημα» αυτόματα', (await admin.locator('#item-kind').inputValue()) === 'machine');
await admin.getByPlaceholder('π.χ. Υγρά').fill('Υγρά');
check('…άλλη κατηγορία → πίσω σε «Αναλώσιμο»', (await admin.locator('#item-kind').inputValue()) === 'consumable');
await admin.screenshot({ path: path.join(OUT, '34-item-kind.png') });

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
