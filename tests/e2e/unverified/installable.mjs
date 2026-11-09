// Ο έλεγχος εγκαταστασιμότητας του ίδιου του Chrome (ό,τι ελέγχει πριν δείξει «Εγκατάσταση εφαρμογής»).
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const out = [];
// Κανονικό (όχι ανώνυμο) προφίλ σε προσωρινό φάκελο: σε ανώνυμο ο Chrome δεν επιτρέπει εγκατάσταση.
const { mkdtemp } = await import('node:fs/promises');
const { tmpdir } = await import('node:os');
const profile = await mkdtemp(`${tmpdir()}/st-profile-`);
const browser = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  viewport: { width: 360, height: 740 },
  isMobile: true,
});
const page = browser.pages()[0] ?? (await browser.newPage());
await page.goto('http://localhost:4173/');
// Περιμένουμε να ενεργοποιηθεί ο service worker.
await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready, null, { timeout: 15000 });
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload();
await page.waitForTimeout(1500);

const cdp = await page.context().newCDPSession(page);
const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
const manifest = await cdp.send('Page.getAppManifest');
const sw = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  return { active: Boolean(reg?.active), controlled: Boolean(navigator.serviceWorker.controller) };
});
const parsed = JSON.parse(manifest.data || '{}');

out.push(`Σφάλματα εγκατάστασης Chrome: ${installabilityErrors.length === 0 ? 'κανένα ✓' : installabilityErrors.map((e) => e.errorId).join(', ')}`);
out.push(`Manifest: name="${parsed.name}", short_name="${parsed.short_name}", display=${parsed.display}, start_url=${parsed.start_url}`);
out.push(`Εικονίδια: ${(parsed.icons || []).map((i) => `${i.src} ${i.sizes} ${i.purpose}`).join(' · ')}`);
out.push(`Service worker: ενεργός=${sw.active}, ελέγχει τη σελίδα=${sw.controlled}`);
for (const href of ['/apple-touch-icon.png', '/pwa-192.png', '/pwa-512.png']) {
  const r = await page.request.get(`http://localhost:4173${href}`);
  out.push(`${href}: HTTP ${r.status()} ${r.headers()['content-type']}`);
}
// Χωρίς δίκτυο η εφαρμογή ανοίγει από τον service worker (όχι σελίδα «δεν υπάρχει σύνδεση»).
await browser.setOffline(true);
await page.reload();
const offlineTitle = await page.title();
const offlineHasApp = (await page.locator('#root').innerHTML()).length > 0;
out.push(`Άνοιγμα χωρίς δίκτυο: τίτλος="${offlineTitle}", εφαρμογή φορτώθηκε=${offlineHasApp}`);

await writeFile(new URL('installable.txt', import.meta.url), out.join('\n'), 'utf8');
await browser.close();
