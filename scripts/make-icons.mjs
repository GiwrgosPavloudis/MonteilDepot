// Μία φορά, με το χέρι: node scripts/make-icons.mjs
// Βγάζει τα PNG από το public/app-icon.svg με headless Chrome/Edge (καμία dependency).
//   pwa-192.png, pwa-512.png      — στρογγυλεμένες γωνίες (purpose any)
//   pwa-maskable-512.png          — χωρίς γωνίες, γεμάτο φόντο (purpose maskable· το μονόγραμμα (ρόμβος ~56% του πλάτους) είναι μέσα στη ζώνη ασφαλείας 80%)
//   favicon-48.png + favicon.svg  — μόνο ο ρόμβος, χωρίς εσωτερικό
//   apple-touch-icon.png (180)    — χωρίς γωνίες (το iOS στρογγυλεύει μόνο του)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const svg = readFileSync(join(root, 'public/app-icon.svg'), 'utf8');
const square = svg.replace(' rx="112"', '');
// Μικρά μεγέθη (favicon 48): μόνο ο κόκκινος ρόμβος, χωρίς τον εσωτερικό (δεν διαβάζεται κάτω από ~64px).
const small = svg.replace(/\s*<path id="inner"[^>]*\/>/, '');
const candidates = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];
const browser = candidates.find(existsSync);
if (!browser) throw new Error('Δεν βρέθηκε Chrome ή Edge.');

const tmp = mkdtempSync(join(tmpdir(), 'icons-'));
writeFileSync(join(root, 'public/favicon.svg'), small);
const jobs = [
  ['favicon-48.png', 48, small],
  ['pwa-192.png', 192, svg],
  ['pwa-512.png', 512, svg],
  ['pwa-maskable-512.png', 512, square],
  ['apple-touch-icon.png', 180, square],
];
for (const [name, size, markup] of jobs) {
  const html = join(tmp, `${name}.html`);
  writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`);
  execFileSync(browser, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000',
    `--window-size=${size},${size}`, `--screenshot=${join(root, 'public', name)}`, pathToFileURL(html).href,
  ], { stdio: 'ignore' });
  console.log('✓', name);
}
