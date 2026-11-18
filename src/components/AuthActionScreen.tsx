import { useEffect, useState } from 'react';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { Check, Eye, EyeOff, Loader2, Package, TriangleAlert } from 'lucide-react';

import { auth, firebaseReady } from '../lib/firebase';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

const ERROR_MESSAGES: Record<string, string> = {
  'auth/expired-action-code': 'Ο σύνδεσμος έληξε. Ζήτησε νέο από την οθόνη σύνδεσης.',
  'auth/invalid-action-code': 'Ο σύνδεσμος δεν είναι έγκυρος ή έχει ήδη χρησιμοποιηθεί.',
  'auth/weak-password': 'Ο κωδικός είναι πολύ αδύναμος.',
  'auth/user-disabled': 'Ο λογαριασμός δεν είναι διαθέσιμος.',
  'auth/user-not-found': 'Ο λογαριασμός δεν είναι διαθέσιμος.',
  'auth/network-request-failed': 'Δεν υπάρχει σύνδεση στο internet.',
};

const errorMessage = (error: unknown) => {
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
  return ERROR_MESSAGES[code] ?? 'Κάτι πήγε στραβά. Δοκίμασε ξανά.';
};

const goHome = () => window.location.assign('/');

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
    <div className="w-full max-w-[320px]">
      <div className="mb-8 flex flex-col items-center">
        <div className="mb-3 grid h-9 w-9 place-items-center rounded-lg bg-fg text-canvas">
          <Package className="h-5 w-5" strokeWidth={2} />
        </div>
        <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">Monteil Depot</h1>
        <p className="mt-1 text-[11.5px] text-fg-3">Πρόσβαση αποθήκης</p>
      </div>
      {children}
    </div>
  </div>
);

const Problem: React.FC<{ title: string; message?: string }> = ({ title, message }) => (
  <section className="panel p-5 text-center">
    <TriangleAlert className="mx-auto mb-2 h-5 w-5 text-warn" />
    <h2 className="text-[13px] font-semibold text-fg">{title}</h2>
    {message && (
      <p role="alert" className="mt-2 text-[12.5px] leading-5 text-fg-2">
        {message}
      </p>
    )}
    <button type="button" onClick={goHome} className="btn btn-primary mt-4 h-12 w-full">
      Πίσω στη σύνδεση
    </button>
  </section>
);

type Phase = 'checking' | 'ready' | 'done' | 'invalid';

export const AuthActionScreen: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  const oobCode = params.get('oobCode') || '';
  const supported = mode === 'resetPassword' && oobCode !== '';

  const [phase, setPhase] = useState<Phase>('checking');
  const [email, setEmail] = useState('');
  const [linkError, setLinkError] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!firebaseReady || !supported) return;
    let cancelled = false;
    verifyPasswordResetCode(auth, oobCode)
      .then((address) => {
        if (cancelled) return;
        setEmail(address);
        setPhase('ready');
      })
      .catch((error) => {
        if (cancelled) return;
        setLinkError(errorMessage(error));
        setPhase('invalid');
      });
    return () => {
      cancelled = true;
    };
  }, [oobCode, supported]);

  if (!firebaseReady) {
    return (
      <Shell>
        <Problem title="Μη διαθέσιμο" message="Μη διαθέσιμο σε τοπική λειτουργία." />
      </Shell>
    );
  }
  if (!supported) {
    return (
      <Shell>
        <Problem title="Μη έγκυρος σύνδεσμος" />
      </Shell>
    );
  }
  if (phase === 'checking') {
    return (
      <Shell>
        <section role="status" className="panel flex items-center justify-center gap-2 p-5 text-[12.5px] text-fg-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Έλεγχος συνδέσμου…
        </section>
      </Shell>
    );
  }
  if (phase === 'invalid') {
    return (
      <Shell>
        <Problem title="Ο σύνδεσμος δεν ισχύει" message={linkError} />
      </Shell>
    );
  }
  if (phase === 'done') {
    return (
      <Shell>
        <section className="panel p-5 text-center">
          <Check className="mx-auto mb-2 h-5 w-5 text-ok" />
          <p role="status" className="text-[13px] font-medium text-fg">
            Ο κωδικός άλλαξε. Μπορείς να συνδεθείς.
          </p>
          <button type="button" onClick={goHome} className="btn btn-primary mt-4 h-12 w-full">
            Σύνδεση
          </button>
        </section>
      </Shell>
    );
  }

  const tooShort = password.length > 0 && password.length < MIN_PASSWORD_LENGTH;
  const mismatch = confirm.length > 0 && password !== confirm;
  const valid = password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH && password === confirm;
  const hint = saveError
    ? saveError
    : tooShort
      ? `Τουλάχιστον ${MIN_PASSWORD_LENGTH} χαρακτήρες (τώρα ${password.length}).`
      : mismatch
        ? 'Οι κωδικοί δεν ταιριάζουν.'
        : valid
          ? 'Εντάξει.'
          : `Τουλάχιστον ${MIN_PASSWORD_LENGTH} χαρακτήρες.`;
  const hintTone = saveError || tooShort || mismatch ? 'text-danger' : valid ? 'text-ok' : 'text-fg-3';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await confirmPasswordReset(auth, oobCode, password);
      setPhase('done');
    } catch (error) {
      const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
      const message = errorMessage(error);
      // Σφάλμα του ίδιου του συνδέσμου: δεν αξίζει νέα προσπάθεια.
      if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
        setLinkError(message);
        setPhase('invalid');
      } else {
        setSaveError(message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Shell>
      <form className="panel p-5" onSubmit={handleSubmit} noValidate>
        <h2 className="text-[13px] font-semibold text-fg">Νέος κωδικός</h2>
        <p className="mb-4 mt-1 break-all text-[12px] text-fg-2">για {email}</p>

        <label className="label" htmlFor="new-password">
          Νέος κωδικός
        </label>
        <div className="relative">
          <input
            id="new-password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            maxLength={MAX_PASSWORD_LENGTH}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setSaveError('');
            }}
            className="input h-11 pr-11"
          />
          <button
            type="button"
            onClick={() => setShowPassword((shown) => !shown)}
            className="absolute right-0 top-0 grid h-11 w-11 place-items-center text-fg-3 transition-colors hover:text-fg"
            title={showPassword ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'}
            aria-label={showPassword ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        <label className="label mt-3" htmlFor="confirm-password">
          Επιβεβαίωση κωδικού
        </label>
        <input
          id="confirm-password"
          type={showPassword ? 'text' : 'password'}
          autoComplete="new-password"
            maxLength={MAX_PASSWORD_LENGTH}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            setSaveError('');
          }}
          className="input h-11"
        />

        <p
          role={saveError ? 'alert' : 'status'}
          className={`my-3 min-h-4 text-center text-[11px] font-medium ${hintTone}`}
        >
          {hint}
        </p>

        <button type="submit" disabled={!valid || saving} className="btn btn-primary h-12 w-full">
          {saving ? 'Αποθήκευση…' : 'Αποθήκευση κωδικού'}
        </button>
        <button type="button" onClick={goHome} className="btn btn-ghost mt-2 h-11 w-full text-[12px]">
          Πίσω στη σύνδεση
        </button>
      </form>
    </Shell>
  );
};
