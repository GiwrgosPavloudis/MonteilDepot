import React from 'react';

interface ErrorBoundaryState {
  failed: boolean;
}

/** Γενικό μήνυμα αντί για λευκή οθόνη. Ο χρήστης δεν βλέπει ποτέ stack trace· το σφάλμα πάει μόνο στην κονσόλα. */
export class ErrorBoundary extends React.Component<React.PropsWithChildren, ErrorBoundaryState> {
  state: ErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true };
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
            Η εφαρμογή αντιμετώπισε ένα απρόσμενο πρόβλημα. Οι αναφορές σου που έχουν σταλεί δεν χάθηκαν. Δοκίμασε να την
            ανοίξεις ξανά.
          </p>
          <button type="button" className="btn btn-primary h-11 w-full" onClick={() => window.location.reload()}>
            Επαναφόρτωση
          </button>
        </section>
      </main>
    );
  }
}
