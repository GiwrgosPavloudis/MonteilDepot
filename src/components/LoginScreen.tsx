import { useState } from 'react';
import { Eye, EyeOff, Package } from 'lucide-react';

import { useAuth } from '../context/AuthContext';

// Η συσκευή θυμάται το email του τελευταίου που συνδέθηκε με «Να παραμείνω συνδεδεμένος», ώστε να μένει μόνο ο κωδικός.
// Το γράφει/σβήνει το AuthContext (login, logout)· εδώ μόνο διαβάζεται. Το κλειδί είναι το παλιό (πριν γραφόταν το
// όνομα)· μόνο ό,τι μοιάζει με email χρησιμοποιείται.
const LAST_EMAIL_KEY = 'stocktracer_last_name';

const readStoredEmail = () => {
  try {
    const value = localStorage.getItem(LAST_EMAIL_KEY) || '';
    return value.includes('@') ? value : '';
  } catch {
    return '';
  }
};

// Πάντα το ίδιο μήνυμα, ώστε να μη φαίνεται ποιος έχει λογαριασμό.
const RESET_NOTICE = 'Αν υπάρχει λογαριασμός με αυτό το email, στάλθηκε σύνδεσμος επαναφοράς.';

export const LoginScreen: React.FC<{ onSignup?: () => void }> = ({ onSignup }) => {
  const { login, resetPassword, sessionNotice, rememberMe } = useAuth();
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState<string>(readStoredEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(rememberMe);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [isChecking, setIsChecking] = useState(false);

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isChecking) return;
    setError('');
    setInfo('');

    setIsChecking(true);
    const res = await login(email, password, remember);
    setIsChecking(false);
    if (!res.success) {
      // Ο κωδικός δεν μένει στη φόρμα μετά από αποτυχία.
      setPassword('');
      setError(res.message || 'Λάθος στοιχεία.');
    }
  };

  const handleReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isChecking) return;
    setError('');
    setInfo('');

    setIsChecking(true);
    const res = await resetPassword(email);
    setIsChecking(false);
    if (res.success) setInfo(RESET_NOTICE);
    else setError(res.message || 'Η αποστολή απέτυχε. Δοκιμάστε ξανά.');
  };

  const switchMode = (next: 'login' | 'reset') => {
    setMode(next);
    setError('');
    setInfo('');
    setPassword('');
    setShowPassword(false);
  };

  const status = error || info || (isChecking ? (mode === 'login' ? 'Έλεγχος…' : 'Αποστολή…') : '');

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[320px]">
        {/* Brand */}
        <div className="mb-8 flex flex-col items-center">
          <div className="mb-3 grid h-9 w-9 place-items-center rounded-lg bg-fg text-canvas">
            <Package className="h-5 w-5" strokeWidth={2} />
          </div>
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">Monteil Depot</h1>
          <p className="mt-1 text-[11.5px] text-fg-3">Πρόσβαση αποθήκης</p>
        </div>

        {sessionNotice && (
          <p role="status" data-session-notice className="panel mb-3 px-3 py-2.5 text-center text-[12.5px] font-medium text-fg">
            {sessionNotice}
          </p>
        )}

        <form className="panel p-5" onSubmit={mode === 'login' ? handleLogin : handleReset} noValidate>
          <label className="label" htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="π.χ. nikos@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError('');
              setInfo('');
            }}
            className="input h-11"
          />

          {mode === 'login' && (
            <div className="mt-3">
              <label className="label" htmlFor="login-password">
                Κωδικός
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError('');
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
            </div>
          )}

          {mode === 'login' && (
            <div className="mt-2">
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[12.5px] text-fg">
                <input
                  id="login-remember"
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-fg"
                />
                Να παραμείνω συνδεδεμένος
              </label>
              <p className="-mt-1 pl-[26px] text-[11px] leading-4 text-fg-3">Απενεργοποίησέ το σε κοινόχρηστη συσκευή</p>
            </div>
          )}

          <p
            role={error ? 'alert' : 'status'}
            className={`my-3 min-h-4 text-center text-[11px] font-medium ${
              error ? 'text-danger animate-shake' : info ? 'text-fg-2' : 'text-fg-3'
            }`}
          >
            {status}
          </p>

          <button type="submit" disabled={isChecking} className="btn btn-primary h-12 w-full">
            {mode === 'login' ? 'Σύνδεση' : 'Αποστολή συνδέσμου'}
          </button>

          <button
            type="button"
            onClick={() => switchMode(mode === 'login' ? 'reset' : 'login')}
            className="btn btn-ghost mt-2 h-11 w-full text-[12px]"
          >
            {mode === 'login' ? 'Ξέχασα τον κωδικό μου' : 'Πίσω στη σύνδεση'}
          </button>

          {mode === 'login' && onSignup && (
            <button type="button" onClick={onSignup} className="btn btn-ghost mt-1 h-11 w-full text-[12px]">
              Νέος οργανισμός; Δημιουργία λογαριασμού
            </button>
          )}
        </form>

        <p className="mt-3 text-center text-[12px] leading-5 text-fg-2">
          Δεν έχεις λογαριασμό; Ζήτησε από τον Διαχειριστή να σε προσθέσει.
        </p>

        <p className="mt-2 text-center text-[10.5px] text-fg-3">
          Εξουσιοδοτημένο προσωπικό μόνο
        </p>
      </div>
    </div>
  );
};
