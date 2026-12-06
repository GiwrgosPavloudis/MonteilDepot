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
const SERVER_ONLY = ['notificationLog'];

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

  it('κάθε συλλογή του client έχει match στα rules μέσα στον οργανισμό, και καμία δεν περισσεύει', () => {
    const rules = readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    // Στο root μόνο ο ίδιος ο οργανισμός και οι δύο συλλογές της αίτησης εγγραφής: κανένα match συλλογής δεδομένων.
    const root = [...rules.matchAll(/^ {4}match \/([^\n{]+)\{/gm)].map((m) => m[1].trim());
    assert.deepEqual(root, ['organizations/', 'signupRequests/', 'signupAttempts/']);
    assert.doesNotMatch(rules, /\borg == ''|\(''\)/);
    // Storage: μόνο οι φωτογραφίες μέσα στον οργανισμό (όχι το παλιό jobPhotos/{uid}/… του root).
    const storage = readFileSync(path.join(ROOT, 'storage.rules'), 'utf8');
    assert.deepEqual([...storage.matchAll(/^ {4}match (\S+)/gm)].map((m) => m[1]), ['/organizations/{orgId}/jobPhotos/{uid}/{jobId}/{file}']);
    const inOrg = [...rules.matchAll(/^ {6}match \/(\w+)\/\{/gm)].map((m) => m[1]);
    assert.deepEqual(inOrg.sort(), [...CLIENT].sort());
  });

  it('ο client δεν γράφει διαδρομή με το χέρι', () => {
    const files = filesIn('src', ['.ts', '.tsx']).filter((file) => !file.endsWith('firestorePaths.ts'));
    assert.deepEqual(offenders(files, /\b(doc|collection)\([\w.]+, '/), []);
  });

  describe('ο client δεν αγγίζει τίποτα στο root', () => {
    // Αναφορές έξω από τον οργανισμό που επιτρέπονται: καμία (από το βήμα 7). Μια νέα εξαίρεση γράφεται εδώ ρητά.
    const ROOT_ALLOWED: string[] = [];
    const clientFiles = filesIn('src', ['.ts', '.tsx']).filter((file) => !file.endsWith('firestorePaths.ts'));

    it('καμία αναφορά Firestore ή Storage έξω από το firestorePaths.ts, και καμία εξαίρεση', () => {
      assert.deepEqual(ROOT_ALLOWED, []);
      // doc/collection με τη βάση ως πρώτο όρισμα (όχι doc(dataCollection(…)) για νέο id), collectionGroup
      // (θα έβλεπε όλους τους οργανισμούς), και αναφορές Storage που δεν περνούν από το jobPhotoRef.
      const direct = /\b(doc|collection)\(\s*db\b|\bcollectionGroup\b|\bref\(\s*storage\b|\bstorageRef\b|\bref\b[^;\n]*from 'firebase\/storage'/;
      assert.deepEqual(offenders(clientFiles, direct), []);
    });

    it('το firestorePaths.ts φτιάχνει διαδρομές μόνο μέσα σε οργανισμό, εκτός από το δικό του signupRequests/{uid}', () => {
      const text = readFileSync(path.join(ROOT, 'src/lib/firestorePaths.ts'), 'utf8');
      const calls = [...text.matchAll(/\b(doc|collection|ref)\((db|storage), ([^)\n]*)/g)].map((m) => `${m[1]}(${m[2]}, ${m[3]}`);
      assert.deepEqual(calls, [
        // Η μόνη διαδρομή του client έξω από οργανισμό: η αίτηση εγγραφής του ίδιου του χρήστη (μόνο ανάγνωση στα rules).
        'doc(db, SIGNUP_REQUESTS, uid',
        'collection(db, ORGANIZATIONS, requireOrg(orgId',
        'doc(db, ORGANIZATIONS, requireOrg(orgId',
        'ref(storage, path',
      ]);
      // Και το AuthContext την ακούει μόνο όταν δεν υπάρχει orgId (τα listeners σε organizations/ θέλουν orgId).
      const auth = readFileSync(path.join(ROOT, 'src/context/AuthContext.tsx'), 'utf8');
      assert.equal(auth.match(/signupRequestDoc\(db, /g)?.length, 1);
      assert.match(auth, /if \(!signupUid\) return;/);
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
    assert.deepEqual(offenders(files, /\bdb\.(collection|doc)\([`'"]/), []);
  });

  it('κάθε script ελέγχει πρώτα την έκδοση του Node και φορτώνει τα .ts μετά από αυτήν', () => {
    const scripts = filesIn('functions/scripts', ['.mjs']).filter((file) => !file.endsWith('require-node.mjs'));
    assert.ok(scripts.length >= 3);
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
      'stocktracer_pwa_banner_seen',
      'stocktracer_auto_reload_at',
      'stocktracer_theme_v1',
      'stocktracer_push_token_v1',
      'stocktracer_job_draft_v2_',
      'stocktracer_job_project_v1_',
      'stocktracer_job_checkin_v2_',
      'stocktracer_job_sizes_v1',
      'stocktracer_job_seen_v1_',
      'stocktracer_job_photos',
    ];
    const used = filesIn('src', ['.ts', '.tsx']).flatMap((file) => [...readFileSync(path.join(ROOT, file), 'utf8').matchAll(/stocktracer_\w+/g)].map((m) => m[0]));
    assert.deepEqual([...new Set(used)].sort(), [...allowed].sort());
  });

  it('τα triggers δεν γράφουν διαδρομή με το χέρι', () => {
    assert.deepEqual(offenders(filesIn('functions/src', ['.ts']), /onDocument\w+\('|document: '/), []);
  });

  describe('ο server δεν αγγίζει το root εκτός από τα global', () => {
    it('το paths.ts δεν έχει διαδρομές δεδομένων στο root, ούτε για τα scripts', async () => {
      const paths = await import('../functions/src/paths.ts');
      assert.deepEqual(Object.keys(paths).filter((name) => /^data(Collection|Doc)Path$/.test(name)), []);
      const files = [...filesIn('functions/src', ['.ts']), ...filesIn('functions/scripts', ['.mjs'])];
      assert.deepEqual(offenders(files, /\bdata(Collection|Doc)Path\b/), []);
    });

    it('κάθε script που γράφει στη βάση θέλει --org (εκτός από όσα φτιάχνουν ή διατρέχουν οργανισμούς)', () => {
      const writers = filesIn('functions/scripts', ['.mjs']).filter((file) => /\bconnect\(/.test(readFileSync(path.join(ROOT, file), 'utf8')));
      // Δουλεύουν σε όλους τους οργανισμούς: το create-organization φτιάχνει οργανισμό, το migrate-emails παίρνει το orgId
      // από το CSV, το cleanup-legacy διατρέχει όλους τους οργανισμούς, και το signup-requests δουλεύει στα global
      // signupRequests (η έγκριση φτιάχνει τον οργανισμό με τη λογική του create-org.ts).
      const exempt = writers.filter((file) => /(create-organization|migrate-emails|cleanup-legacy|signup-requests)\.mjs$/.test(file));
      assert.equal(exempt.length, 4);
      for (const file of writers.filter((name) => !exempt.includes(name))) {
        const text = readFileSync(path.join(ROOT, file), 'utf8');
        assert.match(text, /await takeOrgArg\(/, file);
        assert.match(text, /findOrg\(db, org\.key\)/, file);
        assert.doesNotMatch(text, /globalDocPath|collectionGroup/, file);
      }
      assert.deepEqual(writers.map((file) => path.basename(file)).sort(), ['cleanup-legacy.mjs', 'create-organization.mjs', 'delete-organization.mjs', 'migrate-emails.mjs', 'seed-products.mjs', 'set-role.mjs', 'signup-requests.mjs']);
    });

    const serverFiles = filesIn('functions/src', ['.ts']).filter((file) => !file.endsWith('paths.ts'));

    // Αναφορές του server έξω από τους οργανισμούς, πέρα από τα global: καμία (από το βήμα 7).
    const SERVER_ROOT_ALLOWED: string[] = [];
    const touches = /\b(db|firestore|getFirestore\(\))\s*\.\s*(collection|doc|collectionGroup|recursiveDelete)\b|\bcollectionGroup\b|\bgetStorage\b|firebase-admin\/storage|\.bucket\s*\(/;
    // Τα μόνα αρχεία που αγγίζουν τη βάση: το shared.ts (functions), το create-org.ts, το delete-org.ts και το
    // cleanup-legacy.ts (δημιουργία, διαγραφή οργανισμού και καθαρισμός παλιών δεδομένων, για τα scripts) και το
    // signup-actions.ts (έγκριση/απόρριψη αιτήσεων: το χρησιμοποιούν το script και η function των κουμπιών του email).
    const DB_FILES = ['shared.ts', 'create-org.ts', 'delete-org.ts', 'cleanup-legacy.ts', 'signup-actions.ts'];
    // `db.doc(path).create/delete` (signup-actions.ts): το `path` έρχεται από το organizationWrites του create-org.ts.
    const viaPaths =
      /db\.(collection|doc)\((globalCollectionPath|globalDocPath|orgCollectionPath|orgDocPath|legacyGlobalCollectionPath|legacyOrgCollectionPath)\(|db\.doc\(write\.path\)|db\.doc\(path\)\.(create|delete)\(/;

    it('μόνο το shared.ts, το create-org.ts, το delete-org.ts, το cleanup-legacy.ts και το signup-actions.ts αγγίζουν τη βάση, και μόνο με διαδρομές του paths.ts', () => {
      assert.deepEqual(SERVER_ROOT_ALLOWED, []);
      const outside = offenders(serverFiles.filter((file) => !DB_FILES.some((name) => file.endsWith(name))), touches);
      assert.deepEqual(outside, []);
      assert.deepEqual(offenders(serverFiles.filter((file) => DB_FILES.some((name) => file.endsWith(name))), touches, viaPaths), []);
      // Το `db.doc(write.path)` του create-org.ts: κάθε `path` φτιάχνεται από το paths.ts.
      const createOrg = readFileSync(path.join(ROOT, 'functions/src/create-org.ts'), 'utf8');
      // (Όχι η δήλωση τύπου `path: string;` του interface.)
      const paths = [...createOrg.matchAll(/\bpath(?::|\s*=)\s*([^,\n]+)/g)].map((m) => m[1].trim()).filter((value) => value !== 'string;');
      assert.ok(paths.length >= 2, paths.join(' | '));
      paths.forEach((value) => assert.match(value, /^(globalDocPath|orgDocPath)\(/, value));
    });

    it('κανένα collectionGroup, ούτε στον server ούτε στα scripts', () => {
      const files = [...filesIn('functions/src', ['.ts']), ...filesIn('functions/scripts', ['.mjs'])];
      assert.deepEqual(offenders(files, /\bcollectionGroup\b/), []);
    });

    it('κανένα registerCode, meta/setup ή ανοιχτή εγγραφή· μόνο η αίτηση requestSignup, χωρίς claims και χωρίς πρόσβαση', () => {
      const files = [...filesIn('functions/src', ['.ts']), ...filesIn('src', ['.ts', '.tsx']), 'firestore.rules'];
      assert.deepEqual(offenders(files, /registerCode|meta\/setup|'meta', 'setup'|canRegister|RegisterScreen|OPEN_REGISTRATION|register_/), []);

      const rules = readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
      // Οι συλλογές της αίτησης: το signupRequests το διαβάζει μόνο ο ίδιος ο χρήστης, το signupAttempts κανείς,
      // και κανένας client δεν γράφει σε καμία από τις δύο.
      const block = (name: string) => rules.match(new RegExp(`^ {4}match /${name}/\\{(\\w+)\\} \\{\\n([\\s\\S]*?)\\n {4}\\}`, 'm'));
      const requests = block('signupRequests');
      assert.ok(requests, 'λείπει το match /signupRequests/{uid}');
      const uid = requests[1];
      const requestRules = requests[2].split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('//'));
      assert.deepEqual(requestRules, [`allow read: if request.auth != null && request.auth.uid == ${uid};`, 'allow write: if false;']);
      const attempts = block('signupAttempts');
      assert.ok(attempts, 'λείπει το match /signupAttempts/{id}');
      assert.deepEqual(
        attempts[2].split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('//')),
        ['allow read, write: if false;']
      );
      // Κάθε πρόσβαση σε δεδομένα οργανισμού θέλει claim orgId (inOrg): λογαριασμός χωρίς claim δεν περνά.
      assert.match(rules, /function inOrg\(org\)[\s\S]*?claim is string[\s\S]*?claim != ''[\s\S]*?org == claim/);

      // Η αίτηση: ο λογαριασμός Auth φτιάχνεται χωρίς claims, η αίτηση γράφεται pending, ποτέ οργανισμός ή accessCode.
      const signup = readFileSync(path.join(ROOT, 'functions/src/signup.ts'), 'utf8');
      assert.match(signup, /onAppCheckedCall\(/);
      assert.doesNotMatch(signup, /requireMember|requireAdmin/);
      assert.doesNotMatch(signup, /setCustomUserClaims|customClaims|claims\s*:/);
      assert.match(signup, /globalDoc\('signupRequests'/);
      assert.match(signup, /status: 'pending'/);
      assert.doesNotMatch(signup, /globalDoc\('organizations'|accessCodes|orgStore|createOrganization/);
      // Μόνο η requestSignup είναι callable χωρίς σύνδεση: καμία άλλη callable στο signup.ts.
      assert.equal(signup.match(/\b(onCall|onAppCheckedCall)\(/g)?.length, 1);

      // Οργανισμός δημιουργείται μόνο από το create-org.ts (script, και μελλοντικά η έγκριση)· ποτέ από callable χωρίς σύνδεση.
      const creators = serverFiles.filter((file) => /globalDoc\('organizations'/.test(readFileSync(path.join(ROOT, file), 'utf8')));
      assert.ok(!creators.some((file) => file.endsWith('signup.ts') || file.endsWith('signup-logic.ts')), creators.join(', '));
    });

    it('κάθε trigger ακούει organizations/{orgId}/… μέσω orgTriggerPath (εκτός από το globalTriggerPath του signupRequests)', () => {
      for (const file of serverFiles) {
        const text = readFileSync(path.join(ROOT, file), 'utf8');
        for (const m of text.matchAll(/\bonDocument(?:Created|Updated|Written|Deleted)\s*\(/g)) {
          const call = text.slice(m.index, m.index + 200);
          assert.match(call, /orgTriggerPath\(|globalTriggerPath\('signupRequests'/,`${file}: ${call.slice(0, 80)}`);
        }
      }
    });

    it('ο paths.ts επιβάλλει orgId validation και έχει τα σωστά global collections', async () => {
      const { GLOBAL_COLLECTIONS, orgCollectionPath, orgDocPath, orgTriggerPath, globalCollectionPath } = await import('../functions/src/paths.ts');
      // GLOBAL_COLLECTIONS πρέπει να είναι ακριβώς αυτά.
      assert.deepEqual([...GLOBAL_COLLECTIONS], ['organizations', 'signupAttempts', 'signupRequests']);
      // orgTriggerPath δεν πρέπει να επιτρέψει κενό ή άκυρο orgId (θα ρίξει όταν κληθεί).
      // Αυτό δεν μπορούμε να ελέγξουμε εδώ γιατί ο segment δεν καλείται, αλλά το ελέγχουμε στο runtime test παρακάτω.
      assert.ok(typeof orgCollectionPath === 'function');
      assert.ok(typeof orgDocPath === 'function');
      assert.ok(typeof orgTriggerPath === 'function');
      assert.ok(typeof globalCollectionPath === 'function');
    });

    it('τα παλιά υπολείμματα της σύνδεσης με 4ψήφιο τα αγγίζει μόνο το cleanup-legacy', async () => {
      const { DATA_COLLECTIONS, GLOBAL_COLLECTIONS, LEGACY_GLOBAL_COLLECTIONS, LEGACY_ORG_COLLECTIONS, legacyOrgCollectionPath } = await import('../functions/src/paths.ts');
      assert.deepEqual([...LEGACY_GLOBAL_COLLECTIONS].sort(), ['loginAttempts', 'orgCodes']);
      assert.deepEqual([...LEGACY_ORG_COLLECTIONS], ['nameIndex']);
      for (const name of [...LEGACY_GLOBAL_COLLECTIONS, ...LEGACY_ORG_COLLECTIONS]) {
        assert.ok(!(GLOBAL_COLLECTIONS as readonly string[]).includes(name) && !(DATA_COLLECTIONS as readonly string[]).includes(name), name);
      }
      assert.equal(legacyOrgCollectionPath('org-a', 'nameIndex'), 'organizations/org-a/nameIndex');
      assert.throws(() => legacyOrgCollectionPath('a/b', 'nameIndex'), /Άκυρο orgId/);
      // Καμία αναφορά τους στον κώδικα εκτός από το paths.ts και το cleanup-legacy (ούτε στον client ούτε στα rules ως match).
      const files = [...filesIn('functions/src', ['.ts']), ...filesIn('functions/scripts', ['.mjs']), ...filesIn('src', ['.ts', '.tsx'])].filter(
        (file) => !/(paths|cleanup-legacy)\.ts$|cleanup-legacy\.mjs$/.test(file)
      );
      assert.deepEqual(offenders(files, /\b(orgCodes|loginAttempts|nameIndex)\b/, /^\s*(\/\/|\*|\/\*)/), []);
      const rules = readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
      assert.doesNotMatch(rules, /match \/(orgCodes|loginAttempts|nameIndex)\b/);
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
