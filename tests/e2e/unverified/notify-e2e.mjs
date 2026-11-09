// Ειδοποιήσεις από άκρη σε άκρη στους emulators: rules, trigger «Τελείωσε», σύνοψη, ρυθμίσεις.
// Στους emulators το push δεν παραδίδεται (skipped-emulator) και χωρίς κλειδί Resend το email
// καταγράφεται ως skipped-no-key — ελέγχουμε το «σε ποιον / από ποιο κανάλι / με τι κείμενο».
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';

const DB = 'projects/demo-stocktracer/databases/(default)/documents';
const FS = `http://127.0.0.1:8080/v1/${DB}`;
const FN = 'http://127.0.0.1:5001/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.output');
mkdirSync(HERE, { recursive: true });

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const section = (t) => results.push(`— ${t} —`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const str = (v) => ({ stringValue: v });

const callFn = async (name, data, token) => {
  const res = await fetch(`${FN}/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ data: data ?? null }),
  });
  return res.json();
};
const login = async (label, code) => {
  const { result } = await callFn('loginWithCode', { label, code });
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: result.token, returnSecureToken: true }),
  });
  const { idToken } = await r.json();
  const uid = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).user_id;
  return { token: idToken, uid, label };
};
const commit = async (user, writes) => {
  const res = await fetch(`${FS}:commit`, {
    method: 'POST', headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }),
  });
  return res.status;
};
// Το ίδιο batch με το reportStatus της εφαρμογής.
const report = (user, itemId, itemName, status, previous = 'none') =>
  commit(user, [
    {
      update: { name: `${DB}/items/${itemId}`, fields: { status: str(status), statusBy: str(user.label), updatedBy: str(user.label) } },
      updateMask: { fieldPaths: ['status', 'statusBy', 'updatedBy'] },
      updateTransforms: [{ fieldPath: 'statusAt', setToServerValue: 'REQUEST_TIME' }],
    },
    {
      update: {
        name: `${DB}/movements/m${Math.random().toString(36).slice(2, 12)}`,
        fields: { itemId: str(itemId), itemName: str(itemName), type: str('αναφορά'), status: str(status), previousStatus: str(previous), userId: str(user.uid), userDisplayName: str(user.label), amount: { integerValue: '0' } },
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }],
    },
  ]);
const settingsWrite = (user, uid, fields) =>
  commit(user, [{ update: { name: `${DB}/notificationSettings/${uid}`, fields }, updateMask: { fieldPaths: Object.keys(fields) } }]);
const readLog = async () => {
  const { documents = [] } = await (await fetch(`${FS}/notificationLog?pageSize=300`, { headers: OWNER })).json();
  return documents.map((d) => Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, v.stringValue ?? v.nullValue ?? v.timestampValue])));
};
const clearLog = async () => {
  const { documents = [] } = await (await fetch(`${FS}/notificationLog?pageSize=300`, { headers: OWNER })).json();
  await Promise.all(documents.map((d) => fetch(`http://127.0.0.1:8080/v1/${d.name}`, { method: 'DELETE', headers: OWNER })));
};
const waitForLog = async (count, ms = 12000) => {
  for (let t = 0; t < ms; t += 500) {
    const log = await readLog();
    if (log.length >= count) return log;
    await sleep(500);
  }
  return readLog();
};
const map = (v) => ({ mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'boolean' ? { booleanValue: x } : str(x)])) } });

// ── Setup ──
const { documents: items = [] } = await (await fetch(`${FS}/items?pageSize=300`, { headers: OWNER })).json();
const resetItems = async () => {
  for (const d of items) {
    const mask = ['status', 'statusBy', 'statusAt', 'orderedBy', 'orderedAt'].map((f) => `updateMask.fieldPaths=${f}`).join('&');
    await fetch(`http://127.0.0.1:8080/v1/${d.name}?${mask}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { status: str('none') } }) });
  }
};
await resetItems();
const pick = (name) => items.find((d) => d.fields.name?.stringValue === name).name.split('/').pop();
const admin = await login('Διαχειριστής', '9999');
const maria = await login('Μαρία', '1111');
await fetch(`${FS}/notificationSettings/${admin.uid}`, { method: 'DELETE', headers: OWNER });
await clearLog();

section('Rules');
const adminSettings = {
  email: str('admin@example.gr'),
  instantOut: map({ push: true, email: true }),
  dailySummary: map({ push: true, email: true, time: '08:00' }),
  tokens: { arrayValue: { values: [str('fake-device-token')] } },
};
check('Ο Διαχειριστής αποθηκεύει τις ρυθμίσεις του', (await settingsWrite(admin, admin.uid, adminSettings)) === 200);
check('Η Μαρία (Εργάτης) δεν έχει ρυθμίσεις ειδοποιήσεων', (await settingsWrite(maria, maria.uid, { email: str('m@x.gr') })) === 403);
check('Η Μαρία δεν γράφει στις ρυθμίσεις του Διαχειριστή', (await settingsWrite(maria, admin.uid, { email: str('hack@x.gr') })) === 403);
const peek = await fetch(`${FS}/notificationSettings/${admin.uid}`, { headers: { Authorization: `Bearer ${maria.token}` } });
check('Η Μαρία δεν διαβάζει τις ρυθμίσεις (email, συσκευές) του Διαχειριστή', peek.status === 403);
check('Ο Διαχειριστής δεν γράφει το lastSummaryDate (μόνο server)', (await settingsWrite(admin, admin.uid, { lastSummaryDate: str('2099-01-01') })) === 403);
const many = { arrayValue: { values: Array.from({ length: 21 }, (_, i) => str(`t${i}`)) } };
check('Όριο 20 συσκευών', (await settingsWrite(admin, admin.uid, { tokens: many })) === 403);

section('Άμεσο «Τελείωσε»');
check('Η Μαρία δηλώνει «Τελείωσε» (Υγρό τζαμιών)', (await report(maria, pick('Υγρό τζαμιών'), 'Υγρό τζαμιών', 'out')) === 200);
let log = await waitForLog(2);
const instant = log.filter((l) => l.kind === 'instant-out');
check('Ειδοποίηση στον Διαχειριστή από 2 κανάλια', instant.length === 2 && instant.every((l) => l.recipient === 'Διαχειριστής'), instant.map((l) => `${l.channel}:${l.status}`).join(', '));
check('…με το είδος στον τίτλο', instant.every((l) => l.title === 'Τελείωσε: Υγρό τζαμιών'));
check('Push → στη συσκευή του (emulator: δεν παραδίδεται)', instant.some((l) => l.channel === 'push' && l.status === 'skipped-emulator' && /1 συσκευές/.test(l.detail)));
check('Email → στη διεύθυνσή του (χωρίς κλειδί Resend: δεν στέλνεται)', instant.some((l) => l.channel === 'email' && l.status === 'skipped-no-key' && l.detail === 'admin@example.gr'));

await clearLog();
check('Η Μαρία δηλώνει «Λίγο έμεινε» (Χαρτί υγείας)', (await report(maria, pick('Χαρτί υγείας'), 'Χαρτί υγείας', 'low')) === 200);
await sleep(4000);
check('«Λίγο έμεινε» → καμία άμεση ειδοποίηση', (await readLog()).length === 0);

check('Ο ίδιος ο Διαχειριστής δηλώνει «Τελείωσε» (Κρεμοσάπουνο)', (await report(admin, pick('Κρεμοσάπουνο'), 'Κρεμοσάπουνο', 'out')) === 200);
await sleep(4000);
check('…δεν ειδοποιείται για τη δική του αναφορά', (await readLog()).length === 0);

check('Ο Διαχειριστής απενεργοποιεί το άμεσο (push & email)', (await settingsWrite(admin, admin.uid, { instantOut: map({ push: false, email: false }) })) === 200);
check('Η Μαρία δηλώνει «Τελείωσε» (Κουβάς με στίφτη)', (await report(maria, pick('Κουβάς με στίφτη'), 'Κουβάς με στίφτη', 'out')) === 200);
await sleep(4000);
check('Απενεργοποιημένο → καμία ειδοποίηση', (await readLog()).length === 0);

section('Ημερήσια σύνοψη (Αποστολή τώρα — ίδιος κώδικας με την προγραμματισμένη)');
const sum = await callFn('sendSummaryNow', null, admin.token);
check('Υπάρχουν ελλείψεις → στέλνεται', sum.result && sum.result.empty === false, JSON.stringify(sum.result?.deliveries?.map((d) => `${d.channel}:${d.status}`)));
log = await waitForLog(2, 4000);
const summaryLog = log.filter((l) => l.kind === 'daily-summary');
check('Σύνοψη από push & email στον Διαχειριστή', summaryLog.length === 2 && summaryLog.every((l) => l.title === 'Σύνοψη ελλείψεων'));
check('Η Μαρία δεν μπορεί να ζητήσει σύνοψη', /PERMISSION_DENIED/.test(JSON.stringify(await callFn('sendSummaryNow', null, maria.token))));

await resetItems();
await clearLog();
const empty = await callFn('sendSummaryNow', null, admin.token);
check('Καμία έλλειψη → δεν στέλνεται τίποτα', empty.result?.empty === true && (await readLog()).length === 0);

section('Δοκιμαστική ειδοποίηση');
const test = await callFn('sendTestNotification', null, admin.token);
check('Δοκιμή → push & email', test.result?.deliveries?.length === 2, JSON.stringify(test.result?.deliveries?.map((d) => `${d.channel}:${d.status}`)));

// Επαναφορά ρυθμίσεων σε προεπιλογές (για δοκιμή στο UI).
await fetch(`${FS}/notificationSettings/${admin.uid}`, { method: 'DELETE', headers: OWNER });
await clearLog();

await writeFile(path.join(HERE, 'notify-e2e.txt'),
  `${results.join('\n')}\n\n${results.filter((r) => /^[✓✗]/.test(r)).length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
