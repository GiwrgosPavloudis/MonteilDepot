// Βοηθός δοκιμών: ο πρώτος χρήστης εγγράφεται μόνος του, οι επόμενοι προστίθενται από τον Διαχειριστή.
const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const AUTH = 'http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key';
let admin = null;

const call = async (name, data, token) =>
  (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).json();

/** Επιστρέφει την απάντηση του loginWithCode για τον νέο χρήστη. */
export const provision = async (label, code) => {
  const first = await call('registerCode', { label, code });
  if (!first.error) {
    admin = { label, code };
    return first;
  }
  if (!admin) throw new Error(`provision ${label}: ${first.error.message}`);
  const login = await call('loginWithCode', admin);
  const idToken = (await (await fetch(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: login.result.token, returnSecureToken: true }) })).json()).idToken;
  const created = await call('createAccessCode', { label, code, role: 'worker' }, idToken);
  if (created.error) throw new Error(`createAccessCode ${label}: ${created.error.message}`);
  return call('loginWithCode', { label, code });
};
