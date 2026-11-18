// Τα security headers του hosting: ύπαρξη και Cache-Control αμετάβλητα.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));
type Rule = { source: string; headers: { key: string; value: string }[] };
const all = (config: { hosting: { headers: Rule[] } }) => config.hosting.headers.find((rule) => rule.source === '**')?.headers ?? [];

test('το hosting στέλνει όλα τα security headers', () => {
  const keys = all(read('firebase.json')).map((header) => header.key);
  for (const key of [
    'Content-Security-Policy-Report-Only',
    'Strict-Transport-Security',
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Cross-Origin-Opener-Policy',
  ]) assert.ok(keys.includes(key), key);
});

test('το CSP δεν επιτρέπει unsafe-eval και κλείνει object/frame-ancestors/base', () => {
  const csp = all(read('firebase.json')).find((header) => header.key.startsWith('Content-Security-Policy'))?.value ?? '';
  assert.ok(!csp.includes('unsafe-eval'));
  for (const part of ["object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'"]) assert.ok(csp.includes(part), part);
});

test('τα Cache-Control δεν άλλαξαν', () => {
  const rules: Rule[] = read('firebase.json').hosting.headers;
  const cache = rules.filter((rule) => rule.headers.some((header) => header.key === 'Cache-Control')).map((rule) => rule.source);
  assert.deepEqual(cache, ['/assets/**', '{/,/@(index.html|sw.js|registerSW.js|manifest.webmanifest)}', '**/!(*.*)']);
});
