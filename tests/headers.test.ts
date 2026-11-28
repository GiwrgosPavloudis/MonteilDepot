// Τα security headers του hosting: ύπαρξη και Cache-Control αμετάβλητα.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path/posix';
import { test } from 'node:test';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));
type Rule = { source: string; headers: { key: string; value: string }[] };
const all = (config: { hosting: { headers: Rule[] } }) => config.hosting.headers.find((rule) => rule.source === '**')?.headers ?? [];

test('το hosting στέλνει όλα τα security headers', () => {
  const keys = all(read('firebase.json')).map((header) => header.key);
  for (const key of [
    'Content-Security-Policy',
    'Strict-Transport-Security',
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Cross-Origin-Opener-Policy',
  ]) assert.ok(keys.includes(key), key);
  assert.ok(!keys.includes('Content-Security-Policy-Report-Only'), 'το CSP είναι enforcing, όχι Report-Only');
});

test('το CSP δεν επιτρέπει unsafe-eval και κλείνει object/frame-ancestors/base', () => {
  const csp = all(read('firebase.json')).find((header) => header.key.startsWith('Content-Security-Policy'))?.value ?? '';
  assert.ok(!csp.includes('unsafe-eval'));
  for (const part of ["object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'"]) assert.ok(csp.includes(part), part);
});

test('το inline script του index.html επιτρέπεται στο CSP με hash, όχι με unsafe-inline', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  assert.equal(inline.length, 1);
  const hash = `'sha256-${createHash('sha256').update(inline[0]).digest('base64')}'`;
  const csp = all(read('firebase.json')).find((header) => header.key.startsWith('Content-Security-Policy'))?.value ?? '';
  const scriptSrc = csp.split(';').map((part) => part.trim()).find((part) => part.startsWith('script-src')) ?? '';
  assert.ok(scriptSrc.includes(hash), `λείπει το ${hash} από το script-src (άλλαξε το inline script;)`);
  assert.ok(!scriptSrc.includes('unsafe-inline'));
});

test('τα αρχεία με επέκταση (π.χ. /assets/*.js) δεν γυρίζουν index.html', () => {
  const rewrites: { source: string; destination: string }[] = read('firebase.json').hosting.rewrites;
  assert.ok(rewrites.every((rule) => rule.source !== '**'));
  assert.ok(rewrites.some((rule) => rule.source === '**/!(*.*)' && rule.destination === '/index.html'));
  assert.ok(!matchesGlob('/assets/index-OLD.js', '**/!(*.*)'));
  assert.ok(matchesGlob('/auth/action', '**/!(*.*)'));
});

test('τα Cache-Control δεν άλλαξαν', () => {
  const rules: Rule[] = read('firebase.json').hosting.headers;
  const cache = rules.filter((rule) => rule.headers.some((header) => header.key === 'Cache-Control')).map((rule) => rule.source);
  assert.deepEqual(cache, ['/assets/**', '{/,/@(index.html|sw.js|registerSW.js|manifest.webmanifest)}', '**/!(*.*)']);
});
