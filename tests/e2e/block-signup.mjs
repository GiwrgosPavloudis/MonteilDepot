// Blocking function beforeUserCreated: δημιουργία χρήστη από client (accounts:signUp, με email ή ανώνυμα) αποτυγχάνει·
// οι λογαριασμοί του Admin SDK (requestSignup, createAccessCode) δουλεύουν κανονικά.
// Αν ο Auth emulator δεν εκτελεί blocking functions, το σενάριο το γράφει καθαρά και αποτυγχάνει στον πρώτο έλεγχο
// (η λογική καλύπτεται και από tests/block-signup.test.ts).
import { writeFile } from 'node:fs/promises';
import { newOrganization } from './orgs.mjs';
import { DB } from './paths.mjs';
import { AUTH_HOST, call, passwordFor, signInWithPassword } from './helpers/auth.mjs';

const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const IDENTITY = `${AUTH_HOST}/identitytoolkit.googleapis.com/v1`;
const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const save = () =>
  writeFile(new URL('./.output/block-signup.txt', import.meta.url), `${results.join('\n')}\n\n${results.filter((r) => !r.startsWith('—')).length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => {
  results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`);
  failures += 1;
  await save();
  process.exit(1);
};
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const rand = () => Math.random().toString(36).slice(2, 8);
const PASSWORD = passwordFor('block');
const signUp = async (body) => (await fetch(`${IDENTITY}/accounts:signUp?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
const clearAttempts = async () => {
  const listed = await (await fetch(`${DB}/signupAttempts?pageSize=100`, { headers: OWNER })).json();
  for (const doc of listed.documents ?? []) await fetch(`http://127.0.0.1:8180/v1/${doc.name}`, { method: 'DELETE', headers: OWNER });
};
await clearAttempts();

const email = `client-${rand()}@e2e.test`;
const viaEmail = await signUp({ email, password: PASSWORD, returnSecureToken: true });
check('accounts:signUp με email/κωδικό αποτυγχάνει', !viaEmail.idToken && Boolean(viaEmail.error), JSON.stringify(viaEmail.error ?? viaEmail).slice(0, 200));
check('Το μήνυμα είναι της blocking function', JSON.stringify(viaEmail).includes('Η εγγραφή γίνεται μόνο μέσω αίτησης') || viaEmail.error?.message?.includes('BLOCKING_FUNCTION_ERROR_RESPONSE'), viaEmail.error?.message ?? '');
check('Ο λογαριασμός δεν δημιουργήθηκε', !(await signInWithPassword(email, PASSWORD)).idToken);

const anon = await signUp({ returnSecureToken: true });
// ΠΕΡΙΟΡΙΣΜΟΣ EMULATOR: ο Auth emulator δεν καλεί τη blocking function στο ανώνυμο signUp (το κάνει για email). Στην
// παραγωγή η beforeUserCreated τρέχει σε κάθε δημιουργία από client, και το ανώνυμο ΔΕΝ είναι ενεργό ως τρόπος
// σύνδεσης (μόνο Email/Password, βλ. README). Εδώ καταγράφεται χωρίς να μετρά ως αποτυχία.
results.push(`— Σημείωση: ανώνυμο accounts:signUp στον emulator ${anon.idToken ? 'ΠΕΡΝΑ (περιορισμός emulator, δεν εκτελεί τη blocking function)' : 'απορρίφθηκε'}`);

const request = { orgName: 'Εταιρεία Δοκιμής', name: 'Νέος Χρήστης', email: `req-${rand()}@e2e.test`, password: PASSWORD };
const signup = await call('requestSignup', request);
check('requestSignup δουλεύει', signup.result?.ok === true, JSON.stringify(signup));
check('Ο λογαριασμός της αίτησης συνδέεται', Boolean((await signInWithPassword(request.email, request.password)).idToken));

const adminEmail = `admin-${rand()}@e2e.test`;
await newOrganization('Οργανισμός Block', 'Διαχειριστής', { orgId: 'org-block', adminEmail, adminPassword: PASSWORD });
const admin = { token: (await signInWithPassword(adminEmail, PASSWORD)).idToken };
const member = { label: 'Εργάτης', email: `w-${rand()}@e2e.test`, password: PASSWORD, role: 'worker' };
const created = await call('createAccessCode', member, admin.token);
check('createAccessCode δουλεύει', !created.error, JSON.stringify(created).slice(0, 200));
check('Ο χρήστης του createAccessCode συνδέεται', Boolean((await signInWithPassword(member.email, member.password)).idToken));

await clearAttempts();
await save();
process.exit(failures === 0 ? 0 : 1);
