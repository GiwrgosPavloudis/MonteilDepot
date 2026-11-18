// Ο ΕΝΑΣ κοινός βοηθός σύνδεσης των σεναρίων: χρήστες με email + κωδικό, όπως στην πραγματική εφαρμογή.
//
//  - `provision(label, code)`: φέρνει τον χρήστη στον οργανισμό των σεναρίων (ORG_ID). Ο πρώτος που θα ζητηθεί
//    όταν ο οργανισμός δεν υπάρχει γίνεται ο Διαχειριστής του (με τη λογική του script create-organization). Οι
//    επόμενοι φτιάχνονται από τον Διαχειριστή «Διαχειριστής» με την callable `createAccessCode`. Αν υπάρχουν ήδη,
//    απλώς συνδέονται. Επιστρέφει συνεδρία: { label, email, password, token, uid, refreshToken }.
//  - `signInWithPassword(email, password)`: το endpoint accounts:signInWithPassword του Auth emulator.
//  - `fillLogin(page, label, code)`: γεμίζει τη φόρμα Email/Κωδικός της LoginScreen και πατά «Σύνδεση».
//
// Τα email και οι κωδικοί βγαίνουν από το όνομα και το «code» που ήδη χρησιμοποιούν τα σενάρια (π.χ. 'Μαρία', '1111'):
// ο κωδικός είναι `e2e-<code>-pw` (οι κωδικοί των χρηστών θέλουν τουλάχιστον 8 χαρακτήρες).
import { DB, ORG_ID } from '../paths.mjs';
import { newOrganization } from '../orgs.mjs';

export const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
export const AUTH_HOST = 'http://127.0.0.1:9199';
const IDENTITY = `${AUTH_HOST}/identitytoolkit.googleapis.com/v1`;
const OWNER = { Authorization: 'Bearer owner' };

/** Ο Διαχειριστής που φτιάχνει τους υπόλοιπους. */
export const ADMIN = { label: 'Διαχειριστής', code: '9999' };

export const emailFor = (label) => `u${Buffer.from(label, 'utf8').toString('hex')}@e2e.test`;
export const passwordFor = (code) => `E2e-${code}-pw!`;

export const decodeToken = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());

/** Κλήση callable (HTTP). Με `token`, ως συνδεδεμένος χρήστης. Επιστρέφει την ωμή απάντηση { result } ή { error }. */
export const call = async (name, data, token) =>
  (
    await fetch(`${FN}/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ data }),
    })
  ).json();

/** accounts:signInWithPassword. Επιστρέφει την ωμή απάντηση (idToken, refreshToken, localId ή error). */
export const signInWithPassword = async (email, password) =>
  (
    await fetch(`${IDENTITY}/accounts:signInWithPassword?key=demo-api-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    })
  ).json();

const toSession = (label, code, response) => ({
  label,
  code,
  email: emailFor(label),
  password: passwordFor(code),
  token: response.idToken,
  idToken: response.idToken,
  refreshToken: response.refreshToken,
  uid: response.localId,
});

/** Συνδέεται ως χρήστης που υπάρχει ήδη. Πετά σφάλμα αν δεν υπάρχει ή ο κωδικός είναι λάθος. */
export const signIn = async (label, code) => {
  const response = await signInWithPassword(emailFor(label), passwordFor(code));
  if (!response.idToken) throw new Error(`Σύνδεση ${label}: ${response.error?.message ?? JSON.stringify(response)}`);
  return toSession(label, code, response);
};

/** Σβήνει όλους τους λογαριασμούς του Auth emulator (μαζί με το άδειασμα της βάσης). */
export const clearAuth = () => fetch(`${AUTH_HOST}/emulator/v1/projects/demo-stocktracer/accounts`, { method: 'DELETE' });

const orgExists = async () => (await fetch(`${DB}/organizations/${ORG_ID}`, { headers: OWNER })).status === 200;

/** Ο χρήστης (label, code) του οργανισμού των σεναρίων: τον φτιάχνει αν λείπει, και τον συνδέει. */
export const provision = async (label, code, { role = 'worker' } = {}) => {
  if (!(await orgExists())) {
    // Χωρίς οργανισμό δεν πρέπει να έχουν μείνει λογαριασμοί από παλιότερο σενάριο (το ίδιο email θα χτυπούσε).
    await clearAuth();
    await newOrganization('Δοκιμή', label, { orgId: ORG_ID, adminEmail: emailFor(label), adminPassword: passwordFor(code) });
    return signIn(label, code);
  }

  const existing = await signInWithPassword(emailFor(label), passwordFor(code));
  if (existing.idToken) return toSession(label, code, existing);

  const admin = await signIn(ADMIN.label, ADMIN.code);
  const created = await call(
    'createAccessCode',
    { label, email: emailFor(label), password: passwordFor(code), role },
    admin.token
  );
  if (created.error) throw new Error(`createAccessCode ${label}: ${created.error.message}`);
  return signIn(label, code);
};

/** Γεμίζει τη φόρμα σύνδεσης (Email + Κωδικός) και πατά «Σύνδεση». Η σελίδα πρέπει να είναι ήδη στην εφαρμογή. */
export const fillLogin = async (page, label, code) => {
  await page.locator('#login-email').waitFor();
  await page.locator('#login-email').fill(emailFor(label));
  await page.locator('#login-password').fill(passwordFor(code));
  await page.getByRole('button', { name: 'Σύνδεση', exact: true }).click();
};
