// Σερβίρει ένα build (dist) όπως το Firebase Hosting, με τα headers και τα rewrites του ΠΡΑΓΜΑΤΙΚΟΥ firebase.json.
// Γιατί όχι το hosting emulator: στα Windows το firebase-tools (15.36) δεν ταιριάζει κανένα header (το glob-slasher γυρίζει
// τα `/` σε `\`), ούτε τα Cache-Control, οπότε δεν δοκιμάζεται τίποτα. Το glob είναι του Node (`path.posix.matchesGlob`),
// που δίνει τα ίδια αποτελέσματα με το hosting για τα source του firebase.json.
//
// `extraConnect`: πηγές που μπαίνουν ΜΟΝΟ στο connect-src (π.χ. οι θύρες των emulators, που δεν υπάρχουν στην παραγωγή).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { matchesGlob } from 'node:path/posix';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

export const startHosting = async ({ dir, config, port, extraConnect = [] }) => {
  const hosting = JSON.parse(await readFile(config, 'utf8')).hosting;
  const headersFor = (pathname) => {
    const out = new Map();
    for (const rule of hosting.headers ?? []) {
      if (!matchesGlob(pathname, rule.source)) continue;
      for (const { key, value } of rule.headers) {
        const isCsp = key.toLowerCase().startsWith('content-security-policy');
        out.set(key, isCsp && extraConnect.length > 0 ? value.replace(/connect-src ([^;]*)/, (_, sources) => `connect-src ${sources} ${extraConnect.join(' ')}`) : value);
      }
    }
    return out;
  };

  const server = createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(dir, pathname === '/' ? 'index.html' : pathname);
    try {
      if (!file.startsWith(dir) || !(await stat(file)).isFile()) throw new Error('missing');
    } catch {
      // rewrites του firebase.json (πρώτο που ταιριάζει), μόνο όταν δεν υπάρχει αρχείο· αλλιώς 404
      const rewrite = (hosting.rewrites ?? []).find((rule) => rule.destination && matchesGlob(pathname, rule.source));
      if (!rewrite) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        for (const [key, value] of headersFor(pathname)) res.setHeader(key, value);
        res.end('Not Found');
        return;
      }
      file = path.join(dir, rewrite.destination);
    }
    const body = await readFile(file);
    res.statusCode = 200;
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    // Τα headers κρίνονται με το URL του αιτήματος, όπως στο Hosting.
    for (const [key, value] of headersFor(pathname)) res.setHeader(key, value);
    res.end(body);
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { close: () => new Promise((resolve) => server.close(resolve)), headersFor };
};
