// Βοηθός δοκιμών: ο πρώτος χρήστης εγγράφεται μόνος του, οι επόμενοι προστίθενται από τον Διαχειριστή.
import { FS, ORG_CODE, ORG_ID } from './paths.mjs';

const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const AUTH = 'http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key';
let admin = null;

const call = async (name, data, token) =>
  (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).json();

/** Ο οργανισμός των σεναρίων: χρειάζεται ξανά μετά από κάθε άδειασμα της βάσης. */
export const ensureOrg = async () => {
  const put = (p, fields) => fetch(`${FS}/${p}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  await put(`organizations/${ORG_ID}`, { name: { stringValue: 'Δοκιμή' }, code: { stringValue: ORG_CODE }, active: { booleanValue: true } });
  await put(`orgCodes/${encodeURIComponent(ORG_CODE)}`, { orgId: { stringValue: ORG_ID } });
};

/** Επιστρέφει την απάντηση του loginWithCode για τον νέο χρήστη. */
export const provision = async (label, code) => {
  await ensureOrg();
  const first = await call('registerCode', { orgCode: ORG_CODE, label, code });
  if (!first.error) {
    admin = { orgCode: ORG_CODE, label, code };
    return first;
  }
  if (!admin) throw new Error(`provision ${label}: ${first.error.message}`);
  const login = await call('loginWithCode', admin);
  const idToken = (await (await fetch(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: login.result.token, returnSecureToken: true }) })).json()).idToken;
  const created = await call('createAccessCode', { label, code, role: 'worker' }, idToken);
  if (created.error) throw new Error(`createAccessCode ${label}: ${created.error.message}`);
  return call('loginWithCode', { orgCode: ORG_CODE, label, code });
};
