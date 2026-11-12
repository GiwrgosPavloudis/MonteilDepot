// Βοηθός δοκιμών: ο οργανισμός των σεναρίων δημιουργείται με τον πρώτο χρήστη ως Διαχειριστή (orgs.mjs, ίδια
// λογική με το script), και οι επόμενοι προστίθενται από εκείνον.
import { DB, ORG_CODE, ORG_ID } from './paths.mjs';
import { newOrganization } from './orgs.mjs';

const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner' };
const AUTH = 'http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key';
let admin = null;

const call = async (name, data, token) =>
  (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).json();

const orgExists = async () => (await fetch(`${DB}/organizations/${ORG_ID}`, { headers: OWNER })).status === 200;

/** Επιστρέφει την απάντηση του loginWithCode για τον νέο χρήστη. */
export const provision = async (label, code) => {
  if (!(await orgExists())) {
    await newOrganization('Δοκιμή', label, { orgId: ORG_ID, orgCode: ORG_CODE, pin: code });
    admin = { orgCode: ORG_CODE, label, code };
    return call('loginWithCode', admin);
  }
  if (!admin) throw new Error(`provision ${label}: ο οργανισμός υπάρχει ήδη, χωρίς γνωστό Διαχειριστή σε αυτό το σενάριο`);
  const login = await call('loginWithCode', admin);
  const idToken = (await (await fetch(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: login.result.token, returnSecureToken: true }) })).json()).idToken;
  const created = await call('createAccessCode', { label, code, role: 'worker' }, idToken);
  if (created.error) throw new Error(`createAccessCode ${label}: ${created.error.message}`);
  return call('loginWithCode', { orgCode: ORG_CODE, label, code });
};
