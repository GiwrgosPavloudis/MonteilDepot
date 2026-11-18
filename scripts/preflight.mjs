// Έλεγχος πριν το deploy, ΜΟΝΟ για ανάγνωση: δεν γράφει στο έργο, στη Firebase ή αλλού (μόνο σε προσωρινό φάκελο
// του συστήματος, που σβήνεται στο τέλος). Τυπώνει τι πέρασε και τι όχι, χωρίς τιμές κλειδιών.
//
//   npm run build && npm run build --prefix functions && npm run preflight
//
// Βήματα και σειρά του deploy: docs/DEPLOY_CHECKLIST.md.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const EXPECTED_PROJECT = 'monteil-depot';

export const REQUIRED_ENV = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_VAPID_KEY',
  'VITE_RECAPTCHA_SITE_KEY',
];

/** Στο build του client δεν πρέπει να υπάρχει τίποτα από τους emulators. */
export const EMULATOR_MARKERS = ['127.0.0.1', 'demo-stocktracer', 'demo-api-key'];

const pass = (label) => ({ ok: true, label });
const fail = (label, hint = '') => ({ ok: false, label: hint ? `${label} — ${hint}` : label });

/** Τιμή που έμεινε από το .env.example ή τους emulators. */
export const isPlaceholder = (value) =>
  /\.\.\.|your-|YOUR_|^demo|123456789012|000000000000|:web:demo$/.test(value) || value.trim() === '';

/**
 * Οι μεταβλητές που θα δει το build παραγωγής (`loadEnv` της Vite: τα .env* και τα VITE_* του shell). Δεν
 * επιστρέφει ποτέ τιμές στα μηνύματα· μόνο το project id, που συγκρίνεται με γνωστή σταθερά.
 */
export const checkEnv = (env, { hasEnvFile, expected = EXPECTED_PROJECT }) => {
  const results = [hasEnvFile ? pass('Υπάρχει .env') : fail('Δεν υπάρχει .env', 'φτιάξ’ το από το .env.example')];
  for (const key of REQUIRED_ENV) {
    const value = env[key] ?? '';
    if (!value) results.push(fail(`${key} λείπει ή είναι κενό`));
    else if (isPlaceholder(value)) results.push(fail(`${key} έχει τιμή του προτύπου ή των emulators`));
    else results.push(pass(`${key} ορίστηκε`));
  }
  const project = env.VITE_FIREBASE_PROJECT_ID ?? '';
  results.push(
    project === expected
      ? pass(`VITE_FIREBASE_PROJECT_ID = ${expected}`)
      : fail(`VITE_FIREBASE_PROJECT_ID δεν είναι ${expected}`)
  );
  results.push(
    env.VITE_FIREBASE_AUTH_DOMAIN === `${expected}.firebaseapp.com`
      ? pass('VITE_FIREBASE_AUTH_DOMAIN του ίδιου project')
      : fail(`VITE_FIREBASE_AUTH_DOMAIN δεν είναι ${expected}.firebaseapp.com`)
  );
  results.push(
    [`${expected}.firebasestorage.app`, `${expected}.appspot.com`].includes(env.VITE_FIREBASE_STORAGE_BUCKET ?? '')
      ? pass('VITE_FIREBASE_STORAGE_BUCKET του ίδιου project')
      : fail(`VITE_FIREBASE_STORAGE_BUCKET δεν είναι κάδος του ${expected}`)
  );
  const emulatorKeys = Object.keys(env).filter((key) => key === 'VITE_FIREBASE_EMULATORS' || key.startsWith('VITE_EMULATOR_'));
  results.push(
    emulatorKeys.length === 0
      ? pass('Καμία ρύθμιση emulator (VITE_FIREBASE_EMULATORS, VITE_EMULATOR_*)')
      : fail(`Ρυθμίσεις emulator: ${emulatorKeys.join(', ')}`, 'σβήσ’ τες από τα .env* και από το τερματικό')
  );
  return results;
};

/**
 * Το build του client: χωρίς τίποτα από τους emulators, και χτισμένο με αυτό το .env (το API key, το project id και
 * το VAPID key βρίσκονται μέσα — συγκρίνονται χωρίς να τυπωθούν).
 */
export const scanBundle = (texts, env) => {
  const all = texts.join('\n');
  const found = EMULATOR_MARKERS.filter((marker) => all.includes(marker));
  const results = [
    found.length === 0 ? pass('Το build δεν έχει ρυθμίσεις emulator') : fail(`Το build έχει ρυθμίσεις emulator (${found.join(', ')})`, 'ξανά npm run build'),
  ];
  for (const [key, what] of [
    ['VITE_FIREBASE_API_KEY', 'το API key'],
    ['VITE_FIREBASE_PROJECT_ID', 'το project id'],
    ['VITE_FIREBASE_VAPID_KEY', 'το VAPID key'],
  ]) {
    const value = env[key];
    results.push(
      value && all.includes(value)
        ? pass(`Το build έχει ${what} του .env`)
        : fail(`Το build δεν έχει ${what} του .env`, 'ξανά npm run build μετά το .env')
    );
  }
  return results;
};

const FORBIDDEN_EXPORT = /^(e2e|legacy)|^(registerCode|loginWithCode)$/;
const REQUIRED_EXPORTS = ['createAccessCode', 'onJobSubmitted', 'requestSignup', 'beforeUserCreated'];

/** Οι functions που θα ανέβουν: καμία των emulators ή παλιά, και οι βασικές υπάρχουν. */
export const checkExports = (names) => {
  const forbidden = names.filter((name) => FORBIDDEN_EXPORT.test(name));
  const missing = REQUIRED_EXPORTS.filter((name) => !names.includes(name));
  return [
    forbidden.length === 0 ? pass('Καμία function e2e*, legacy*, registerCode ή loginWithCode') : fail(`Εξάγονται: ${forbidden.join(', ')}`),
    missing.length === 0 ? pass(`Εξάγονται οι ${names.length} functions: ${names.join(', ')}`) : fail(`Λείπουν: ${missing.join(', ')}`),
  ];
};

/** Σύγκριση δύο φακέλων build: ίδια αρχεία, ίδιο περιεχόμενο στα .js (τα .map έχουν σχετικές διαδρομές). */
export const compareBuilds = (expected, actual) => {
  const list = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((name) => statSync(path.join(dir, name)).isFile()).map(String).sort() : []);
  const want = list(expected);
  const have = list(actual);
  return {
    missing: want.filter((name) => !have.includes(name)),
    extra: have.filter((name) => !want.includes(name)),
    differ: want.filter((name) => name.endsWith('.js') && have.includes(name) && !readFileSync(path.join(expected, name)).equals(readFileSync(path.join(actual, name)))),
  };
};

// ── Εκτέλεση ──────────────────────────────────────────────────────────────────

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FUNCTIONS = path.join(ROOT, 'functions');

const run = (command, args, options = {}) =>
  spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' && !path.isAbsolute(command), ...options });

const gitChecks = () => {
  const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
  const dirty = run('git', ['status', '--porcelain']).stdout.trim();
  const results = [
    branch === 'main' ? pass('Branch main') : fail(`Branch ${branch || '(άγνωστο)'}, όχι main`),
    dirty === '' ? pass('Καθαρό working tree') : fail(`Αλλαγές που δεν έχουν γίνει commit: ${dirty.split('\n').length} αρχεία`, 'git status'),
  ];
  const head = run('git', ['rev-parse', 'HEAD']).stdout.trim();
  const remote = run('git', ['rev-parse', '--verify', '--quiet', 'origin/main']).stdout.trim();
  const info = remote && remote !== head ? ['Πληροφορία: το HEAD διαφέρει από το τοπικό origin/main (χωρίς fetch)'] : [];
  return { results, info };
};

const firebaseChecks = () => {
  const results = [];
  const info = [];
  let rc = {};
  try {
    rc = JSON.parse(readFileSync(path.join(ROOT, '.firebaserc'), 'utf8'));
  } catch {
    results.push(fail('Δεν διαβάζεται το .firebaserc'));
  }
  const aliases = rc.projects ?? {};
  const resolve = (name) => aliases[name] ?? name;
  const fromRc = resolve('default');
  results.push(fromRc === EXPECTED_PROJECT ? pass(`.firebaserc: default = ${EXPECTED_PROJECT}`) : fail(`.firebaserc: default δεν είναι ${EXPECTED_PROJECT}`));

  const cli = run('firebase', ['use', '--json']);
  let active = null;
  try {
    const answer = JSON.parse(cli.stdout);
    if (answer.status === 'success') active = resolve(String(answer.result));
  } catch {
    // παρακάτω
  }
  if (active === null) {
    results.push(fail('Firebase CLI: το firebase use δεν απάντησε', cli.error ? 'εγκατάστησε το firebase-tools' : 'τρέξε firebase login'));
    // Χωρίς login: ό,τι θα διάλεγε το CLI, από τις ρυθμίσεις του (firebase use <project>) ή το .firebaserc.
    try {
      const store = JSON.parse(readFileSync(path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json'), 'utf8'));
      const chosen = store.activeProjects?.[ROOT];
      active = chosen ? resolve(chosen) : fromRc;
    } catch {
      active = fromRc;
    }
    info.push('Πληροφορία: το project κρίθηκε από τις ρυθμίσεις του CLI και το .firebaserc, χωρίς σύνδεση');
  }
  results.push(
    active === EXPECTED_PROJECT
      ? pass(`firebase use: ${EXPECTED_PROJECT}`)
      : fail(`firebase use: ${String(active).startsWith('demo-') ? 'project demo-…' : 'άλλο project'}, όχι ${EXPECTED_PROJECT}`, `firebase use ${EXPECTED_PROJECT}`)
  );
  return { results, info };
};

const envChecks = async () => {
  const { loadEnv } = await import('vite');
  const env = loadEnv('production', ROOT, 'VITE_');
  return { env, results: checkEnv(env, { hasEnvFile: existsSync(path.join(ROOT, '.env')) }) };
};

const ENV_FILES = ['.env', '.env.local', '.env.production', '.env.production.local'];

const bundleChecks = (env) => {
  const dist = path.join(ROOT, 'dist');
  if (!existsSync(path.join(dist, 'index.html'))) return [fail('Δεν υπάρχει build (dist/)', 'npm run build')];
  const files = readdirSync(dist, { recursive: true }).map(String).filter((name) => /\.(m?js|html)$/.test(name));
  const results = scanBundle(files.map((name) => readFileSync(path.join(dist, name), 'utf8')), env);
  const built = statSync(path.join(dist, 'index.html')).mtimeMs;
  const commit = Number(run('git', ['log', '-1', '--format=%ct']).stdout.trim()) * 1000;
  const newerEnv = ENV_FILES.filter((name) => existsSync(path.join(ROOT, name)) && statSync(path.join(ROOT, name)).mtimeMs > built);
  results.push(
    newerEnv.length === 0 && built > commit
      ? pass('Το build είναι νεότερο από το τελευταίο commit και τα .env')
      : fail(`Το build είναι παλιότερο από ${newerEnv.length ? newerEnv.join(', ') : 'το τελευταίο commit'}`, 'npm run build')
  );
  return results;
};

const functionsChecks = () => {
  const lib = path.join(FUNCTIONS, 'lib');
  if (!existsSync(path.join(lib, 'index.js'))) return [fail('Δεν υπάρχει functions/lib', 'npm run build --prefix functions')];
  const results = [];
  const temp = mkdtempSync(path.join(os.tmpdir(), 'stocktracer-preflight-'));
  try {
    const tsc = path.join(FUNCTIONS, 'node_modules', 'typescript', 'bin', 'tsc');
    const build = run(process.execPath, [tsc, '-p', FUNCTIONS, '--outDir', temp]);
    if (build.status !== 0) {
      results.push(fail('Το functions/src δεν χτίζεται', (build.stdout || build.stderr).split('\n')[0]));
    } else {
      const { missing, extra, differ } = compareBuilds(temp, lib);
      const problems = [
        missing.length && `λείπουν ${missing.join(', ')}`,
        extra.length && `περισσεύουν ${extra.join(', ')}`,
        differ.length && `διαφέρουν ${differ.join(', ')}`,
      ].filter(Boolean);
      results.push(
        problems.length === 0
          ? pass('Το functions/lib είναι χτισμένο από τον τρέχοντα κώδικα')
          : fail(`Το functions/lib δεν ταιριάζει με τον κώδικα: ${problems.join('· ')}`, 'σβήσε το functions/lib και npm run build --prefix functions')
      );
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  // Ό,τι εξάγει το lib/index.js όπως στο deploy: χωρίς FUNCTIONS_EMULATOR και χωρίς emulators. Μετρά μόνο ό,τι
  // είναι Cloud Function (`__endpoint`), όπως το firebase-tools· οι απλές συναρτήσεις που εξάγονται δεν ανεβαίνουν.
  const env = { ...process.env, GCLOUD_PROJECT: 'demo-preflight' };
  for (const key of Object.keys(env)) if (key === 'FUNCTIONS_EMULATOR' || key.endsWith('_EMULATOR_HOST')) delete env[key];
  const load = run(
    process.execPath,
    ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pathToFileURL(path.join(lib, 'index.js')).href)}); console.log(JSON.stringify(Object.entries(m).filter(([, v]) => v != null && v.__endpoint !== undefined).map(([k]) => k)));`],
    { cwd: FUNCTIONS, env }
  );
  let names = null;
  try {
    names = JSON.parse(load.stdout.trim().split('\n').pop());
  } catch {
    results.push(fail('Δεν φορτώνεται το functions/lib/index.js', load.stderr.split('\n').find((line) => line.trim()) ?? ''));
  }
  if (names) results.push(...checkExports(names));
  return results;
};

const main = async () => {
  const sections = [];
  const git = gitChecks();
  sections.push(['Git', git.results, git.info]);
  const firebase = firebaseChecks();
  sections.push(['Firebase project', firebase.results, firebase.info]);
  const { env, results: envResults } = await envChecks();
  sections.push(['.env παραγωγής', envResults, []]);
  sections.push(['Build του client (dist/)', bundleChecks(env), []]);
  sections.push(['Functions (functions/lib)', functionsChecks(), []]);

  let failed = 0;
  for (const [title, results, info] of sections) {
    console.log(`\n${title}`);
    for (const result of results) {
      if (!result.ok) failed += 1;
      console.log(`  ${result.ok ? '✓' : '✗'} ${result.label}`);
    }
    for (const line of info) console.log(`  · ${line}`);
  }
  console.log(failed === 0 ? '\nΌλα εντάξει: έτοιμο για deploy (docs/DEPLOY_CHECKLIST.md).' : `\n${failed} έλεγχοι απέτυχαν. Μην κάνεις deploy.`);
  process.exit(failed === 0 ? 0 : 1);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
