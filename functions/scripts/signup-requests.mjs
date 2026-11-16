// Αιτήσεις εγγραφής (signupRequests): λίστα, έγκριση, απόρριψη, καθαρισμός. Η εφαρμογή δεν εγκρίνει μόνη της: κάθε
// οργανισμός γίνεται εδώ (ή με create-organization). Η λογική είναι στο functions/src/approve-signup.ts.
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//               npm run signup-requests --prefix functions -- <εντολή> …
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               [RESEND_API_KEY=<κλειδί> EMAIL_FROM="Monteil Depot <…>"] npm run signup-requests --prefix functions -- <εντολή> …
//
//   list [--status pending|approved|rejected|all]        (προεπιλογή pending, από την παλαιότερη)
//   approve <uid> [--org-name "Άλλο όνομα"] [--dry-run]
//   reject <uid> [--reason "κείμενο"] [--dry-run]
//   cleanup [--days 30] [--dry-run]                      (στην παραγωγή ζητά το id του project)
//
// Email στον χρήστη (Resend): μόνο αν υπάρχει RESEND_API_KEY και όχι στον emulator. Η αποτυχία του δεν ακυρώνει την
// ενέργεια. Κωδικοί: δεν διαβάζονται ούτε τυπώνονται ποτέ.
import './require-node.mjs';
import { createInterface } from 'node:readline/promises';
import { FieldValue } from 'firebase-admin/firestore';
import { connect, listOrgIds, resolveTarget } from './target.mjs';

const logic = await import('../src/approve-signup.ts');
const { newOrgId } = await import('../src/create-org.ts');
const { deleteOrganization } = await import('../src/delete-org.ts');
const { globalCollectionPath, globalDocPath, orgCollectionPath } = await import('../src/paths.ts');
const { ApproveError, DEFAULT_CLEANUP_DAYS, SIGNUP_STATUSES, createEmailSender, emailWarning, formatRequestTable, isSignupStatus, selectRequests } = logic;

const USAGE = `Χρήση:
  signup-requests.mjs list [--status pending|approved|rejected|all]
  signup-requests.mjs approve <uid> [--org-name "<όνομα>"] [--dry-run]
  signup-requests.mjs reject <uid> [--reason "<κείμενο>"] [--dry-run]
  signup-requests.mjs cleanup [--days ${DEFAULT_CLEANUP_DAYS}] [--dry-run]`;
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

// ── Ορίσματα ──
const [command, ...rest] = process.argv.slice(2);
const ALLOWED = {
  list: { value: ['--status'], flags: [], positional: 0 },
  approve: { value: ['--org-name'], flags: ['--dry-run'], positional: 1 },
  reject: { value: ['--reason'], flags: ['--dry-run'], positional: 1 },
  cleanup: { value: ['--days'], flags: ['--dry-run'], positional: 0 },
};
const spec = ALLOWED[command];
if (!spec) fail(USAGE);
const options = {};
const positional = [];
for (let i = 0; i < rest.length; i += 1) {
  const arg = rest[i];
  if (spec.flags.includes(arg)) options[arg] = true;
  else if (spec.value.includes(arg) && options[arg] === undefined && rest[i + 1] !== undefined) options[arg] = rest[(i += 1)];
  else if (!arg.startsWith('--')) positional.push(arg);
  else fail(USAGE);
}
if (positional.length !== spec.positional) fail(USAGE);
const dryRun = options['--dry-run'] === true;
const uid = positional[0];

let status = 'pending';
if (command === 'list' && options['--status'] !== undefined) {
  status = options['--status'];
  if (status !== 'all' && !isSignupStatus(status)) fail(`Άκυρο --status «${status}». Επιτρέπονται: ${[...SIGNUP_STATUSES, 'all'].join(', ')}.`);
}
let days = DEFAULT_CLEANUP_DAYS;
if (command === 'cleanup' && options['--days'] !== undefined) {
  days = Number(options['--days']);
  if (!Number.isInteger(days) || days < 1) fail('Το --days θέλει θετικό ακέραιο.');
}

// ── Προορισμός και σύνδεση ──
let target;
try {
  target = resolveTarget();
} catch (err) {
  fail(err.message);
}
console.log(`Προορισμός: ${target.description}`);
const { db, auth } = await connect(target);

// ── Βοηθοί βάσης (όλες οι διαδρομές από το paths.ts) ──
const millis = (value) => (typeof value?.toMillis === 'function' ? value.toMillis() : null);
const toRequest = (snap) => {
  const data = snap.data() ?? {};
  return {
    uid: snap.id,
    orgName: String(data.orgName ?? ''),
    name: String(data.name ?? ''),
    email: String(data.email ?? ''),
    status: String(data.status ?? ''),
    createdAt: millis(data.createdAt),
    decidedAt: millis(data.decidedAt),
    orgId: typeof data.orgId === 'string' ? data.orgId : undefined,
    rejectReason: typeof data.rejectReason === 'string' ? data.rejectReason : undefined,
  };
};
const requestRef = (id) => db.doc(globalDocPath('signupRequests', id));
const getRequest = async (id) => {
  const snap = await requestRef(id).get();
  return snap.exists ? toRequest(snap) : null;
};
const listRequests = async () => (await db.collection(globalCollectionPath('signupRequests')).get()).docs.map(toRequest);
const toUserInfo = (user) => ({
  uid: user.uid,
  email: user.email,
  claims: user.customClaims ?? {},
  createdAt: Number.isFinite(Date.parse(user.metadata.creationTime)) ? Date.parse(user.metadata.creationTime) : null,
});
const sendEmail = createEmailSender({ env: process.env, fetchFn: (url, init) => fetch(url, init), emulator: target.emulator });

/** Αλλάζει το status μόνο αν η αίτηση είναι ακόμη pending (transaction: δύο ταυτόχρονες αποφάσεις δεν περνούν). */
const decide = (id, fields) =>
  db.runTransaction(async (tx) => {
    const ref = requestRef(id);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('status') !== 'pending') throw new Error('η αίτηση δεν είναι πια pending');
    tx.update(ref, { ...fields, decidedAt: FieldValue.serverTimestamp(), decidedBy: 'script' });
  });

const table = (requests) => (requests.length ? formatRequestTable(requests, Date.now()) : '(καμία)');

// ── Εντολές ──
try {
  if (command === 'list') {
    const requests = selectRequests(await listRequests(), status);
    console.log(`\nΑιτήσεις (${status}): ${requests.length}\n\n${table(requests)}`);
  } else if (command === 'approve') {
    const result = await logic.approveSignup(
      {
        getRequest,
        getUser: (id) => auth.getUser(id).then(toUserInfo, (err) => (err?.code === 'auth/user-not-found' ? null : Promise.reject(err))),
        createDoc: async (path, data) => void (await db.doc(path).create(data)),
        deleteDoc: async (path) => void (await db.doc(path).delete()),
        setClaims: (id, claims) => auth.setCustomUserClaims(id, claims),
        markApproved: (id, orgId) => decide(id, { status: 'approved', orgId }),
        // Ο οργανισμός μόλις φτιάχτηκε, άρα δεν έχει αρχεία: δεν χρειάζεται σύνδεση με το Storage.
        deleteOrganization: (orgId) => deleteOrganization({ db, auth, files: { getFiles: async () => [[]], deleteFiles: async () => undefined } }, { orgId }).then(() => undefined),
        sendEmail,
        now: Date.now,
        newOrgId,
      },
      { uid, orgName: options['--org-name'], dryRun }
    );
    if (result.outcome === 'already-approved') {
      console.log(`\nΈχει ήδη εγκριθεί (orgId ${result.orgId}). Δεν άλλαξε τίποτα.`);
    } else if (result.outcome === 'dry-run') {
      console.log('\n--dry-run: δεν γράφεται τίποτα. Θα γίνονταν, με τη σειρά:');
      console.log(`  1. Firestore: ${result.writes[0].path} ${JSON.stringify(result.writes[0].data)}`);
      console.log(`  2. Auth: claims του ${uid} → ${JSON.stringify(result.claims)}`);
      console.log(`  3. Firestore: ${result.writes[1].path} ${JSON.stringify(result.writes[1].data)}`);
      console.log(`  4. Firestore: ${globalDocPath('signupRequests', uid)} → status approved, orgId ${result.orgId}, decidedAt, decidedBy script`);
      console.log('  5. Email «Ο οργανισμός … εγκρίθηκε» (αν είναι ρυθμισμένο)');
      console.log('\nΣτην κανονική εκτέλεση το id του οργανισμού παράγεται ξανά.');
    } else {
      console.log(`\nΕγκρίθηκε ο οργανισμός «${result.orgName}» (${result.orgId}). Ο αιτών είναι πλέον Διαχειριστής του.`);
      const warning = emailWarning(result.email);
      console.log(warning ?? `Email στάλθηκε στο ${result.email.detail}.`);
    }
  } else if (command === 'reject') {
    const result = await logic.rejectSignup(
      { getRequest, markRejected: (id, reason) => decide(id, { status: 'rejected', rejectReason: reason }), sendEmail },
      { uid, reason: options['--reason'], dryRun }
    );
    if (result.outcome === 'already-rejected') console.log('\nΈχει ήδη απορριφθεί. Δεν άλλαξε τίποτα.');
    else if (result.outcome === 'dry-run') {
      console.log(`\n--dry-run: δεν γράφεται τίποτα. Θα απορριπτόταν η αίτηση «${result.request.orgName}» (${result.request.email})${result.reason ? ` με λόγο «${result.reason}»` : ''}.`);
      console.log('Ο λογαριασμός Auth δεν διαγράφεται: ο χρήστης θα δει «Η αίτηση δεν εγκρίθηκε».');
    } else {
      console.log(`\nΑπορρίφθηκε η αίτηση «${result.request.orgName}» (${result.request.email}). Ο λογαριασμός Auth μένει, ώστε να δει τον λόγο.`);
      console.log(emailWarning(result.email) ?? `Email στάλθηκε στο ${result.email.detail}.`);
    }
  } else {
    const now = Date.now();
    const memberUids = async () => {
      const uids = new Set();
      for (const orgId of await listOrgIds(db)) {
        for (const ref of await db.collection(orgCollectionPath(orgId, 'accessCodes')).listDocuments()) uids.add(ref.id);
      }
      return uids;
    };
    const listUsers = async () => {
      const users = [];
      let pageToken;
      do {
        const page = await auth.listUsers(1000, pageToken);
        users.push(...page.users.map(toUserInfo));
        pageToken = page.pageToken;
      } while (pageToken);
      return users;
    };
    const deps = {
      listRequests,
      listUsers,
      listMemberUids: memberUids,
      listAttempts: async () =>
        (await db.collection(globalCollectionPath('signupAttempts')).get()).docs.map((snap) => ({
          id: snap.id,
          lastAt: typeof snap.get('windowStart') === 'number' ? snap.get('windowStart') : (snap.updateTime?.toMillis() ?? null),
        })),
      deleteRequest: async (id) => void (await requestRef(id).delete()),
      deleteUser: (id) => auth.deleteUser(id).catch((err) => (err?.code === 'auth/user-not-found' ? undefined : Promise.reject(err))),
      deleteAttempt: async (id) => void (await db.doc(globalDocPath('signupAttempts', id)).delete()),
    };

    // Πρώτα μόνο ανάγνωση: τι θα σβηστεί.
    const preview = await logic.runCleanup(deps, { days, now, dryRun: true });
    const { plan } = preview;
    const list = (users) => users.map((user) => `${user.uid} ${user.email ?? ''}`.trim()).join('\n    ') || '(κανένας)';
    console.log(`
Απορριφθείσες > ${days} ημερών (αίτηση + χρήστης Auth): ${plan.rejected.length}
${plan.rejected.length ? `\n${table(plan.rejected)}\n` : ''}Pending > ${days} ημερών (ΜΟΝΟ προβολή, δεν σβήνονται): ${plan.stalePending.length}
${plan.stalePending.length ? `\n${table(plan.stalePending)}\n` : ''}Ορφανοί χρήστες Auth (χωρίς orgId, χωρίς αίτηση, > 1 ώρα): ${plan.orphans.length}
    ${list(plan.orphans)}
signupAttempts > 24 ωρών: ${plan.attempts.length}`);
    if (plan.protectedRequests.length > 0) {
      console.log(`\nΠΑΡΑΛΕΙΦΘΗΚΑΝ (ο χρήστης ανήκει σε οργανισμό, δεν αγγίζεται): ${plan.protectedRequests.map((r) => r.uid).join(', ')}`);
    }
    const total = plan.rejected.length * 2 + plan.orphans.length + plan.attempts.length;
    if (dryRun || total === 0) {
      console.log(dryRun ? '\n--dry-run: δεν σβήστηκε τίποτα.' : '\nΔεν υπάρχει τίποτα για καθαρισμό.');
    } else {
      if (!target.emulator) {
        if (!process.stdin.isTTY) fail('\nΣτην παραγωγή ο καθαρισμός θέλει επιβεβαίωση από πληκτρολόγιο. Ακυρώθηκε.');
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        const typed = await rl.question('\nΟ καθαρισμός ΔΕΝ αναιρείται. Πληκτρολόγησε το id του project για επιβεβαίωση: ');
        rl.close();
        if (typed.trim() !== target.project) fail('Το id δεν ταιριάζει. Ακυρώθηκε: δεν σβήστηκε τίποτα.');
      }
      const done = await logic.runCleanup(deps, { days, now, dryRun: false });
      console.log(`\nΣβήστηκαν: ${done.deleted.requests} αιτήσεις, ${done.deleted.users} χρήστες Auth, ${done.deleted.attempts} signupAttempts.`);
      if (done.errors.length > 0) {
        console.error(`ΠΡΟΣΟΧΗ: ${done.errors.length} αποτυχίες:\n  ${done.errors.join('\n  ')}`);
        process.exit(1);
      }
    }
  }
} catch (err) {
  if (!(err instanceof ApproveError)) throw err;
  console.error(`\n${err.message}`);
  if (err.details.length > 0) console.error(`Τι έγινε:\n  ${err.details.join('\n  ')}`);
  process.exit(1);
}
process.exit(0);
