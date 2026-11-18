// Μετάβαση παλιών χρηστών (χωρίς email) με το script migrate-emails.mjs: --export, --dry-run, κανονική εκτέλεση,
// ξανατρέξιμο, και ότι μετά οι χρήστες συνδέονται με email/κωδικό κρατώντας το ΙΔΙΟ uid και τα δεδομένα τους.
// Μόνο στο δοκιμαστικό σετ emulators (ποτέ παραγωγή).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { orgFs, ROOT } from './paths.mjs';
import { newOrganization } from './orgs.mjs';
import { call, clearAuth, decodeToken, passwordFor, signInWithPassword } from './helpers/auth.mjs';

const { connect } = await import('../../functions/scripts/target.mjs');

const HERE = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(path.join(HERE, '.output'), { recursive: true });
const SCRIPT = path.join(HERE, '../../functions/scripts/migrate-emails.mjs');
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const AUTH = 'http://127.0.0.1:9199';
// Το δοκιμαστικό σετ, ρητά: ποτέ το κανονικό (8080/9099) ή η παραγωγή.
const TEST_ENV = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199', GCLOUD_PROJECT: 'demo-stocktracer' };
const ORG = 'org-mig';
const OTHER_ORG = 'org-mig-other';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures += 1; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, '.output', 'migrate-emails.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`); failures += 1; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const S = (v) => ({ stringValue: v });
const ownerPut = async (url, fields) => {
  const res = await fetch(url, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`owner ${url}: ${res.status} ${await res.text()}`);
};
const ownerGet = async (url) => { const res = await fetch(url, { headers: OWNER }); return res.status === 200 ? res.json() : null; };

// Το script τρέχει σε δικό του φάκελο: τα CSV (με email και συνδέσμους) δεν μένουν στο έργο.
const work = mkdtempSync(path.join(os.tmpdir(), 'migrate-emails-'));
const run = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: work, env: { ...process.env, ...TEST_ENV }, encoding: 'utf8' });
const file = (name) => path.join(work, name);
const csv = (text) => text.trim().split(/\r?\n/).map((line) => line.split(','));

await fetch(ROOT, { method: 'DELETE' });
await clearAuth();
const { auth } = await connect();

// ── Setup: οργανισμός με Διαχειριστή που ΕΧΕΙ email, και δύο παλιούς χρήστες χωρίς email ──
await newOrganization('Μετάβαση', 'Διαχειριστής', { orgId: ORG, adminEmail: 'admin-mig@e2e.test', adminPassword: passwordFor('admin') });
await newOrganization('Άλλος', 'Άλλος Διαχειριστής', { orgId: OTHER_ORG, adminEmail: 'admin-other@e2e.test', adminPassword: passwordFor('other') });
// Παλιοί χρήστες. Ο Νίκος και ο Γιώργος είχαν συνδεθεί παλιά, όταν το orgId ήταν μόνο στο custom token: ο λογαριασμός Auth
// δεν έχει το orgId (ο Νίκος κανένα claim, ο Γιώργος ένα άσχετο, που πρέπει να μείνει). Η Μαρία δεν συνδέθηκε ποτέ.
const OLD = [
  { uid: 'old-nikos', label: 'Νίκος, ο Β', role: 'worker', hasAuth: true },
  { uid: 'old-maria', label: 'Μαρία', role: 'admin', hasAuth: false },
  { uid: 'old-giorgos', label: 'Γιώργος', role: 'worker', hasAuth: true, claims: { note: 'keep' } },
];
for (const [index, user] of OLD.entries()) {
  // Όπως ο παλιός κωδικός: label, role, createdAt, orgId, καθόλου email.
  await ownerPut(`${orgFs(ORG)}/accessCodes/${user.uid}`, { label: S(user.label), role: S(user.role), orgId: S(ORG), createdAt: { integerValue: String(1_700_000_000_000 + index) } });
  // Δεδομένα που πρέπει να μείνουν: τα «Συχνά» του χρήστη.
  await ownerPut(`${orgFs(ORG)}/userPrefs/${user.uid}`, { favorites: { arrayValue: { values: [S('item-1')] } } });
  if (user.hasAuth) {
    await auth.createUser({ uid: user.uid });
    if (user.claims) await auth.setCustomUserClaims(user.uid, user.claims);
  }
}
await ownerPut(`${orgFs(OTHER_ORG)}/accessCodes/old-other`, { label: S('Ξένος'), role: S('worker'), orgId: S(OTHER_ORG), createdAt: { integerValue: '1700000000005' } });
// Απόδειξη ότι ο «παλιός» λογαριασμός δεν είχε το orgId: το παλιό custom token το έδινε μόνο ως developer claim στο token.
const legacyToken = (uid) => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${part({ alg: 'none', typ: 'JWT' })}.${part({ iss: 'firebase-auth-emulator@example.com', sub: 'firebase-auth-emulator@example.com', aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat: now, exp: now + 3600, uid, claims: { orgId: ORG, label: 'Νίκος, ο Β', role: 'worker' } })}.`;
};
const oldSession = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: legacyToken('old-nikos'), returnSecureToken: true }) })).json();
check('0. Πριν τη μετάβαση: ο λογαριασμός του Νίκου δεν έχει claims, το orgId ήταν μόνο στο παλιό token', Boolean(oldSession.idToken) && decodeToken(oldSession.idToken).orgId === ORG && Object.keys((await auth.getUser('old-nikos')).customClaims ?? {}).length === 0);
const docState = async (uid) => { const d = await ownerGet(`${orgFs(ORG)}/accessCodes/${uid}`); return d ? `${d.updateTime} ${JSON.stringify(d.fields)}` : null; };
const before = { nikos: await docState('old-nikos'), maria: await docState('old-maria'), giorgos: await docState('old-giorgos') };

// ── 1. --export ──
const exported = run(['--export']);
check('1. --export: τελείωσε κανονικά και τύπωσε τον προορισμό', exported.status === 0 && exported.stdout.startsWith('Προορισμός: emulator (Firestore 127.0.0.1:8180, Auth 127.0.0.1:9199)'), exported.stderr.trim());
const rows = existsSync(file('migration-export.csv')) ? readFileSync(file('migration-export.csv'), 'utf8') : '';
const exportLines = rows.trim().split(/\r?\n/);
check('…κεφαλίδα orgId,uid,email,label,role', exportLines[0] === 'orgId,uid,email,label,role', exportLines[0]);
check('…μόνο οι χρήστες χωρίς email (όχι οι Διαχειριστές με email), από κάθε οργανισμό', exportLines.length === 5 && exportLines.some((l) => l.startsWith(`${ORG},old-giorgos,,Γιώργος,worker`)) && exportLines.some((l) => l.startsWith(`${ORG},old-nikos,,"Νίκος, ο Β",worker`)) && exportLines.some((l) => l.startsWith(`${ORG},old-maria,,Μαρία,admin`)) && exportLines.some((l) => l.startsWith(`${OTHER_ORG},old-other,,Ξένος,worker`)), exportLines.join(' | '));
check('…και δεν άλλαξε τίποτα', (await docState('old-nikos')) === before.nikos && (await docState('old-maria')) === before.maria);

// ── 2. Το CSV που συμπληρώνει ο χρήστης ──
const NIKOS_EMAIL = 'nikos-mig@e2e.test';
const MARIA_EMAIL = 'maria-mig@e2e.test';
const GIORGOS_EMAIL = 'giorgos-mig@e2e.test';
writeFileSync(file('migration.csv'), `orgId,uid,email\n${ORG},old-nikos,  ${NIKOS_EMAIL.toUpperCase()}  \n${ORG},old-maria,${MARIA_EMAIL}\n${ORG},old-giorgos,${GIORGOS_EMAIL}\n`, 'utf8');

// ── 3. --dry-run ──
const dry = run(['--dry-run']);
check('3. --dry-run: τελείωσε κανονικά και λέει ότι δεν γράφτηκε τίποτα', dry.status === 0 && dry.stdout.includes('--dry-run: δεν γράφτηκε τίποτα. 3 από 3'), (dry.stderr || dry.stdout).trim().slice(-200));
check('…περιγράφει τι θα έκανε, και ότι η Μαρία θέλει νέο λογαριασμό Auth', dry.stdout.includes('δημιουργία λογαριασμού Auth') && dry.stdout.includes('email στο έγγραφο') && dry.stdout.includes('email/όνομα στο Auth') && dry.stdout.includes('claim orgId'));
check('…δεν γράφτηκε αρχείο συνδέσμων', !existsSync(file('reset-links.csv')));
check('…ούτε έγγραφο ούτε λογαριασμός Auth άλλαξε', (await docState('old-nikos')) === before.nikos && (await docState('old-maria')) === before.maria && !(await auth.getUser('old-maria').then(() => true, () => false)) && !(await auth.getUser('old-nikos')).email);

// ── 4. Κανονική εκτέλεση ──
const real = run([]);
check('4. Εκτέλεση: τελείωσε κανονικά', real.status === 0 && real.stdout.includes('3 από 3 γραμμές εντάξει') && real.stdout.includes('λήγουν σε ~1 ώρα'), (real.stderr || real.stdout).trim().slice(-300));
const links = existsSync(file('reset-links.csv')) ? readFileSync(file('reset-links.csv'), 'utf8').trim().split(/\r?\n/) : [];
check('…reset-links.csv: κεφαλίδα και ένας σύνδεσμος ανά χρήστη', links[0] === 'orgId,uid,label,email,link' && links.length === 4 && links.slice(1).every((l) => /oobCode=/.test(l)), links.map((l) => l.slice(0, 60)).join(' | '));
const nikos = await auth.getUser('old-nikos');
const maria = await auth.getUser('old-maria');
const giorgos = await auth.getUser('old-giorgos');
check('Ίδιο uid: ο Νίκος κράτησε τον λογαριασμό του, με email (πεζά), όνομα και claim', nikos.email === NIKOS_EMAIL && nikos.displayName === 'Νίκος, ο Β' && nikos.customClaims?.orgId === ORG, JSON.stringify([nikos.email, nikos.displayName, nikos.customClaims]));
check('Το script έβαλε το orgId στον λογαριασμό και κράτησε τα άλλα claims (Γιώργος)', giorgos.customClaims?.orgId === ORG && giorgos.customClaims?.note === 'keep' && giorgos.email === GIORGOS_EMAIL, JSON.stringify(giorgos.customClaims));
check('Ίδιο uid: η Μαρία πήρε λογαριασμό με το uid του εγγράφου της και claim', maria.email === MARIA_EMAIL && maria.displayName === 'Μαρία' && maria.customClaims?.orgId === ORG);
const nikosDoc = (await ownerGet(`${orgFs(ORG)}/accessCodes/old-nikos`)).fields;
check('Το έγγραφο έχει το email, και κρατά ρόλο, όνομα, orgId και createdAt', nikosDoc.email?.stringValue === NIKOS_EMAIL && nikosDoc.role.stringValue === 'worker' && nikosDoc.label.stringValue === 'Νίκος, ο Β' && nikosDoc.orgId.stringValue === ORG && nikosDoc.createdAt.integerValue === '1700000000000');
check('Ο άλλος οργανισμός δεν άγγιξε', !(await ownerGet(`${orgFs(OTHER_ORG)}/accessCodes/old-other`)).fields.email);

// ── 5. Οι σύνδεσμοι δουλεύουν: ορισμός κωδικού και σύνδεση με το ίδιο uid ──
const oobOf = (email) => new URL(links.find((l) => l.includes(`,${email},`)).split(',').pop().replace(/^"|"$/g, '')).searchParams.get('oobCode');
const setPassword = async (email, newPassword) => (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oobCode: oobOf(email), newPassword }) })).json();
check('5. Ο σύνδεσμος του Νίκου ορίζει κωδικό', (await setPassword(NIKOS_EMAIL, 'E2e-nikos-new-pass!')).email === NIKOS_EMAIL);
check('Ο σύνδεσμος της Μαρίας ορίζει κωδικό', (await setPassword(MARIA_EMAIL, 'E2e-maria-new-pass!')).email === MARIA_EMAIL);
const nikosSession = await signInWithPassword(NIKOS_EMAIL, 'E2e-nikos-new-pass!');
const mariaSession = await signInWithPassword(MARIA_EMAIL, 'E2e-maria-new-pass!');
check('Ο Νίκος συνδέεται με email/κωδικό, με το ΙΔΙΟ uid και orgId στο token', nikosSession.localId === 'old-nikos' && decodeToken(nikosSession.idToken).orgId === ORG, nikosSession.error?.message);
check('Η σύνδεση με email δίνει orgId, από τον ίδιο τον λογαριασμό (το παλιό custom token δεν υπάρχει πια)', decodeToken(nikosSession.idToken).orgId === ORG && (await auth.getUser('old-nikos')).customClaims?.orgId === ORG);
check('Η Μαρία συνδέεται, με το ΙΔΙΟ uid και orgId στο token', mariaSession.localId === 'old-maria' && decodeToken(mariaSession.idToken).orgId === ORG, mariaSession.error?.message);
const as = (session) => ({ Authorization: `Bearer ${session.idToken}` });
check('Ο Νίκος διαβάζει τα δεδομένα του οργανισμού και τα δικά του «Συχνά» (καμία μεταφορά δεδομένων)', (await fetch(`${orgFs(ORG)}/userPrefs/old-nikos`, { headers: as(nikosSession) })).status === 200 && (await fetch(`${orgFs(ORG)}/items`, { headers: as(nikosSession) })).status === 200);
check('…ως Εργάτης: δεν διαβάζει το Ιστορικό', (await fetch(`${orgFs(ORG)}/movements`, { headers: as(nikosSession) })).status === 403);
check('Η Μαρία κράτησε τον ρόλο Διαχειριστή: διαβάζει το Ιστορικό', (await fetch(`${orgFs(ORG)}/movements`, { headers: as(mariaSession) })).status === 200);
check('…και δεν βλέπει τον άλλον οργανισμό', (await fetch(`${orgFs(OTHER_ORG)}/items`, { headers: as(mariaSession) })).status === 403);
check('Οι callables τούς αναγνωρίζουν (ρόλος από το έγγραφο)', (await call('createAccessCode', { label: 'Χ', email: 'x-mig@e2e.test', password: 'E2e-valid-pass!', role: 'worker' }, nikosSession.idToken)).error?.status === 'PERMISSION_DENIED' && (await call('createAccessCode', { label: 'Νέος', email: 'neos-mig@e2e.test', password: 'E2e-valid-pass!', role: 'worker' }, mariaSession.idToken)).result?.id !== undefined);

// ── 6. Ξανατρέξιμο: idempotent ──
const afterFirst = { nikos: await docState('old-nikos'), maria: await docState('old-maria'), giorgos: await docState('old-giorgos') };
rmSync(file('reset-links.csv'));
const again = run([]);
check('6. Ξανατρέξιμο: τελείωσε κανονικά, όλα «ήδη εντάξει»', again.status === 0 && (again.stdout.match(/ήδη εντάξει/g) ?? []).length === 3, (again.stderr || again.stdout).trim().slice(-300));
check('…τίποτα δεν ξαναγράφτηκε (ίδια ώρα αλλαγής εγγράφων)', (await docState('old-nikos')) === afterFirst.nikos && (await docState('old-maria')) === afterFirst.maria);
check('…ο κωδικός που ορίστηκε ισχύει ακόμη', Boolean((await signInWithPassword(NIKOS_EMAIL, 'E2e-nikos-new-pass!')).idToken));
check('…και βγήκαν νέοι σύνδεσμοι', existsSync(file('reset-links.csv')) && readFileSync(file('reset-links.csv'), 'utf8').trim().split(/\r?\n/).length === 4);
rmSync(file('reset-links.csv'));
const noLinks = run(['--no-links']);
check('--no-links: τελείωσε κανονικά, χωρίς αρχείο συνδέσμων, και το λέει', noLinks.status === 0 && !existsSync(file('reset-links.csv')) && noLinks.stdout.includes('Δεν βγήκαν σύνδεσμοι') && !noLinks.stdout.includes('λήγουν σε ~1 ώρα'), (noLinks.stderr || noLinks.stdout).trim().slice(-200));
check('…και τίποτα δεν ξαναγράφτηκε', (await docState('old-giorgos')) === afterFirst.giorgos);
check('--export με --no-links: Χρήση', run(['--export', '--no-links']).status === 1);
const exportAfter = run(['--export', '--out', 'after.csv']);
check('Το --export μετά τη μετάβαση δεν βρίσκει τους δύο (μένει μόνο ο «Ξένος»)', exportAfter.status === 0 && readFileSync(file('after.csv'), 'utf8').trim().split(/\r?\n/).length === 2);

// ── 7. Σφάλματα: γραμμή-γραμμή, και προβλήματα του CSV πριν γραφτεί οτιδήποτε ──
writeFileSync(file('bad.csv'), `orgId,uid,email\n${OTHER_ORG},old-other,${NIKOS_EMAIL}\n${ORG},nobody,nobody@e2e.test\n${ORG},old-maria,${MARIA_EMAIL}\n`, 'utf8');
const bad = run(['--file', 'bad.csv', '--out', 'bad-links.csv']);
check('7. Email που ανήκει σε άλλον: σφάλμα στη γραμμή, δεν αλλάζει τίποτα στον «Ξένο»', bad.status === 1 && bad.stdout.includes('✗ γραμμή 2') && bad.stdout.includes('χρησιμοποιείται ήδη') && !(await ownerGet(`${orgFs(OTHER_ORG)}/accessCodes/old-other`)).fields.email);
check('Άγνωστο uid: σφάλμα «δεν υπάρχει accessCodes», και δεν δημιουργείται λογαριασμός', bad.stdout.includes('✗ γραμμή 3') && bad.stdout.includes('δεν υπάρχει accessCodes/nobody') && !(await auth.getUser('nobody').then(() => true, () => false)));
check('Οι υπόλοιπες γραμμές συνεχίζουν (η Μαρία εντάξει) και βγαίνει σύνδεσμος μόνο γι\' αυτήν', bad.stdout.includes('✓ γραμμή 4') && readFileSync(file('bad-links.csv'), 'utf8').trim().split(/\r?\n/).length === 2);
const invalid = [
  ['Διπλό email', `orgId,uid,email\n${ORG},old-nikos,a@e2e.test\n${ORG},old-maria,A@e2e.test\n`, 'υπάρχει και στη γραμμή'],
  ['Άκυρο email', `orgId,uid,email\n${ORG},old-nikos,xyz\n`, 'άκυρο email'],
  ['Χωρίς email', `orgId,uid,email\n${ORG},old-nikos,\n`, 'λείπει το email'],
  ['Άκυρο orgId', `orgId,uid,email\na/b,old-nikos,a@e2e.test\n`, 'άκυρο orgId'],
  ['Λείπει στήλη', `orgId,uid\n${ORG},old-nikos\n`, 'κεφαλίδα'],
];
for (const [name, content, text] of invalid) {
  writeFileSync(file('invalid.csv'), content, 'utf8');
  const attempt = run(['--file', 'invalid.csv']);
  check(`${name}: το CSV απορρίπτεται ολόκληρο, χωρίς εγγραφές`, attempt.status === 1 && attempt.stderr.includes(text), attempt.stderr.trim().slice(0, 120));
}
check('Χωρίς το αρχείο: άρνηση', run(['--file', 'den-uparxei.csv']).status === 1);
check('Άγνωστο όρισμα και --export με --dry-run: Χρήση', run(['--pin']).status === 1 && run(['--export', '--dry-run']).status === 1);
const unclear = spawnSync(process.execPath, [SCRIPT, '--dry-run'], { cwd: work, env: { ...process.env, FIRESTORE_EMULATOR_HOST: '', FIREBASE_AUTH_EMULATOR_HOST: '', GCLOUD_PROJECT: '' }, encoding: 'utf8' });
check('Χωρίς emulator ή project: αρνείται (ποτέ παραγωγή από λάθος)', unclear.status === 1 && unclear.stderr.includes('Δεν είναι σαφές'), unclear.stderr.trim().slice(0, 100));

rmSync(work, { recursive: true, force: true });
await save();
process.exit(failures === 0 ? 0 : 1);
