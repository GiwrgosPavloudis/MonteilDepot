// Τοπική εκκίνηση με ένα πάτημα (το καλεί το «Εκκίνηση Monteil Depot.cmd»):
// Firebase emulators + εφαρμογή (vite --mode emulator) και άνοιγμα του browser.
// Τα δεδομένα των emulators κρατιούνται εκτός έργου, στο %LOCALAPPDATA%\StockTracer (export κάθε
// 2 λεπτά και όταν σταματήσει με Ctrl+C, import στην επόμενη εκκίνηση) — μέσα στο OneDrive ο
// συγχρονισμός κλειδώνει τα αρχεία και το export αποτυγχάνει (EPERM). Εκεί και τα logs.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL_DIR = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'StockTracer');
const DATA_DIR = path.join(LOCAL_DIR, 'emulator-data');
const LOG_DIR = path.join(LOCAL_DIR, 'logs');
const APP_URL = 'http://localhost:5173';
const PROJECT = 'demo-stocktracer';
// Firestore, Auth, Functions, Storage (firebase.json) και η εφαρμογή.
const EMULATOR_PORTS = [8080, 9099, 5001, 9190];
const APP_PORT = 5173;

const say = (text) => console.log(`  ${text}`);
const fail = (text) => {
  console.log(`\n  ✗ ${text}\n`);
  process.exit(1);
};

const has = (command) => spawnSync(command, { shell: true, stdio: 'ignore' }).status === 0;

const canConnect = (port, host) =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host });
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

// Η Vite ακούει στο «localhost», που στα Windows είναι συχνά μόνο IPv6 (::1).
const isPortOpen = async (port) => (await canConnect(port, '127.0.0.1')) || canConnect(port, '::1');

// Με shell: true το child.kill() κλείνει μόνο το cmd — εδώ κλείνει και ό,τι ξεκίνησε.
const killTree = (child) => {
  if (child && child.exitCode === null) spawnSync(`taskkill /pid ${child.pid} /T /F`, { shell: true, stdio: 'ignore' });
};

const waitForPorts = async (ports, timeoutMs, child) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) return false;
    const open = await Promise.all(ports.map(isPortOpen));
    if (open.every(Boolean)) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
};

const openBrowser = () => spawn('cmd', ['/c', 'start', '""', APP_URL], { stdio: 'ignore', detached: true }).unref();

const tail = (file, lines = 15) => {
  try {
    return readFileSync(file, 'utf8').trim().split('\n').slice(-lines).join('\n');
  } catch {
    return '';
  }
};

const run = (name, command, logFile, cwd = ROOT) => {
  const log = createWriteStream(logFile);
  const child = spawn(command, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.on('exit', (code) => {
    if (!stopping) say(`${name} σταμάτησε (κωδικός ${code}). Δείτε: ${logFile}`);
  });
  return child;
};

console.log('\n  Monteil Depot — τοπική εκκίνηση\n');

// 1. Ήδη ανοιχτό; Τότε μόνο ο browser.
if (await isPortOpen(APP_PORT) && (await Promise.all(EMULATOR_PORTS.map(isPortOpen))).every(Boolean)) {
  say('Τρέχει ήδη — ανοίγει ο browser.');
  openBrowser();
  process.exit(0);
}
const busy = [];
for (const port of [...EMULATOR_PORTS, APP_PORT]) if (await isPortOpen(port)) busy.push(port);
if (busy.length) fail(`Οι θύρες ${busy.join(', ')} χρησιμοποιούνται ήδη. Κλείστε το άλλο παράθυρο και ξαναδοκιμάστε.`);

// 2. Προαπαιτούμενα.
if (!has('java -version')) fail('Δεν βρέθηκε Java (χρειάζεται για τους emulators). Εγκαταστήστε Java 21 και ξαναδοκιμάστε.');
if (!has('firebase --version')) fail('Δεν βρέθηκε το Firebase CLI. Τρέξτε μία φορά: npm install -g firebase-tools');
for (const dir of [ROOT, path.join(ROOT, 'functions')]) {
  if (!existsSync(path.join(dir, 'node_modules'))) {
    say(`Πρώτη φορά: εγκατάσταση πακέτων (${path.relative(ROOT, dir) || 'εφαρμογή'})…`);
    if (spawnSync('npm install', { cwd: dir, shell: true, stdio: 'inherit' }).status !== 0) fail('Η εγκατάσταση πακέτων απέτυχε.');
  }
}
mkdirSync(LOG_DIR, { recursive: true });

// 3. Cloud Functions build (ο emulator τρέχει το functions/lib).
say('Προετοιμασία server (Cloud Functions)…');
const build = spawnSync('npm run build --prefix functions', { cwd: ROOT, shell: true, encoding: 'utf8' });
if (build.status !== 0) fail(`Το build των functions απέτυχε:\n${build.stdout}${build.stderr}`);

// 4. Emulators — με τα δεδομένα της προηγούμενης φοράς, αν υπάρχουν.
let stopping = false;
const hasData = existsSync(path.join(DATA_DIR, 'firebase-export-metadata.json'));
const importArg = hasData ? ` --import "${DATA_DIR}"` : '';
say(hasData ? 'Εκκίνηση server με τα αποθηκευμένα δεδομένα…' : 'Εκκίνηση server (πρώτη φορά — άδεια αποθήκη)…');
// Φάκελος εργασίας εκτός OneDrive: εκεί φτιάχνει ο emulator τον προσωρινό φάκελο κάθε export.
const emulators = run(
  'Ο server',
  `firebase emulators:start --config "${path.join(ROOT, 'firebase.json')}" --project ${PROJECT}${importArg} --export-on-exit "${DATA_DIR}"`,
  path.join(LOG_DIR, 'emulators.log'),
  LOCAL_DIR
);
// Οι θύρες ανοίγουν πριν φορτώσουν οι functions — έτοιμο μόνο με το «All emulators ready».
const emulatorsReady = async (timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && emulators.exitCode === null) {
    if (/All emulators ready/.test(tail(path.join(LOG_DIR, 'emulators.log'), 400))) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
};
if (!(await waitForPorts(EMULATOR_PORTS, 120_000, emulators)) || !(await emulatorsReady(120_000))) {
  killTree(emulators);
  fail(`Ο server δεν ξεκίνησε. Τελευταίες γραμμές του log:\n\n${tail(path.join(LOG_DIR, 'emulators.log'))}`);
}

// 5. Εφαρμογή.
say('Εκκίνηση εφαρμογής…');
const app = run('Η εφαρμογή', `npx vite --mode emulator --port ${APP_PORT} --strictPort`, path.join(LOG_DIR, 'app.log'));
if (!(await waitForPorts([APP_PORT], 60_000, app))) {
  stopping = true;
  killTree(app);
  killTree(emulators);
  fail(`Η εφαρμογή δεν ξεκίνησε. Τελευταίες γραμμές του log:\n\n${tail(path.join(LOG_DIR, 'app.log'))}`);
}

openBrowser();
console.log(`
  ✓ Τρέχει: ${APP_URL}
    Πίνακας emulators (δεδομένα, χρήστες): http://localhost:4000

  Αφήστε αυτό το παράθυρο ανοιχτό όσο δουλεύετε.
  Τα δεδομένα αποθηκεύονται αυτόματα κάθε 2 λεπτά και όταν σταματήσει με Ctrl+C.
`);

// Αυτόματη αποθήκευση: αν το παράθυρο κλείσει με το Χ, το export-on-exit δεν προλαβαίνει.
// Γράφεται σε προσωρινό φάκελο και μετά αντικαθιστά τον κανονικό, ώστε ένα export που
// διακόπηκε στη μέση να μη χαλάσει τα δεδομένα της επόμενης εκκίνησης.
const AUTOSAVE_MS = Number(process.env.STOCKTRACER_AUTOSAVE_MS) || 2 * 60_000;
const TMP_DIR = `${DATA_DIR}.tmp`;
let saving = false;
const autosave = () => {
  if (saving || stopping) return;
  saving = true;
  const child = spawn(`firebase emulators:export "${TMP_DIR}" --config "${path.join(ROOT, 'firebase.json')}" --project ${PROJECT} --force`, {
    cwd: LOCAL_DIR,
    shell: true,
    stdio: 'ignore',
  });
  child.on('exit', (code) => {
    saving = false;
    if (code !== 0 || stopping || !existsSync(path.join(TMP_DIR, 'firebase-export-metadata.json'))) return;
    try {
      rmSync(DATA_DIR, { recursive: true, force: true });
      renameSync(TMP_DIR, DATA_DIR);
    } catch {
      // π.χ. ο φάκελος είναι ανοιχτός στον Explorer — ξαναδοκιμάζει στον επόμενο κύκλο
    }
  });
};
setInterval(autosave, AUTOSAVE_MS).unref();

// 6. Ctrl+C: το Windows το στέλνει και στους emulators, που κάνουν export πριν κλείσουν.
//    Εδώ απλώς περιμένουμε να τελειώσουν.
process.on('SIGINT', () => {
  if (stopping) return;
  stopping = true;
  console.log('\n  Αποθήκευση δεδομένων και τερματισμός…');
  const done = () => {
    if (emulators.exitCode !== null && app.exitCode !== null) {
      console.log('  ✓ Σταμάτησε. Τα δεδομένα αποθηκεύτηκαν.\n');
      process.exit(0);
    }
  };
  emulators.on('exit', done);
  app.on('exit', done);
  done();
  // Δίχτυ ασφαλείας: αν κάτι κολλήσει, κλείνουμε μετά από 60".
  setTimeout(() => process.exit(0), 60_000).unref();
});
