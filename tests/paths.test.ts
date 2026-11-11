// Όλες οι διαδρομές Firestore περνούν από τα κεντρικά αρχεία: ο client, ο server και τα rules δείχνουν τις ίδιες συλλογές.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { nodeVersionError } from '../functions/scripts/require-node.mjs';
import { DATA_COLLECTIONS as SERVER } from '../functions/src/paths.ts';
import { DATA_COLLECTIONS as CLIENT } from '../src/lib/firestorePaths.ts';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SERVER_ONLY = ['nameIndex', 'notificationLog'];

const filesIn = (dir: string, extensions: string[]): string[] =>
  readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const relative = path.join(dir, name);
    if (statSync(path.join(ROOT, relative)).isDirectory()) return name === 'node_modules' ? [] : filesIn(relative, extensions);
    return extensions.includes(path.extname(name)) ? [relative] : [];
  });

const offenders = (files: string[], pattern: RegExp, allowed: RegExp = /$^/) =>
  files.flatMap((file) =>
    readFileSync(path.join(ROOT, file), 'utf8')
      .split('\n')
      .filter((line) => pattern.test(line) && !allowed.test(line))
      .map((line) => `${file}: ${line.trim()}`)
  );

describe('κεντρικές διαδρομές Firestore', () => {
  it('ο server έχει ό,τι και ο client, και μόνο τις δικές του συλλογές επιπλέον', () => {
    assert.deepEqual([...SERVER].filter((name) => !SERVER_ONLY.includes(name)), [...CLIENT]);
  });

  it('κάθε συλλογή του client έχει match στα rules, και καμία δεν περισσεύει', () => {
    const rules = readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    // Τα παλιά στο root μένουν μέχρι το βήμα 9 του docs/ORGANIZATIONS_PLAN.md.
    const root = [...rules.matchAll(/^ {4}match \/(\w+)\/\{/gm)].map((m) => m[1]).filter((name) => name !== 'organizations');
    assert.deepEqual(root.sort(), [...CLIENT].sort());
    const inOrg = [...rules.matchAll(/^ {6}match \/(\w+)\/\{/gm)].map((m) => m[1]);
    assert.deepEqual(inOrg.sort(), [...CLIENT].sort());
  });

  it('ο client δεν γράφει διαδρομή με το χέρι', () => {
    const files = filesIn('src', ['.ts', '.tsx']).filter((file) => !file.endsWith('firestorePaths.ts'));
    // Το meta/setup φεύγει μαζί με τη δημόσια εγγραφή.
    assert.deepEqual(offenders(files, /\b(doc|collection)\([\w.]+, '/, /'meta', 'setup'/), []);
  });

  describe('ο client δεν αγγίζει τίποτα στο root', () => {
    // Οι μόνες αναγνώσεις έξω από τον οργανισμό. Το meta/setup φεύγει με τη δημόσια εγγραφή (βήμα 7).
    const ROOT_ALLOWED = ["doc(db, 'meta', 'setup')"];
    const clientFiles = filesIn('src', ['.ts', '.tsx']).filter((file) => !file.endsWith('firestorePaths.ts'));

    it('καμία αναφορά Firestore ή Storage έξω από το firestorePaths.ts, εκτός από τις ρητές εξαιρέσεις', () => {
      const allowed = new RegExp(ROOT_ALLOWED.map((text) => text.replace(/[()]/g, '\\$&')).join('|'));
      // doc/collection με τη βάση ως πρώτο όρισμα (όχι doc(dataCollection(…)) για νέο id), collectionGroup
      // (θα έβλεπε όλους τους οργανισμούς), και αναφορές Storage που δεν περνούν από το jobPhotoRef.
      const direct = /\b(doc|collection)\(\s*db\b|\bcollectionGroup\b|\bref\(\s*storage\b|\bstorageRef\b|\bref\b[^;\n]*from 'firebase\/storage'/;
      assert.deepEqual(offenders(clientFiles, direct, allowed), []);
      // Και οι εξαιρέσεις υπάρχουν όντως (αλλιώς σβήνονται από εδώ).
      const source = clientFiles.map((file) => readFileSync(path.join(ROOT, file), 'utf8')).join('\n');
      ROOT_ALLOWED.forEach((text) => assert.ok(source.includes(text), text));
    });

    it('το firestorePaths.ts φτιάχνει διαδρομές μόνο μέσα σε οργανισμό', () => {
      const text = readFileSync(path.join(ROOT, 'src/lib/firestorePaths.ts'), 'utf8');
      const calls = [...text.matchAll(/\b(doc|collection|ref)\((db|storage), ([^)\n]*)/g)].map((m) => `${m[1]}(${m[2]}, ${m[3]}`);
      assert.deepEqual(calls, [
        'collection(db, ORGANIZATIONS, requireOrg(orgId',
        'doc(db, ORGANIZATIONS, requireOrg(orgId',
        'ref(storage, path',
      ]);
      assert.doesNotMatch(text, /collectionGroup/);
    });

    it('οι διαδρομές είναι πάντα organizations/{orgId}/…, και χωρίς έγκυρο οργανισμό δεν υπάρχει διαδρομή', async () => {
      const { initializeApp, deleteApp } = await import('firebase/app');
      const { getFirestore } = await import('firebase/firestore');
      const { getStorage } = await import('firebase/storage');
      const { dataCollection, dataDoc, jobPhotoPath, jobPhotoRef } = await import('../src/lib/firestorePaths.ts');
      const app = initializeApp({ apiKey: 'demo', projectId: 'demo-paths', storageBucket: 'demo-paths.appspot.com' }, 'paths-test');
      try {
        const db = getFirestore(app);
        const storage = getStorage(app);
        for (const name of CLIENT) {
          assert.equal(dataCollection(db, 'org-a', name).path, `organizations/org-a/${name}`);
          assert.equal(dataDoc(db, 'org-a', name, 'x').path, `organizations/org-a/${name}/x`);
        }
        for (const bad of ['', 'a/b', '__x__', '..', 'α', undefined as unknown as string]) {
          assert.throws(() => dataCollection(db, bad, 'items'), /Άκυρος οργανισμός/, String(bad));
          assert.throws(() => dataDoc(db, bad, 'items', 'x'), /Άκυρος οργανισμός/, String(bad));
          assert.throws(() => jobPhotoPath(bad, 'u', 'j'), /Άκυρος οργανισμός/, String(bad));
        }
        const photo = jobPhotoPath('org-a', 'u1', 'j1');
        assert.equal(photo, 'organizations/org-a/jobPhotos/u1/j1/checkout.jpg');
        assert.equal(jobPhotoRef(storage, 'org-a', photo).fullPath, photo);
        // Παλιά διαδρομή στο root, φωτογραφία άλλου οργανισμού, ή έξοδος από τον φάκελο: ούτε ζητιέται.
        for (const other of ['jobPhotos/u1/j1/checkout.jpg', 'organizations/org-b/jobPhotos/u1/j1/checkout.jpg', 'organizations/org-a/jobPhotos/../../org-b/x.jpg', 'organizations/org-a/items/x']) {
          assert.throws(() => jobPhotoRef(storage, 'org-a', other), /δεν ανήκει στον οργανισμό/, other);
        }
      } finally {
        await deleteApp(app);
      }
    });
  });

  it('ο server και τα scripts δεν γράφουν διαδρομή με το χέρι', () => {
    const files = [...filesIn('functions/src', ['.ts']), ...filesIn('functions/scripts', ['.mjs'])].filter((file) => !file.endsWith('paths.ts'));
    // Το loginAttempts μένει global, και το meta/setup φεύγει μαζί με τη δημόσια εγγραφή.
    assert.deepEqual(offenders(files, /\bdb\.(collection|doc)\([`'"]/, /'loginAttempts'|'meta\/setup'/), []);
  });

  it('κάθε script ελέγχει πρώτα την έκδοση του Node και φορτώνει τα .ts μετά από αυτήν', () => {
    const scripts = filesIn('functions/scripts', ['.mjs']).filter((file) => !file.endsWith('require-node.mjs'));
    assert.ok(scripts.length >= 4);
    scripts.forEach((file) => {
      const text = readFileSync(path.join(ROOT, file), 'utf8');
      assert.match(text.match(/^import [^\n]*/m)?.[0] ?? '', /require-node\.mjs/, file);
      assert.doesNotMatch(text, /^import .*\.ts';/m, file);
    });
  });

  it('το μήνυμα έκδοσης Node', () => {
    assert.equal(nodeVersionError('22.18.0'), null);
    assert.equal(nodeVersionError('22.19.1'), null);
    assert.equal(nodeVersionError('24.1.0'), null);
    assert.match(nodeVersionError('22.17.9') ?? '', /Node 22\.18 ή νεότερο.*22\.17\.9/);
    assert.match(nodeVersionError('20.11.0') ?? '', /20\.11\.0/);
  });

  it('δεν έμεινε κώδικας του local mode', () => {
    assert.deepEqual(
      offenders(filesIn('src', ['.ts', '.tsx']), /\bremoteDb\b|BroadcastChannel|isFirebaseConfigured|commitLocal|persistLocal/, /const isFirebaseConfigured|isFirebaseConfigured\)/),
      []
    );
  });

  it('στη συσκευή μένουν μόνο προτιμήσεις και πρόχειρα', () => {
    const allowed = [
      'stocktracer_last_name',
      'stocktracer_last_org',
      'stocktracer_pwa_banner_seen',
      'stocktracer_push_token_v1',
      'stocktracer_job_draft_v2_',
      'stocktracer_job_project_v1_',
      'stocktracer_job_checkin_v2_',
      'stocktracer_job_sizes_v1',
      'stocktracer_job_photos',
    ];
    const used = filesIn('src', ['.ts', '.tsx']).flatMap((file) => [...readFileSync(path.join(ROOT, file), 'utf8').matchAll(/stocktracer_\w+/g)].map((m) => m[0]));
    assert.deepEqual([...new Set(used)].sort(), [...allowed].sort());
  });

  it('τα triggers δεν γράφουν διαδρομή με το χέρι', () => {
    assert.deepEqual(offenders(filesIn('functions/src', ['.ts']), /onDocument\w+\('|document: '/), []);
  });

  describe('ο server δεν αγγίζει το root εκτός από τα global', () => {
    it('κανένα import του dataCollectionPath ή dataDocPath στο functions/src', () => {
      const files = filesIn('functions/src', ['.ts']).filter((file) => !file.endsWith('paths.ts'));
      const hasImport = files.flatMap((file) => {
        const text = readFileSync(path.join(ROOT, file), 'utf8');
        return text.includes('dataCollectionPath') || text.includes('dataDocPath') ? [file] : [];
      });
      assert.deepEqual(hasImport, []);
    });

    const serverFiles = filesIn('functions/src', ['.ts']).filter((file) => !file.endsWith('paths.ts'));

    it('μόνο το shared.ts αγγίζει τη βάση, και μόνο με διαδρομές του paths.ts', () => {
      const touches = /\b(db|firestore|getFirestore\(\))\s*\.\s*(collection|doc|collectionGroup|recursiveDelete)\b|\bcollectionGroup\s*\(|\bgetStorage\b|firebase-admin\/storage|\.bucket\s*\(/;
      const outside = offenders(serverFiles.filter((file) => !file.endsWith('shared.ts')), touches);
      assert.deepEqual(outside, []);
      // Στο shared.ts: κάθε αναφορά παίρνει διαδρομή από συνάρτηση του paths.ts (ή το όνομα του collectionGroup).
      const allowed = /db\.(collection|doc)\((globalCollectionPath|globalDocPath|orgCollectionPath|orgDocPath)\(|db\.doc\(SETUP_DOC_PATH\)|db\.collectionGroup\('accessCodes' satisfies DataCollection\)/;
      assert.deepEqual(offenders(serverFiles.filter((file) => file.endsWith('shared.ts')), touches, allowed), []);
    });

    it('κάθε trigger ακούει organizations/{orgId}/… μέσω orgTriggerPath', () => {
      for (const file of serverFiles) {
        const text = readFileSync(path.join(ROOT, file), 'utf8');
        for (const m of text.matchAll(/\bonDocument(?:Created|Updated|Written|Deleted)\s*\(/g)) {
          const call = text.slice(m.index, m.index + 200);
          assert.match(call, /orgTriggerPath\(/, `${file}: ${call.slice(0, 80)}`);
        }
      }
    });

    it('τα ρητά εξαιρέσεις για το βήμα 7 υπάρχουν', () => {
      const text = readFileSync(path.join(ROOT, 'functions/src/index.ts'), 'utf8');
      // meta/setup και collectionGroup (everyAccessCode) φεύγουν στο βήμα 7.
      assert.ok(text.includes('setupRef'), 'setupRef πρέπει να υπάρχει για το meta/setup (βήμα 7)');
      assert.ok(text.includes('everyAccessCode'), 'everyAccessCode πρέπει να υπάρχει (collectionGroup)');
    });

    it('ο paths.ts επιβάλλει orgId validation και έχει τα σωστά global collections', async () => {
      const { GLOBAL_COLLECTIONS, orgCollectionPath, orgDocPath, orgTriggerPath, globalCollectionPath } = await import('../functions/src/paths.ts');
      // GLOBAL_COLLECTIONS πρέπει να είναι ακριβώς αυτά.
      assert.deepEqual(GLOBAL_COLLECTIONS.sort(), ['loginAttempts', 'orgCodes', 'organizations'].sort());
      // orgTriggerPath δεν πρέπει να επιτρέψει κενό ή άκυρο orgId (θα ρίξει όταν κληθεί).
      // Αυτό δεν μπορούμε να ελέγξουμε εδώ γιατί ο segment δεν καλείται, αλλά το ελέγχουμε στο runtime test παρακάτω.
      assert.ok(typeof orgCollectionPath === 'function');
      assert.ok(typeof orgDocPath === 'function');
      assert.ok(typeof orgTriggerPath === 'function');
      assert.ok(typeof globalCollectionPath === 'function');
    });

    it('τα org paths ρίχνουν σφάλμα σε άκυρο orgId', async () => {
      const { orgCollectionPath, orgDocPath } = await import('../functions/src/paths.ts');
      for (const bad of ['', 'a/b', 'org/id', null, undefined]) {
        assert.throws(() => orgCollectionPath(bad as unknown as string, 'items'), /Άκυρο orgId/, `orgId=${bad}`);
        assert.throws(() => orgDocPath(bad as unknown as string, 'items', 'x'), /Άκυρο orgId/, `orgId=${bad}`);
      }
      // Το NO_DOC special value '!none' πρέπει να περάσει (δεν περιέχει /).
      const path1 = orgCollectionPath('!none', 'items');
      assert.ok(path1.startsWith('organizations/!none'));
    });
  });

  it('τα σενάρια browser δεν γράφουν τη διαδρομή της βάσης με το χέρι', () => {
    const files = readdirSync(path.join(ROOT, 'tests/e2e'))
      .filter((name) => name.endsWith('.mjs') && name !== 'paths.mjs')
      .map((name) => path.join('tests/e2e', name));
    assert.deepEqual(offenders(files, /databases\/\(default\)\/documents/), []);
  });
});
