// Τα scripts διαβάζουν απευθείας αρχεία .ts, που χρειάζονται Node ≥ 22.18. Μπαίνει πρώτο import σε
// κάθε script, και τα .ts φορτώνονται μετά με dynamic import: αλλιώς το παλιό Node θα σταματούσε
// με ακατανόητο σφάλμα πριν προλάβει να τρέξει αυτός ο έλεγχος.
const MINIMUM = [22, 18];

/** Το μήνυμα λάθους για αυτή την έκδοση, ή null αν είναι εντάξει. */
export const nodeVersionError = (version) => {
  const [major, minor] = version.split('.').map(Number);
  if (major > MINIMUM[0] || (major === MINIMUM[0] && minor >= MINIMUM[1])) return null;
  return `Το script χρειάζεται Node ${MINIMUM.join('.')} ή νεότερο, και τώρα τρέχει η έκδοση ${version}. Αναβαθμίστε το Node και ξαναδοκιμάστε.`;
};

const error = nodeVersionError(process.versions.node);
if (error) {
  console.error(error);
  process.exit(1);
}
