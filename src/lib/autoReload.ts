/**
 * Αυτόματη επαναφόρτωση όταν η συσκευή κρατά παλιά έκδοση: (1) νέος service worker αναλαμβάνει τη σελίδα, (2) αποτυγχάνει η
 * φόρτωση chunk ή δυναμικού import (`vite:preloadError`, π.χ. παλιό hash που δεν υπάρχει πια).
 * Προστασία από βρόχο: μία επαναφόρτωση ανά RELOAD_COOLDOWN_MS, με σημαία στο sessionStorage. Χωρίς sessionStorage
 * (ιδιωτικό παράθυρο κ.λπ.) η σημαία μένει στη μνήμη, που αρκεί γιατί το reload την μηδενίζει, άρα εκεί δεν γίνεται reload.
 */
const RELOAD_FLAG = 'stocktracer_auto_reload_at';
const RELOAD_COOLDOWN_MS = 60_000;

/** true αν έγινε reload· false αν έγινε πρόσφατα ήδη ένα (βρόχος) ή δεν μπορούμε να το θυμηθούμε. */
const reloadOnce = (): boolean => {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_FLAG));
    if (last && Date.now() - last < RELOAD_COOLDOWN_MS) return false;
    sessionStorage.setItem(RELOAD_FLAG, String(Date.now()));
  } catch {
    // Χωρίς sessionStorage δεν μπορούμε να αποκλείσουμε βρόχο: καμία αυτόματη επαναφόρτωση.
    return false;
  }
  window.location.reload();
  return true;
};

export const setupAutoReload = () => {
  // Αποτυχία chunk: αλλιώς το import απορρίπτεται και η οθόνη μένει χωρίς το κομμάτι της εφαρμογής.
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce()) event.preventDefault();
  });

  if (!('serviceWorker' in navigator)) return;
  // Η πρώτη εγκατάσταση (χωρίς προηγούμενο controller) δεν είναι «νέα έκδοση»: δεν χρειάζεται reload.
  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    reloadOnce();
  });
};
