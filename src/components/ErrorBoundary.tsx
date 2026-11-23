import React from 'react';

interface ErrorBoundaryState {
  failed: boolean;
  detail: string;
}

/**
 * Καθαρίζει ό,τι μπορεί να κρατά κολλημένη μια χαλασμένη έκδοση: service workers και caches του browser.
 * ΔΕΝ αγγίζει localStorage ή IndexedDB (Firestore, φωτογραφίες εργασιών), ώστε να μη χαθούν δεδομένα που δεν έχουν σταλεί.
 */
const clearAndReload = async () => {
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
  } catch {
    // συνεχίζουμε με τα caches
  }
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    // συνεχίζουμε με την επαναφόρτωση
  }
  window.location.reload();
};

const describe = (error: unknown): string => {
  const name = error instanceof Error ? error.name : 'Error';
  const message = error instanceof Error ? error.message : String(error);
  return `${name}: ${message}`.slice(0, 300);
};

/**
 * Γενικό μήνυμα αντί για λευκή οθόνη. Τυλίγει ΟΛΗ την εφαρμογή (και τους providers), άρα δεν διαβάζει κανένα context ή
 * Firebase. Δείχνει μόνο το όνομα και το μήνυμα του σφάλματος, ποτέ stack trace.
 */
export class ErrorBoundary extends React.Component<React.PropsWithChildren, ErrorBoundaryState> {
  state: ErrorBoundaryState = { failed: false, detail: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { failed: true, detail: describe(error) };
  }

  componentDidCatch(error: Error) {
    console.error('Σφάλμα εφαρμογής:', error.name);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="grid min-h-screen place-items-center bg-canvas px-4">
        <section role="alert" className="panel max-w-sm space-y-3 p-4">
          <h1 className="text-[14px] font-semibold text-fg">Κάτι πήγε στραβά</h1>
          <p className="text-[12.5px] leading-5 text-fg-2">
            Η εφαρμογή αντιμετώπισε ένα απρόσμενο πρόβλημα. Οι αναφορές σας που έχουν σταλεί δεν χάθηκαν. Αν δεν ανοίγει, δοκίμασε
            «Καθαρισμός και επαναφόρτωση» (δεν σβήνει δεδομένα που περιμένουν να σταλούν).
          </p>
          {this.state.detail && <p className="break-words text-[10.5px] leading-4 text-fg-3">{this.state.detail}</p>}
          <button type="button" className="btn btn-primary h-12 w-full" onClick={() => void clearAndReload()}>
            Καθαρισμός και επαναφόρτωση
          </button>
        </section>
      </main>
    );
  }
}
