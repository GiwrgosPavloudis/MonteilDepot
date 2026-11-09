// Τρέχει όλα τα σενάρια του browser στο ξεχωριστό σετ emulators. Οδηγίες στο README, «Δοκιμές στον browser».
// Χρήση: npm run test:e2e              (όλα)
//        npm run test:e2e -- job-costs (όσα περιέχουν το κείμενο στο όνομά τους)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '.output');
mkdirSync(OUT, { recursive: true });

const CLEAR_URL = 'http://127.0.0.1:8180/emulator/v1/projects/demo-stocktracer/databases/(default)/documents';
const SERVERS = [
  ['εφαρμογή με emulators', 'http://localhost:5273/'],
  ['εφαρμογή σε local mode', 'http://localhost:5374/'],
  ['Firestore (δοκιμαστικό)', 'http://127.0.0.1:8180/'],
  ['Functions (δοκιμαστικό)', 'http://127.0.0.1:5101/'],
];

// clear: άδεια βάση πριν το σενάριο. seed: δοκιμαστικά είδη. users: Διαχειριστής, Μαρία, Νίκος.
const SUITES = [
  { name: 'registration' },
  { name: 'job-costs' },
  { name: 'jobs-steps', clear: true },
  { name: 'jobs-sizes' },
  { name: 'job-details' },
  { name: 'photo-optional' },
  { name: 'product-picker' },
  { name: 'jobs-local' },
  { name: 'pdf-preview' },
  { name: 'order-flow', clear: true, seed: true, users: true },
  { name: 'hide-location', clear: true, seed: true },
  { name: 'roles-api', clear: true },
];

const filters = process.argv.slice(2);
const chosen = filters.length ? SUITES.filter((suite) => filters.some((text) => suite.name.includes(text))) : SUITES;

const isUp = async (url) => {
  try {
    await fetch(url, { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
};

const down = [];
for (const [label, url] of SERVERS) if (!(await isUp(url))) down.push(`${label} (${url})`);
if (down.length > 0) {
  console.error(`Δεν απαντούν:\n  ${down.join('\n  ')}\nΔες στο README την ενότητα «Δοκιμές στον browser».`);
  process.exit(2);
}

const runScript = (file) => spawnSync(process.execPath, [file], { cwd: HERE, encoding: 'utf8' });
const clear = () => fetch(CLEAR_URL, { method: 'DELETE' });

let failed = 0;
for (const suite of chosen) {
  if (suite.clear) await clear();
  if (suite.seed) runScript('seed-items.mjs');
  if (suite.users) runScript('prep-users.mjs');

  const report = path.join(OUT, `${suite.name}.txt`);
  rmSync(report, { force: true });
  const { status, stderr } = runScript(`${suite.name}.mjs`);
  const text = existsSync(report) ? readFileSync(report, 'utf8') : '';
  const summary = text.match(/(\d+) επιτυχίες, (\d+) αποτυχίες/);
  const ok = status === 0 && summary !== null && summary[2] === '0';
  if (!ok) failed += 1;

  console.log(`${ok ? '✓' : '✗'} ${suite.name.padEnd(16)} ${summary ? `${summary[1]} επιτυχίες, ${summary[2]} αποτυχίες` : 'χωρίς αποτέλεσμα'}`);
  if (!ok) {
    text.split('\n').filter((line) => line.startsWith('✗')).slice(0, 12).forEach((line) => console.log(`    ${line}`));
    if (!summary && stderr) console.log(stderr.split('\n').slice(0, 8).map((line) => `    ${line}`).join('\n'));
  }
}

console.log(failed === 0 ? `\nΌλα εντάξει (${chosen.length} σενάρια).` : `\n${failed} από ${chosen.length} σενάρια απέτυχαν. Αναλυτικά: tests/e2e/.output/`);
process.exit(failed === 0 ? 0 : 1);
