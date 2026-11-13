// Μετάβαση παλιών χρηστών (χωρίς email) στη σύνδεση με email + κωδικό. ΙΔΙΟ uid: ο χρήστης κρατά όλα του τα δεδομένα
// (κινήσεις, εργασίες, «Συχνά», ρυθμίσεις). Για κάθε γραμμή του CSV: ελέγχει ότι υπάρχει accessCodes/{uid} στον οργανισμό,
// βάζει το email στον λογαριασμό Auth (και displayName = όνομα), στο έγγραφο, και βγάζει σύνδεσμο ορισμού κωδικού.
//
//   1. --export:   γράφει τους χρήστες χωρίς email: orgId,uid,email,label,role (η στήλη email κενή, για να τη συμπληρώσετε·
//                  το label και το role είναι για να ξέρετε ποιος είναι ποιος, δεν διαβάζονται στη μετάβαση).
//   2. Συμπληρώστε τα email και αποθηκεύστε ως migration.csv (μόνο οι στήλες orgId,uid,email μετρούν).
//   3. --dry-run:  τυπώνει τι θα γινόταν, χωρίς να γράψει τίποτα ούτε να βγάλει συνδέσμους.
//   4. (χωρίς σημαία): εκτελεί και γράφει τους συνδέσμους στο reset-links.csv (orgId,uid,label,email,link). Οι σύνδεσμοι
//                  λήγουν σε ~1 ώρα: μοιράστε τους αμέσως. Με --no-links δεν βγαίνουν σύνδεσμοι (π.χ. αν οι χρήστες θα
//                  ζητήσουν μόνοι τους «Ξέχασα τον κωδικό μου», ή για να τους βγάλετε αργότερα με νέο τρέξιμο).
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//               npm run migrate-emails --prefix functions -- --export [--out migration-export.csv]
//               npm run migrate-emails --prefix functions -- [--file migration.csv] [--out reset-links.csv] [--no-links] [--dry-run]
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> (ίδιες εντολές)
//
// Idempotent: ξανατρέξιμο με το ίδιο CSV δεν αλλάζει τίποτα που έγινε ήδη (ίδιο email σε Auth και έγγραφο → «ήδη εντάξει»)
// και βγάζει νέο σύνδεσμο. Λογαριασμός Auth που δεν υπήρχε (ο χρήστης δεν είχε συνδεθεί ποτέ) δημιουργείται με το ίδιο uid
// και το claim { orgId }.
//
// Claim orgId: η παλιά σύνδεση (loginWithCode, πια αφαιρεμένη) έβαζε το orgId στον λογαριασμό (setCustomUserClaims, στο ensureOrgClaim) μόνο από το
// βήμα των οργανισμών και μετά, και αλλιώς μόνο ως developer claim μέσα στο custom token. Η σύνδεση με email δεν έχει custom
// token, άρα το orgId πρέπει να είναι στον ΙΔΙΟ τον λογαριασμό: αν λείπει ή διαφέρει, το script το γράφει, κρατώντας τα άλλα claims. Οι σύνδεσμοι είναι μυστικά: το reset-links.csv δεν μπαίνει στο git (.gitignore).
import './require-node.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { connect, listOrgIds, resolveTarget } from './target.mjs';

const { orgCollectionPath, orgDocPath } = await import('../src/paths.ts');
const { isValidOrgId, normalizeEmail } = await import('../src/org-logic.ts');
// Ίδιο με το parseRole του shared.ts (κενός/άγνωστος ρόλος = Εργάτης).
const parseRole = (value) => (value === 'admin' ? 'admin' : 'worker');

const USAGE =
  'Χρήση: migrate-emails.mjs --export [--out <αρχείο>]\n       migrate-emails.mjs [--file migration.csv] [--out reset-links.csv] [--no-links] [--dry-run]';

// ── Ορίσματα ──
const args = process.argv.slice(2);
const options = { '--file': undefined, '--out': undefined };
let dryRun = false;
let exporting = false;
let noLinks = false;
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--dry-run') dryRun = true;
  else if (arg === '--export') exporting = true;
  else if (arg === '--no-links') noLinks = true;
  else if (arg in options && options[arg] === undefined && args[i + 1] !== undefined) options[arg] = args[(i += 1)];
  else {
    console.error(USAGE);
    process.exit(1);
  }
}
if (exporting && (dryRun || noLinks || options['--file'])) {
  console.error(USAGE);
  process.exit(1);
}

// ── CSV ──
const csvField = (value) => (/[",\r\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value));
const csvLine = (values) => values.map(csvField).join(',');

/** Απλός parser CSV με εισαγωγικά (RFC 4180, χωρίς εξαρτήσεις). Αγνοεί το BOM και τις κενές γραμμές. */
const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const input = text.replace(/^﻿/, '');
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
};

// ── Προορισμός ──
let target;
try {
  target = resolveTarget();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
console.log(`Προορισμός: ${target.description}`);
const { db, auth } = await connect(target);

// ── --export ──
if (exporting) {
  const out = options['--out'] ?? 'migration-export.csv';
  const lines = [csvLine(['orgId', 'uid', 'email', 'label', 'role'])];
  for (const orgId of await listOrgIds(db)) {
    const snap = await db.collection(orgCollectionPath(orgId, 'accessCodes')).get();
    const missing = snap.docs.filter((doc) => !String(doc.get('email') ?? '').trim()).sort((a, b) => Number(a.get('createdAt') ?? 0) - Number(b.get('createdAt') ?? 0));
    for (const doc of missing) lines.push(csvLine([orgId, doc.id, '', String(doc.get('label') ?? ''), parseRole(doc.get('role'))]));
  }
  writeFileSync(out, `${lines.join('\n')}\n`, 'utf8');
  console.log(`\nΧρήστες χωρίς email: ${lines.length - 1}. Γράφτηκαν στο ${out}.`);
  console.log('Συμπληρώστε τη στήλη email και αποθηκεύστε ως migration.csv.');
  process.exit(0);
}

// ── Ανάγνωση και έλεγχος του CSV ──
const file = options['--file'] ?? 'migration.csv';
if (!existsSync(file)) {
  console.error(`Δεν βρέθηκε το ${file}. Φτιάξτε το με --export και συμπληρώστε τα email.`);
  process.exit(1);
}
const [header, ...body] = parseCsv(readFileSync(file, 'utf8'));
const columns = Object.fromEntries((header ?? []).map((name, index) => [name.trim().toLowerCase(), index]));
if (!('orgid' in columns) || !('uid' in columns) || !('email' in columns)) {
  console.error('Το CSV θέλει κεφαλίδα με τις στήλες orgId,uid,email.');
  process.exit(1);
}

const problems = [];
const rows = [];
const seenUids = new Set();
const seenEmails = new Map();
body.forEach((cells, index) => {
  const line = index + 2;
  const orgId = (cells[columns.orgid] ?? '').trim();
  const uid = (cells[columns.uid] ?? '').trim();
  const rawEmail = (cells[columns.email] ?? '').trim();
  if (!orgId && !uid && !rawEmail) return;
  if (!isValidOrgId(orgId)) return problems.push(`γραμμή ${line}: άκυρο orgId «${orgId}»`);
  if (!uid || uid.includes('/')) return problems.push(`γραμμή ${line}: άκυρο uid «${uid}»`);
  const email = normalizeEmail(rawEmail);
  if (!email) return problems.push(`γραμμή ${line}: ${rawEmail ? `άκυρο email «${rawEmail}»` : 'λείπει το email'}`);
  if (seenUids.has(`${orgId}/${uid}`)) return problems.push(`γραμμή ${line}: ο ${uid} υπάρχει ήδη στο CSV`);
  if (seenEmails.has(email)) return problems.push(`γραμμή ${line}: το email ${email} υπάρχει και στη γραμμή ${seenEmails.get(email)}`);
  seenUids.add(`${orgId}/${uid}`);
  seenEmails.set(email, line);
  rows.push({ line, orgId, uid, email });
});
if (problems.length > 0) {
  console.error(`Το CSV έχει προβλήματα, δεν έγινε τίποτα:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
if (rows.length === 0) {
  console.error('Το CSV δεν έχει γραμμές χρηστών.');
  process.exit(1);
}

// ── Μετάβαση ──
const authCode = (err) => err?.code ?? err?.errorInfo?.code ?? '';
const results = [];
const links = [];
for (const { line, orgId, uid, email } of rows) {
  const where = `γραμμή ${line} (${orgId}/${uid}, ${email})`;
  try {
    const ref = db.doc(orgDocPath(orgId, 'accessCodes', uid));
    const snap = await ref.get();
    if (!snap.exists) throw new Error(`δεν υπάρχει accessCodes/${uid} στον οργανισμό ${orgId}`);
    if (snap.get('orgId') !== orgId) throw new Error('το έγγραφο ανήκει σε άλλον οργανισμό');
    const label = String(snap.get('label') ?? '').trim() || email;

    const user = await auth.getUser(uid).catch((err) => {
      if (authCode(err) === 'auth/user-not-found') return null;
      throw err;
    });
    const steps = [];
    if (!user) steps.push('δημιουργία λογαριασμού Auth (δεν είχε συνδεθεί ποτέ)');
    else if (user.email !== email || user.displayName !== label) steps.push('email/όνομα στο Auth');
    if (user && user.customClaims?.orgId !== orgId) steps.push('claim orgId');
    if (snap.get('email') !== email) steps.push('email στο έγγραφο');

    if (dryRun) {
      results.push({ where, ok: true, text: steps.length ? steps.join(', ') : 'ήδη εντάξει' });
      continue;
    }

    if (!user) {
      await auth.createUser({ uid, email, displayName: label });
      await auth.setCustomUserClaims(uid, { orgId });
    } else {
      if (user.email !== email || user.displayName !== label) await auth.updateUser(uid, { email, displayName: label });
      if (user.customClaims?.orgId !== orgId) await auth.setCustomUserClaims(uid, { ...user.customClaims, orgId });
    }
    if (snap.get('email') !== email) await ref.update({ email });
    if (!noLinks) links.push({ orgId, uid, label, email, link: await auth.generatePasswordResetLink(email) });
    results.push({ where, ok: true, text: steps.length ? steps.join(', ') : `ήδη εντάξει${noLinks ? '' : ' (νέος σύνδεσμος)'}` });
  } catch (err) {
    const text = authCode(err) === 'auth/email-already-exists' ? 'το email χρησιμοποιείται ήδη από άλλον λογαριασμό' : String(err?.message ?? err);
    results.push({ where, ok: false, text });
  }
}

for (const result of results) console.log(`${result.ok ? '✓' : '✗'} ${result.where}: ${result.text}`);
const failed = results.filter((result) => !result.ok).length;

if (dryRun) {
  console.log(`\n--dry-run: δεν γράφτηκε τίποτα. ${results.length - failed} από ${results.length} γραμμές θα περνούσαν.`);
  process.exit(failed === 0 ? 0 : 1);
}

if (links.length > 0) {
  const out = options['--out'] ?? 'reset-links.csv';
  writeFileSync(out, `${[csvLine(['orgId', 'uid', 'label', 'email', 'link']), ...links.map((row) => csvLine([row.orgId, row.uid, row.label, row.email, row.link]))].join('\n')}\n`, 'utf8');
  console.log(`\nΣύνδεσμοι ορισμού κωδικού: ${links.length}, στο ${out}. Είναι μυστικά· δώστε τον καθένα μόνο στον χρήστη του.`);
  console.log('ΠΡΟΣΟΧΗ: οι σύνδεσμοι λήγουν σε ~1 ώρα από τώρα. Αν λήξουν, ξανατρέξτε το script (βγάζει νέους).');
} else if (noLinks) {
  console.log('\nΔεν βγήκαν σύνδεσμοι (--no-links). Οι χρήστες ορίζουν κωδικό από το «Ξέχασα τον κωδικό μου», ή ξανατρέξτε χωρίς --no-links.');
}
console.log(`${results.length - failed} από ${results.length} γραμμές εντάξει${failed ? `, ${failed} με σφάλμα` : ''}.`);
process.exit(failed === 0 ? 0 : 1);
