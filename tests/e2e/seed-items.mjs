// Δοκιμαστικά είδη στον emulator (μόνο τοπικά) για έλεγχο διάταξης σε στενή οθόνη.
import { FS } from './paths.mjs';
const base = FS;
const items = [
  ['Απολυμαντικό με υπεροξείδιο του υδρογόνου για επιφάνειες νοσοκομείων', 'Απολυμαντικά', 'Ράφι Α1 — πάνω ράφι, δεξιά πλευρά'],
  ['Μηχανή πλυσίματος-στεγνώματος δαπέδων', 'Μηχανήματα', 'Αποθήκη υπογείου'],
  ['Γάντια νιτριλίου μίας χρήσης', 'Γάντια και μέσα ατομικής προστασίας', 'Ράφι Β2'],
  ['Χαρτί υγείας', 'Χαρτικά και αναλώσιμα χώρων υγιεινής', 'Ράφι Γ'],
  ['Σφουγγαρίστρα με κρόσσι', 'Σκούπες και σφουγγαρίστρες', 'Γωνία εισόδου'],
  ['Υγρό τζαμιών', 'Υγρά και απορρυπαντικά καθαρισμού', 'Ράφι Α2'],
  ['Σακούλες ανακύκλωσης', 'Σακούλες και διαχείριση απορριμμάτων', 'Ράφι Δ'],
  ['Κουβάς με στίφτη', 'Σκούπες και σφουγγαρίστρες', 'Γωνία εισόδου'],
  ['Κρεμοσάπουνο', 'Χαρτικά και αναλώσιμα χώρων υγιεινής', 'Ράφι Γ'],
  ['Αλατοκαθαριστικό (όξινο)', 'Υγρά και απορρυπαντικά καθαρισμού', 'Ράφι Α2'],
];
const str = (v) => ({ stringValue: v });
// Ρεαλιστικές ποσότητες [υπάρχουν, ελάχιστο], για να φαίνονται σωστά ο αριθμός και η μπάρα στο Απόθεμα.
const QUANTITIES = [[12, 6], [4, 8], [30, 10], [18, 6], [2, 5], [9, 12], [24, 8], [7, 10], [15, 5], [3, 6]];
for (const [i, [name, category, location]] of items.entries()) {
  const id = `ui-${i}`;
  await fetch(`${base}/items/${id}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
  const res = await fetch(`${base}/items?documentId=${id}`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        name: str(name), category: str(category), location: str(location), unit: str('τεμ.'),
        kind: str(category === 'Μηχανήματα' ? 'machine' : 'consumable'),
        status: str('none'), quantity: { integerValue: String(QUANTITIES[i % QUANTITIES.length][0]) }, minQuantity: { integerValue: String(QUANTITIES[i % QUANTITIES.length][1]) },
        updatedBy: str('Διαχειριστής'),
      },
    }),
  });
  if (!res.ok) throw new Error(`${id}: ${res.status} ${await res.text()}`);
}
console.log(`${items.length} είδη`);
