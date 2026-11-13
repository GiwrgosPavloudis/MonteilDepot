// Καθαρισμός υπολειμμάτων της παλιάς σύνδεσης με το ίδιο το script (functions/scripts/cleanup-legacy.mjs): αρνείται ασαφή
// προορισμό, το --dry-run δεν αγγίζει τίποτα, ο πραγματικός καθαρισμός σβήνει μόνο orgCodes, loginAttempts, nameIndex και
// το πεδίο code, και το ξανατρέξιμο δεν κάνει τίποτα. Δεδομένα και χρήστες Auth μένουν ανέγγιχτα.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newOrganization } from './orgs.mjs';
import { call, passwordFor, signInWithPassword } from './helpers/auth.mjs';
import { DB, orgFs } from './paths.mjs';

const { connect } = await import('../../functions/scripts/target.mjs');

const HERE = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(path.join(HERE, '.output'), { recursive: true });
const SCRIPT = path.join(HERE, '../../functions/scripts/cleanup-legacy.mjs');
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const FIRESTORE_V1 = 'http://127.0.0.1:8180/v1';
// Το δοκιμαστικό σετ, ρητά: ποτέ το κανονικό (8080/9099) ή η παραγωγή.
const TEST_ENV = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199', GCLOUD_PROJECT: 'demo-stocktracer' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const save = () => writeFile(path.join(HERE, '.output', 'cleanup-legacy.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`); failures += 1; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

// ── Βοηθοί ──
const S = (v) => ({ stringValue: v });
const ownerPut = async (url, fields) => {
  const res = await fetch(url, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`owner ${url}: ${res.status} ${await res.text()}`);
};
const getDoc = async (url) => {
  const res = await fetch(url, { headers: OWNER });
  return res.status === 200 ? res.json() : null;
};
const listIds = async (url) => ((await (await fetch(`${url}?pageSize=300&showMissing=true`, { headers: OWNER })).json()).documents ?? []).map((d) => d.name.split('/').pop()).sort();

/** Όλα τα έγγραφα κάτω από ένα έγγραφο, σε κάθε βάθος, με την ώρα αλλαγής τους (χωρίς τα `skip`). */
const tree = async (docUrl, skip = []) => {
  const out = [];
  const ids = (await (await fetch(`${docUrl}:listCollectionIds`, { method: 'POST', headers: OWNER, body: '{}' })).json()).collectionIds ?? [];
  for (const id of ids.filter((name) => !skip.includes(name))) {
    const page = await (await fetch(`${docUrl}/${id}?pageSize=300&showMissing=true`, { headers: OWNER })).json();
    for (const doc of page.documents ?? []) {
      out.push(`${doc.name} ${doc.updateTime ?? '(κενό)'}`);
      out.push(...(await tree(`${FIRESTORE_V1}/${doc.name}`)));
    }
  }
  return out.sort();
};

const { auth } = await connect();
const authState = async () => (await auth.listUsers(1000)).users.map((u) => `${u.uid} ${u.email ?? ''} ${JSON.stringify(u.customClaims ?? {})}`).sort();

const runScript = (args, env = {}) => {
  const merged = { ...process.env, ...TEST_ENV, ...env };
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete merged[key];
  return spawnSync(process.execPath, [SCRIPT, ...args], { env: merged, encoding: 'utf8' });
};

// ── Στήσιμο: δύο οργανισμοί. Ο Α έχει υπολείμματα (σαν βάση πριν το email), ο Β είναι καθαρός ──
const PASSWORD = passwordFor('1234');
const emailOf = (orgId) => `${orgId}-admin@e2e.test`;
const makeOrg = async (orgId, name) => {
  const plan = await newOrganization(name, 'Διαχειριστής', { orgId, adminEmail: emailOf(orgId), adminPassword: PASSWORD });
  const token = (await signInWithPassword(emailOf(orgId), PASSWORD)).idToken;
  await ownerPut(`${orgFs(orgId)}/items/x`, { name: S('Χλωρίνη'), category: S('Υγρά'), unit: S('τεμ.'), status: S('none') });
  return { orgId, name, plan, token };
};
const A = await makeOrg('org-cl-a', 'Παλιός οργανισμός');
const B = await makeOrg('org-cl-b', 'Καθαρός οργανισμός');
// Χρήστης του Α χωρίς email, όπως οι παλιοί με 4ψήφιο που δεν έχουν περάσει από το migrate-emails.
await ownerPut(`${orgFs(A.orgId)}/accessCodes/old-user`, { label: S('Νίκος'), role: S('worker'), orgId: S(A.orgId) });

const attempt = { failures: { integerValue: '1' }, windowStart: { integerValue: String(Date.now()) }, lockedUntil: { integerValue: '0' } };
await ownerPut(`${DB}/orgCodes/cl-a-code`, { orgId: S(A.orgId) });
await ownerPut(`${DB}/orgCodes/cl-gone-code`, { orgId: S('org-που-σβήστηκε') });
await ownerPut(`${DB}/loginAttempts/ip_1`, attempt);
await ownerPut(`${DB}/loginAttempts/org_1`, attempt);
await ownerPut(`${DB}/organizations/${A.orgId}?updateMask.fieldPaths=code`, { code: S('cl-a-code') });
await ownerPut(`${orgFs(A.orgId)}/nameIndex/h1`, { codeId: S(A.plan.adminUid), salt: S('00'), hash: S('11') });
await ownerPut(`${orgFs(A.orgId)}/nameIndex/h2`, { codeId: S('old-user'), salt: S('00'), hash: S('22') });

const treeA0 = await tree(orgFs(A.orgId), ['nameIndex']);
const treeB0 = await tree(orgFs(B.orgId));
const authA0 = await authState();
const orgDocA0 = await getDoc(`${DB}/organizations/${A.orgId}`);
check(
  'Setup: ο Α έχει υπολείμματα (2 orgCodes, 2 loginAttempts, 2 nameIndex, code), ο Β είναι καθαρός',
  (await listIds(`${DB}/orgCodes`)).length === 2 && (await listIds(`${DB}/loginAttempts`)).length === 2 && (await listIds(`${orgFs(A.orgId)}/nameIndex`)).length === 2 &&
    orgDocA0?.fields?.code?.stringValue === 'cl-a-code' && (await listIds(`${orgFs(B.orgId)}/nameIndex`)).length === 0
);

const untouched = async (label) => {
  check(
    `…${label}: τίποτα δεν άλλαξε`,
    (await listIds(`${DB}/orgCodes`)).length === 2 && (await listIds(`${DB}/loginAttempts`)).length === 2 && (await listIds(`${orgFs(A.orgId)}/nameIndex`)).length === 2 &&
      (await getDoc(`${DB}/organizations/${A.orgId}`))?.fields?.code?.stringValue === 'cl-a-code' &&
      JSON.stringify(await tree(orgFs(A.orgId), ['nameIndex'])) === JSON.stringify(treeA0) && JSON.stringify(await authState()) === JSON.stringify(authA0)
  );
};

// ── 1. Άρνηση ──
{
  const extra = runScript(['--force']);
  check('1. Άγνωστο όρισμα: Χρήση', extra.status === 1 && extra.stderr.includes('Χρήση'), extra.stderr.trim());
  const none = runScript([], { FIRESTORE_EMULATOR_HOST: undefined, FIREBASE_AUTH_EMULATOR_HOST: undefined });
  check('Χωρίς emulators με project demo-: άρνηση (ποτέ παραγωγή)', none.status === 1 && none.stderr.includes('δοκιμαστικό'), none.stderr.trim());
  const half = runScript([], { FIREBASE_AUTH_EMULATOR_HOST: undefined });
  check('Μόνο ο emulator της Firestore: άρνηση', half.status === 1 && half.stderr.includes('και τα δύο'), half.stderr.trim());
  await untouched('μετά τις αρνήσεις');
}

// ── 2. --dry-run ──
{
  const run = runScript(['--dry-run']);
  const out = run.stdout;
  check('2. --dry-run: τελείωσε κανονικά', run.status === 0 && out.includes('--dry-run: δεν σβήστηκε τίποτα'), (run.stderr || out).trim().slice(-300));
  check('…τύπωσε πρώτα τον προορισμό', out.startsWith('Προορισμός: emulator (Firestore 127.0.0.1:8180, Auth 127.0.0.1:9199), project demo-stocktracer'));
  check('…σωστά πλήθη', out.includes('loginAttempts 2, orgCodes 2') && out.includes(`${A.orgId} «${A.name}»: nameIndex 2, πεδίο code`) && out.includes('Θα σβηστούν:             6 έγγραφα και 1 πεδία code'), out.split('\n').slice(1, 6).join(' | '));
  check('…προειδοποίηση για τον χρήστη χωρίς email, χωρίς να τον σβήσει', out.includes('ΠΡΟΣΟΧΗ: 1 χρήστες δεν έχουν email') && out.includes(`«Νίκος» (${A.orgId})`));
  await untouched('μετά το --dry-run');
}

// ── 3. Πραγματικός καθαρισμός ──
{
  const run = runScript([]);
  check('3. Καθαρισμός: τελείωσε κανονικά', run.status === 0 && run.stdout.includes('Καθαρίστηκε: 6 έγγραφα και 1 πεδία code'), (run.stderr || run.stdout).trim().slice(-300));
  check('…κανένα orgCodes και κανένα loginAttempts', (await listIds(`${DB}/orgCodes`)).length === 0 && (await listIds(`${DB}/loginAttempts`)).length === 0);
  check('…κανένα nameIndex σε κανέναν οργανισμό', (await listIds(`${orgFs(A.orgId)}/nameIndex`)).length === 0 && (await listIds(`${orgFs(B.orgId)}/nameIndex`)).length === 0);
  const orgDoc = await getDoc(`${DB}/organizations/${A.orgId}`);
  check('…το πεδίο code έφυγε, τα άλλα του οργανισμού έμειναν', orgDoc && orgDoc.fields.code === undefined && orgDoc.fields.name?.stringValue === A.name && orgDoc.fields.active?.booleanValue === true, JSON.stringify(orgDoc?.fields));
  check('…τα δεδομένα και οι χρήστες των οργανισμών ίδια (είδη, accessCodes)', JSON.stringify(await tree(orgFs(A.orgId))) === JSON.stringify(treeA0) && JSON.stringify(await tree(orgFs(B.orgId))) === JSON.stringify(treeB0));
  check('…οι χρήστες Auth ίδιοι', JSON.stringify(await authState()) === JSON.stringify(authA0));
  const read = await fetch(`${orgFs(A.orgId)}/items/x`, { headers: { Authorization: `Bearer ${A.token}` } });
  check('…ο Διαχειριστής του Α εξακολουθεί να διαβάζει τα δεδομένα του', read.status === 200, String(read.status));
  const created = await call('createAccessCode', { label: 'Μαρία', email: 'maria-cl@e2e.test', password: PASSWORD, role: 'worker' }, A.token);
  check('…και οι callables δουλεύουν (δημιουργία χρήστη)', !created.error && Boolean(created.result?.id), JSON.stringify(created.error ?? '').slice(0, 120));
}

// ── 4. Ξανά: τίποτα να καθαριστεί ──
{
  const before = await tree(orgFs(A.orgId));
  const run = runScript([]);
  check('4. Ξανατρέξιμο: «Δεν υπάρχει τίποτα για καθαρισμό»', run.status === 0 && run.stdout.includes('Δεν υπάρχει τίποτα για καθαρισμό'), (run.stderr || run.stdout).trim().slice(-200));
  check('…χωρίς καμία αλλαγή', JSON.stringify(await tree(orgFs(A.orgId))) === JSON.stringify(before));
  const dry = runScript(['--dry-run']);
  check('…και το --dry-run το ίδιο', dry.status === 0 && dry.stdout.includes('Δεν υπάρχει τίποτα για καθαρισμό'));
}

await save();
process.exit(failures === 0 ? 0 : 1);
