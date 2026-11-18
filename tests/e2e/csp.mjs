// CSP (Report-Only) και security headers: σερβίρει το build με τα headers του firebase.json και περνά από όλες τις οθόνες που
// αγγίζουν scripts, workers, εικόνες, φωτογραφίες, PDF/Word και push. Αποτυγχάνει σε ΚΑΘΕ παραβίαση CSP (κονσόλα και
// securitypolicyviolation).
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { crc32, deflateRawSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { FS, ROOT } from './paths.mjs';
import { startHosting } from './helpers/hosting.mjs';
import { ADMIN, emailFor, fillLogin, passwordFor, provision } from './helpers/auth.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '.output');
mkdirSync(OUT, { recursive: true });
const REPO = path.join(HERE, '..', '..');
const DIST = path.join(REPO, 'dist-emulator');
const PORT = 5280;
const HOST = `http://127.0.0.1:${PORT}`;
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const AUTH = 'http://127.0.0.1:9199';
const PDF = path.join(REPO, 'tests', 'fixtures', 'katalogos-dokimi.pdf');
const PHOTO = path.join(REPO, 'public', 'pwa-512.png');
const DOCX = path.join(OUT, 'csp-catalog.docx');

// Μόνο οι θύρες των emulators μπαίνουν επιπλέον στο connect-src (στην παραγωγή είναι *.googleapis.com / *.cloudfunctions.net).
const EMULATORS = ['http://127.0.0.1:9199', 'http://127.0.0.1:8180', 'ws://127.0.0.1:8180', 'ws://127.0.0.1:9160', 'http://127.0.0.1:5101', 'http://127.0.0.1:9290'];

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(OUT, 'csp.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.stack || e).split('\n').slice(0, 4).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

// ── Build για τους emulators (θύρες δοκιμαστικού σετ, ψεύτικο VAPID key για να τρέξει η εγγραφή push) ──
const build = spawnSync(process.execPath, [path.join(REPO, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'emulator', '--outDir', 'dist-emulator', '--emptyOutDir'], {
  cwd: REPO,
  encoding: 'utf8',
  // NODE_ENV=development: το production build αγνοεί σκόπιμα τους emulators (lib/firebase.ts, !PROD), άρα δεν μπορεί να μιλήσει στο δοκιμαστικό σετ.
  env: { ...process.env, NODE_ENV: 'development', VITE_EMULATOR_FIRESTORE_PORT: '8180', VITE_EMULATOR_AUTH_PORT: '9199', VITE_EMULATOR_FUNCTIONS_PORT: '5101', VITE_EMULATOR_STORAGE_PORT: '9290', VITE_FIREBASE_VAPID_KEY: 'B'.repeat(87) },
});
check('Build (vite build --mode emulator)', build.status === 0, build.status === 0 ? '' : build.stderr.slice(-300));
if (build.status !== 0) { await save(); process.exit(1); }

const hosting = await startHosting({ dir: DIST, config: path.join(REPO, 'firebase.json'), port: PORT, extraConnect: EMULATORS });

// ── Μικρό .docx με πίνακα ──
const zip = (files) => {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(text, 'utf8');
    const packed = deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(data), 16); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(nameBytes.length, 28); entry.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, packed);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const centralBuffer = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralBuffer.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuffer, end]);
};
const cell = (text) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
const row = (...cells) => `<w:tr>${cells.map(cell).join('')}</w:tr>`;
writeFileSync(DOCX, zip({
  '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl>${row('Όνομα', 'Κατηγορία', 'Ποσότητα')}${row('Σφουγγαρίστρα Word', 'Εξοπλισμός', '3')}${row('Σαπούνι Word 500ml', 'Υγρά', '5')}</w:tbl></w:body></w:document>`,
}));

// ── Δεδομένα: οργανισμός, Διαχειριστής, εργάτης, ένα αναλώσιμο ──
await fetch(ROOT, { method: 'DELETE' });
await provision(ADMIN.label, ADMIN.code);
await provision('Μαρία', '1111');
const S = (v) => ({ stringValue: v });
await fetch(`${FS}/items/bleach`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S('Χλωρίνη'), category: S('Υγρά'), kind: S('consumable'), unit: S('τεμ.'), quantity: { integerValue: '0' }, minQuantity: { integerValue: '0' }, location: S('Κεντρική αποθήκη'), status: S('none'), usageActive: { booleanValue: true }, packageSizeMl: { integerValue: '1000' } } }) });

// ── Browser ──
const violations = [];
const consoleViolations = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const open = async ({ width = 360, notifications = false } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 740 }, isMobile: width < 500, hasTouch: width < 500, permissions: notifications ? ['notifications'] : [] });
  // Ό,τι δεν είναι τοπικό (Google, FCM, fonts) δεν βγαίνει στο δίκτυο: το CSP κρίνεται πριν το δίκτυο.
  await ctx.route((url) => !['127.0.0.1', 'localhost'].includes(url.hostname), (route) => route.abort());
  await ctx.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push({ directive: e.effectiveDirective, blocked: e.blockedURI, source: e.sourceFile, line: e.lineNumber, disposition: e.disposition, doc: location.pathname }));
  });
  const page = await ctx.newPage();
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|\[Report Only\]/i.test(t)) consoleViolations.push(t.slice(0, 300)); });
  page.on('pageerror', (e) => consoleViolations.push(`pageerror: ${e.message}`.slice(0, 300)));
  ctx.on('serviceworker', (worker) => worker.on('console', (m) => { const t = m.text(); if (/Content Security Policy|\[Report Only\]/i.test(t)) consoleViolations.push(`sw: ${t}`.slice(0, 300)); }));
  return { ctx, page };
};
const harvest = async (page) => { try { violations.push(...(await page.evaluate(() => window.__csp.splice(0)))); } catch { /* η σελίδα άλλαξε */ } };
const seen = (page, selector, ms = 15000) => page.locator(selector).first().waitFor({ timeout: ms }).then(() => true, () => false);
const waitFor = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };

const interLoaded = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  const faces = [...document.fonts].filter((face) => face.family.replace(/"/g, '') === 'Inter');
  return { loaded: faces.filter((face) => face.status === 'loaded').map((face) => face.unicodeRange.slice(0, 11)), greek: document.fonts.check('13px Inter', 'Ελληνικά ά'), fallbackHost: [...document.fonts].some((face) => face.status === 'error') };
});

// 0. Headers
const response = await fetch(`${HOST}/`);
const sent = (name) => response.headers.get(name);
check('Headers: CSP report-only, και ΟΧΙ enforcing', Boolean(sent('content-security-policy-report-only')) && !sent('content-security-policy'));
check('Headers: HSTS, nosniff, DENY, Referrer, Permissions, COOP', sent('strict-transport-security') === 'max-age=31536000; includeSubDomains' && sent('x-content-type-options') === 'nosniff' && sent('x-frame-options') === 'DENY' && sent('referrer-policy') === 'strict-origin-when-cross-origin' && sent('permissions-policy') === 'camera=(self), geolocation=(), microphone=()' && sent('cross-origin-opener-policy') === 'same-origin-allow-popups');
check('Headers: Cache-Control της / (no-cache) αμετάβλητο', sent('cache-control') === 'no-cache');
const asset = (await (await fetch(`${HOST}/`)).text()).match(/\/assets\/[^"]+\.js/)?.[0];
const assetResponse = await fetch(`${HOST}${asset}`);
check('Headers: asset με immutable Cache-Control και CSP', assetResponse.headers.get('cache-control') === 'public, max-age=31536000, immutable' && Boolean(assetResponse.headers.get('content-security-policy-report-only')));
const manifest = await fetch(`${HOST}/manifest.webmanifest`);
check('Manifest: 200, application/manifest+json, no-cache, με CSP', manifest.status === 200 && /manifest\+json/.test(manifest.headers.get('content-type')) && manifest.headers.get('cache-control') === 'no-cache' && Boolean(manifest.headers.get('content-security-policy-report-only')));
const swResponse = await fetch(`${HOST}/sw.js`);
check('Service worker: 200, javascript, no-cache, με CSP', swResponse.status === 200 && /javascript/.test(swResponse.headers.get('content-type')) && swResponse.headers.get('cache-control') === 'no-cache' && Boolean(swResponse.headers.get('content-security-policy-report-only')));

// 1. Σύνδεση → εγγραφή → αναμονή → «Ξέχασα τον κωδικό»
const anon = await open();
await anon.page.goto(HOST);
check('Σύνδεση: φορτώνει', await seen(anon.page, '#login-email'));
const loginFont = await interLoaded(anon.page);
check('Σύνδεση: η Inter (greek) φορτώθηκε από το ίδιο origin, χωρίς σφάλμα', loginFont.greek && loginFont.loaded.some((range) => range.startsWith('U+370')) && !loginFont.fallbackHost, JSON.stringify(loginFont));
await anon.page.screenshot({ path: path.join(OUT, 'csp-font-login.png') });
const display = await anon.page.evaluate(async () => (await (await fetch('/manifest.webmanifest')).json()).display);
check('Manifest: διαβάζεται από την εφαρμογή (display standalone)', display === 'standalone', String(display));
check('Service worker: εγκαθίσταται και ενεργοποιείται', await waitFor(() => anon.page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated'), 15000));
await anon.page.getByRole('button', { name: /Δημιουργία λογαριασμού/ }).click();
await anon.page.locator('#signup-org').fill('Εταιρεία CSP');
await anon.page.locator('#signup-name').fill('Νίκος CSP');
await anon.page.locator('#signup-email').fill(`csp-${Date.now()}@e2e.test`);
await anon.page.locator('#signup-password').fill('E2e-csp-pass1!');
await anon.page.locator('#signup-confirm').fill('E2e-csp-pass1!');
await anon.page.getByRole('button', { name: 'Υποβολή αίτησης' }).click();
check('Εγγραφή → οθόνη αναμονής', await seen(anon.page, '[data-signup-status=pending]'));
await harvest(anon.page);
await anon.page.getByRole('button', { name: 'Αποσύνδεση' }).click();
await anon.page.getByRole('button', { name: 'Έχω ήδη λογαριασμό' }).click();
const backToLogin = await seen(anon.page, '#login-email', 20000);
if (!backToLogin) await anon.page.screenshot({ path: path.join(OUT, 'csp-signout.png') });
check('Αποσύνδεση → σύνδεση', backToLogin);
await anon.page.locator('#login-email').fill(emailFor(ADMIN.label));
await anon.page.getByRole('button', { name: 'Ξέχασα τον κωδικό μου' }).click();
await anon.page.getByRole('button', { name: 'Αποστολή συνδέσμου' }).click();
check('«Ξέχασα τον κωδικό μου»: ουδέτερη απάντηση', await anon.page.getByText('στάλθηκε σύνδεσμος επαναφοράς').first().waitFor({ timeout: 10000 }).then(() => true, () => false));
await harvest(anon.page);

// 2. Επαναφορά κωδικού (AuthActionScreen) με πραγματικό oobCode του emulator
await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestType: 'PASSWORD_RESET', email: emailFor(ADMIN.label) }) });
const oob = (await (await fetch(`${AUTH}/emulator/v1/projects/demo-stocktracer/oobCodes`)).json()).oobCodes.filter((c) => c.email === emailFor(ADMIN.label)).pop();
await anon.page.goto(`${HOST}/auth/action?mode=resetPassword&oobCode=${oob.oobCode}&apiKey=demo-api-key&lang=el`);
check('Επαναφορά κωδικού: η φόρμα «Νέος κωδικός»', await seen(anon.page, '#new-password'));
await anon.page.locator('#new-password').fill(passwordFor(ADMIN.code));
await anon.page.locator('#confirm-password').fill(passwordFor(ADMIN.code));
await anon.page.getByRole('button', { name: 'Αποθήκευση κωδικού' }).click();
check('Επαναφορά κωδικού: ολοκληρώνεται (δεν υπάρχει πια η φόρμα)', await anon.page.locator('#new-password').waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false));
await harvest(anon.page);
await anon.ctx.close();

// 3. Διαχειριστής: Απόθεμα, αναφορά, εισαγωγή PDF και Word
const admin = await open();
await admin.page.goto(HOST);
await fillLogin(admin.page, ADMIN.label, ADMIN.code);
check('Απόθεμα: φορτώνει', await seen(admin.page, 'nav button:has-text("Απόθεμα")'));
await admin.page.waitForTimeout(1000);
check('Απόθεμα: η Inter (greek) φορτώθηκε', (await interLoaded(admin.page)).greek);
await admin.page.screenshot({ path: path.join(OUT, 'csp-font-stock.png') });
await admin.page.getByRole('button', { name: 'Τελείωσε', exact: true }).first().click();
check('Αναφορά «Τελείωσε»', await admin.page.getByText('Χλωρίνη: Τελείωσε').first().waitFor({ timeout: 8000 }).then(() => true, () => false));
await admin.page.getByRole('button', { name: /Εισαγωγή/ }).first().click();
await admin.page.locator('input[type="file"]').setInputFiles(PDF);
check('Εισαγωγή PDF (pdfjs worker): προεπισκόπηση', await admin.page.getByText('14 είδη έτοιμα').waitFor({ timeout: 25000 }).then(() => true, () => false));
await harvest(admin.page);
await admin.page.reload();
await seen(admin.page, 'nav button:has-text("Απόθεμα")');
await admin.page.waitForTimeout(800);
await admin.page.getByRole('button', { name: /Εισαγωγή/ }).first().click();
await admin.page.locator('input[type="file"]').setInputFiles(DOCX);
check('Εισαγωγή Word: προεπισκόπηση', await admin.page.getByText(/2 είδη έτοιμα/).waitFor({ timeout: 15000 }).then(() => true, () => false));
await harvest(admin.page);
await admin.ctx.close();

// 4. Ρυθμίσεις ειδοποιήσεων (push): με ψεύτικο VAPID key, χωρίς πραγματικό δίκτυο
const notif = await open({ notifications: true });
await notif.page.goto(HOST);
await fillLogin(notif.page, ADMIN.label, ADMIN.code);
await seen(notif.page, 'nav button:has-text("Απόθεμα")');
await notif.page.goto(`${HOST}/?tab=settings`);
await notif.page.getByRole('heading', { name: 'Ειδοποιήσεις' }).waitFor({ timeout: 15000 });
const enable = notif.page.getByRole('button', { name: 'Ενεργοποίηση ειδοποιήσεων' });
check('Ειδοποιήσεις: υπάρχει το κουμπί ενεργοποίησης', await enable.waitFor({ timeout: 10000 }).then(() => true, () => false));
await enable.click();
await notif.page.waitForTimeout(3000);
results.push(`— Ειδοποιήσεις μετά το πάτημα: ${(await notif.page.locator('main').innerText()).replace(/\s+/g, ' ').match(/Ενεργοποίηση ειδοποιήσεων.{0,120}/)?.[0] ?? '?'}`);
await harvest(notif.page);
await notif.ctx.close();

// 5. Εργάτης: εργασία με φωτογραφία
const worker = await open();
await worker.page.goto(HOST);
await fillLogin(worker.page, 'Μαρία', '1111');
await seen(worker.page, 'nav button:has-text("Απόθεμα")');
await worker.page.waitForTimeout(1200);
await worker.page.locator('nav button', { hasText: 'Εργασίες' }).click();
await worker.page.locator('#job-project').fill('Έργο CSP');
await worker.page.getByRole('option', { name: /Νέο έργο «Έργο CSP»/ }).click();
await worker.page.getByPlaceholder('Αναζήτηση προϊόντος').click();
await worker.page.locator('[data-option="Χλωρίνη"]').click();
await worker.page.locator('.fixed.bottom-0 button', { hasText: /Έναρξη/ }).click();
const bottle = worker.page.locator('[data-bottle="Χλωρίνη"]').first();
await bottle.waitFor();
await bottle.getByRole('radio', { name: 'Άδειο', exact: true }).click();
await worker.page.locator('input[type="file"]').setInputFiles(PHOTO);
check('Εργασία: φωτογραφία (blob:/IndexedDB/Storage)', await seen(worker.page, '[data-photo] img', 15000));
await worker.page.waitForTimeout(800);
await worker.page.locator('.fixed.bottom-0 button', { hasText: /Ολοκλήρωση/ }).click();
await worker.page.getByText('Σύνοψη κατανάλωσης').waitFor();
await worker.page.locator('.fixed.bottom-0 button', { hasText: /Υποβολή/ }).click();
check('Εργασία: υποβολή', await seen(worker.page, 'input[placeholder="Αναζήτηση προϊόντος"]', 15000));
await harvest(worker.page);
await worker.ctx.close();

// 6. Ο Διαχειριστής βλέπει τη φωτογραφία (getBlob → blob: στο img-src)
const viewer = await open();
await viewer.page.goto(HOST);
await fillLogin(viewer.page, ADMIN.label, ADMIN.code);
await seen(viewer.page, 'nav button:has-text("Απόθεμα")');
await viewer.page.goto(`${HOST}/?tab=jobsAdmin`);
await viewer.page.locator('#job-worker').waitFor({ timeout: 15000 });
await viewer.page.locator('[data-admin-job="Έργο CSP"] button').first().click();
check('Λεπτομέρειες εργασίας: η φωτογραφία φορτώνει', await seen(viewer.page, '.animate-sheet img', 15000));
await harvest(viewer.page);
await viewer.ctx.close();
await browser.close();
await hosting.close();

// ── Αποτέλεσμα ──
const flat = [...violations.map((v) => `${v.disposition} ${v.directive} ${v.blocked} (${v.source || v.doc}:${v.line})`), ...consoleViolations];
const unknown = [...new Set(flat)];
check('Καμία παραβίαση CSP', unknown.length === 0, unknown.slice(0, 8).join(' | '));
await save();
process.exit(failures === 0 ? 0 : 1);
