import React from 'react';
import { AuthProvider } from './context/AuthContext';
import { StockProvider } from './context/StockContext';
import { JobsProvider } from './context/JobsContext';
import { MainContent } from './components/MainContent';
import { AuthActionScreen } from './components/AuthActionScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { firebaseReady } from './lib/firebase';

/** Η εφαρμογή χρειάζεται πάντα Firebase: τοπικά τρέχει με τους emulators. */
const FirebaseMissing: React.FC = () => (
  <main className="grid min-h-screen place-items-center bg-canvas px-4">
    <section role="alert" data-firebase-missing className="panel max-w-sm space-y-2 p-4">
      <h1 className="text-[14px] font-semibold text-fg">Λείπουν οι ρυθμίσεις Firebase</h1>
      <p className="text-[12.5px] leading-5 text-fg-2">
        Για τοπική χρήση άνοιξε την εφαρμογή με το «Εκκίνηση Monteil Depot.cmd». Για την παραγωγή φτιάξε το αρχείο
        .env, όπως γράφει το README.
      </p>
    </section>
  </main>
);

export const App: React.FC = () => {
  // Το ErrorBoundary τυλίγει τα πάντα: σφάλμα σε provider ή στην οθόνη συνδέσμων δεν αφήνει λευκή οθόνη.
  // Σύνδεσμοι email του Firebase Auth: μόνο η δική μας σελίδα, χωρίς providers (καμία συνεδρία, κανένας listener).
  if (window.location.pathname === '/auth/action') {
    return (
      <ErrorBoundary>
        <AuthActionScreen />
      </ErrorBoundary>
    );
  }
  if (!firebaseReady) return <FirebaseMissing />;
  return (
    <ErrorBoundary>
      <AuthProvider>
        <StockProvider>
          <JobsProvider>
            <MainContent />
          </JobsProvider>
        </StockProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
};

export default App;
