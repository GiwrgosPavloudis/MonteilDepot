// App Check στις callables: με APP_CHECK_ENFORCE=true μια κλήση χωρίς token απορρίπτεται, με token περνά·
// με APP_CHECK_ENFORCE=false περνά και γράφει τη γραμμή «appcheck» στο log.
//
// Δικό του μικρό σετ emulators (ΜΟΝΟ Functions, θύρα 5301, `firebase.appcheck.json`), γιατί το enforcement είναι σταθερό ανά
// εκκίνηση και το κοινό σετ τρέχει με αυτό κλειστό. Δεν αγγίζει Firestore/Auth: η κλήση που δοκιμάζεται (`requestPasswordReset`
// με άκυρο email) απορρίπτεται από τον έλεγχο εισόδου πριν από οποιαδήποτε βάση.
//
// ΠΕΡΙΟΡΙΣΜΟΣ EMULATOR: ο emulator δεν έχει App Check backend, άρα δεν μπορεί να επαληθεύσει υπογραφή token. Τρέχει με
// FIREBASE_DEBUG_MODE + skipTokenVerification (λειτουργία δοκιμών του SDK, ποτέ στην παραγωγή): το SDK αποκωδικοποιεί το token
// χωρίς να ελέγξει την υπογραφή (άρα ούτε «άκυρο token» δοκιμάζεται εδώ: ένα ασυνάρτητο token δεν ρίχνει σφάλμα σε αυτή τη λειτουργία). Αυτό δοκιμάζει ότι το enforcement είναι ενεργό και ότι η συνδεσμολογία (`onAppCheckedCall`)
// φτάνει στον χειριστή· την πραγματική επαλήθευση υπογραφής την κάνει η Google στην παραγωγή.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '.output');
mkdirSync(OUT, { recursive: true });
const REPO = path.join(HERE, '..', '..');
const CONFIG = path.join(REPO, 'firebase.appcheck.json');
const FN = 'http://127.0.0.1:5301/demo-stocktracer/europe-west1';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const save = () => writeFile(path.join(OUT, 'app-check.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
// Ανυπόγραφο token με τη μορφή του App Check (μόνο το payload διαβάζεται στη λειτουργία δοκιμών).
const FAKE_TOKEN = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ app_id: '1:000000000000:web:e2e', sub: '1:000000000000:web:e2e', aud: ['projects/demo-stocktracer'], iss: 'https://firebaseappcheck.googleapis.com/000000000000', exp: 4102444800, iat: 1 })}.`;

const call = async (name, data, appCheckToken) =>
  (
    await fetch(`${FN}/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(appCheckToken ? { 'X-Firebase-AppCheck': appCheckToken } : {}) },
      body: JSON.stringify({ data }),
      signal: AbortSignal.timeout(20_000),
    })
  ).json();

// Το functions/.env (τοπικό, gitignored — π.χ. για deploy) ΥΠΕΡΙΣΧΥΕΙ της μεταβλητής περιβάλλοντος στον emulator, άρα το
// `APP_CHECK_ENFORCE` του σεναρίου αγνοούνταν. Το `.env.<project>` υπερισχύει του `.env` (μόνο το `.env.local` είναι πάνω από αυτό·
// δεν ορίζει την τιμή), γι' αυτό γράφουμε εκεί την τιμή της δοκιμής και το σβήνουμε στο τέλος.
const PROJECT_ENV = path.join(REPO, 'functions', '.env.demo-stocktracer');

const startEmulator = async (enforce) => {
  if (existsSync(PROJECT_ENV)) throw new Error(`Υπάρχει ήδη το ${PROJECT_ENV}· σβήστε το πριν τρέξετε το σενάριο.`);
  writeFileSync(PROJECT_ENV, `APP_CHECK_ENFORCE=${enforce ? 'true' : 'false'}
`);
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'stocktracer-appcheck-'));
  let log = '';
  const child = spawn('firebase', ['emulators:start', '--only', 'functions', '--config', CONFIG, '--project', 'demo-stocktracer'], {
    cwd,
    shell: true,
    env: {
      ...process.env,
      APP_CHECK_ENFORCE: enforce ? 'true' : 'false',
      FIREBASE_DEBUG_MODE: 'true',
      FIREBASE_DEBUG_FEATURES: JSON.stringify({ skipTokenVerification: true }),
    },
  });
  child.stdout.on('data', (chunk) => (log += chunk));
  child.stderr.on('data', (chunk) => (log += chunk));
  const stop = () => {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    rmSync(PROJECT_ENV, { force: true });
  };
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      const body = await call('requestPasswordReset', { email: 'x' });
      if (body.error || body.result) break;
    } catch {
      // ακόμη δεν ακούει
    }
    if (Date.now() > deadline) {
      stop();
      throw new Error(`Ο emulator των functions δεν ετοιμάστηκε σε 120": ${log.slice(-400)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return { stop, log: () => log };
};

try {
  // ── enforce = true ──
  const on = await startEmulator(true);
  try {
    const noToken = await call('requestPasswordReset', { email: 'x' });
    check('enforce: χωρίς token απορρίπτεται', noToken.error?.status === 'UNAUTHENTICATED', JSON.stringify(noToken).slice(0, 160));
    const withToken = await call('requestPasswordReset', { email: 'x' }, FAKE_TOKEN);
    check('enforce: με token περνά τον έλεγχο App Check (φτάνει στον χειριστή: invalid-argument για το άκυρο email)', withToken.error?.status === 'INVALID_ARGUMENT', JSON.stringify(withToken).slice(0, 160));
    const signupNoToken = await call('requestSignup', {});
    check('enforce: και η requestSignup χωρίς token απορρίπτεται', signupNoToken.error?.status === 'UNAUTHENTICATED', JSON.stringify(signupNoToken).slice(0, 160));
    const adminNoToken = await call('createAccessCode', {});
    check('enforce: και οι callables Διαχειριστή απορρίπτονται χωρίς token (πριν τον έλεγχο σύνδεσης)', adminNoToken.error?.status === 'UNAUTHENTICATED', JSON.stringify(adminNoToken).slice(0, 160));
    const e2eOnly = await call('e2eRunDailySummaries', { now: 'x' });
    check('enforce: οι e2e-only callables μένουν όπως είναι (χωρίς enforcement)', e2eOnly.error?.status === 'INVALID_ARGUMENT', JSON.stringify(e2eOnly).slice(0, 160));
  } finally {
    on.stop();
  }

  // ── enforce = false (η προεπιλογή) ──
  const off = await startEmulator(false);
  try {
    // Κάθε κλήση → ακριβώς μία νέα γραμμή «appcheck». Μετράμε τις γραμμές πριν και μετά και ελέγχουμε ΜΟΝΟ τη νέα
    // (το probe ετοιμότητας του startEmulator έχει ήδη γράψει δική του γραμμή, άρα δεν ψάχνουμε «κάποια» γραμμή).
    const appcheckLines = () => off.log().split('\n').filter((line) => line.includes('"message":"appcheck"'));
    const callAndLine = async (token) => {
      const before = appcheckLines().length;
      const body = await call('requestPasswordReset', { email: 'x' }, token);
      const deadline = Date.now() + 10_000;
      while (appcheckLines().length <= before && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
      await new Promise((resolve) => setTimeout(resolve, 300));
      const fresh = appcheckLines().slice(before);
      return { body, fresh, line: fresh.length === 1 ? fresh[0].trim().slice(0, 200) : '' };
    };
    const noToken = await callAndLine(undefined);
    check('χωρίς enforce: κλήση χωρίς token περνά', noToken.body.error?.status === 'INVALID_ARGUMENT', JSON.stringify(noToken.body).slice(0, 160));
    const withToken = await callAndLine(FAKE_TOKEN);
    check('χωρίς enforce: γράφεται ακριβώς μία γραμμή «appcheck» ανά αίτημα', noToken.fresh.length === 1 && withToken.fresh.length === 1, `${noToken.fresh.length} + ${withToken.fresh.length}`);
    check('Η γραμμή δείχνει valid=false για κλήση χωρίς token', noToken.line.includes('"valid":false') && !noToken.line.includes('"valid":true'), noToken.line);
    check('Η γραμμή δείχνει valid=true για κλήση με token', withToken.line.includes('"valid":true') && !withToken.line.includes('"valid":false'), withToken.line);
    check('Η γραμμή δεν περιέχει δεδομένα του αιτήματος', ![...noToken.fresh, ...withToken.fresh].some((line) => line.includes('"x"') || line.includes('email')));
  } finally {
    off.stop();
  }
} catch (error) {
  failures += 1;
  results.push(`✗ ΔΙΑΚΟΠΗ: ${String(error?.stack || error).split('\n').slice(0, 4).join(' ')}`);
}
await save();
process.exit(failures === 0 ? 0 : 1);
