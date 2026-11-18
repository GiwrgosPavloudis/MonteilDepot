import { useState } from 'react';
import { Eye, EyeOff, Package } from 'lucide-react';

import { useAuth } from '../context/AuthContext';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Ίδιοι έλεγχοι με τον server (functions/src/signup-logic.ts), ώστε τα λάθη να φαίνονται πριν σταλεί η αίτηση. */
const validate = (orgName: string, name: string, email: string, password: string, confirm: string): string | null => {
  const company = orgName.replace(/\s+/g, ' ').trim();
  const person = name.replace(/\s+/g, ' ').trim();
  if (company.length < 2 || company.length > 80) return 'Το όνομα της εταιρείας πρέπει να έχει από 2 έως 80 χαρακτήρες.';
  if (person.length < 2 || person.length > 60) return 'Το όνομα πρέπει να έχει από 2 έως 60 χαρακτήρες.';
  if (!EMAIL_PATTERN.test(email.trim())) return 'Εισάγετε έγκυρο email.';
  if (password.length < MIN_PASSWORD_LENGTH) return `Ο κωδικός πρέπει να έχει τουλάχιστον ${MIN_PASSWORD_LENGTH} χαρακτήρες.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Ο κωδικός πρέπει να έχει το πολύ ${MAX_PASSWORD_LENGTH} χαρακτήρες.`;
  if (password !== confirm) return 'Οι κωδικοί δεν ταιριάζουν.';
  return null;
};

export const SignupScreen: React.FC<{ onLogin: () => void }> = ({ onLogin }) => {
  const { signup, rememberMe } = useAuth();
  const [orgName, setOrgName] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(rememberMe);
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSending) return;
    const invalid = validate(orgName, name, email, password, confirm);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError('');
    setIsSending(true);
    const res = await signup({ orgName, name, email, password, remember });
    setIsSending(false);
    // Με επιτυχία το AuthContext περνά στην οθόνη αναμονής· εδώ μένουν μόνο τα σφάλματα.
    if (!res.success) {
      setPassword('');
      setConfirm('');
      setError(res.message || 'Η αίτηση δεν ολοκληρώθηκε. Δοκιμάστε ξανά.');
    }
  };

  const changed = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
    set(event.target.value);
    setError('');
  };

  const status = error || (isSending ? 'Αποστολή…' : '');
  const toggle = (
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
  );

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[320px]">
        <div className="mb-8 flex flex-col items-center">
          <div className="mb-3 grid h-9 w-9 place-items-center rounded-lg bg-fg text-canvas">
            <Package className="h-5 w-5" strokeWidth={2} />
          </div>
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">Monteil Depot</h1>
          <p className="mt-1 text-[11.5px] text-fg-3">Αίτηση για νέο οργανισμό</p>
        </div>

        <form className="panel p-5" onSubmit={handleSubmit} noValidate>
          <label className="label" htmlFor="signup-org">
            Όνομα εταιρείας
          </label>
          <input id="signup-org" type="text" autoComplete="organization" maxLength={80} value={orgName} onChange={changed(setOrgName)} className="input h-11" />

          <div className="mt-3">
            <label className="label" htmlFor="signup-name">
              Ονοματεπώνυμο
            </label>
            <input id="signup-name" type="text" autoComplete="name" maxLength={60} value={name} onChange={changed(setName)} className="input h-11" />
          </div>

          <div className="mt-3">
            <label className="label" htmlFor="signup-email">
              Email
            </label>
            <input
              id="signup-email"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="π.χ. nikos@example.com"
              value={email}
              onChange={changed(setEmail)}
              className="input h-11"
            />
          </div>

          <div className="mt-3">
            <label className="label" htmlFor="signup-password">
              Κωδικός
            </label>
            <div className="relative">
              <input
                id="signup-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                maxLength={MAX_PASSWORD_LENGTH}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={password}
                onChange={changed(setPassword)}
                className="input h-11 pr-11"
              />
              {toggle}
            </div>
            <p className="mt-1 text-[11px] text-fg-3">Τουλάχιστον {MIN_PASSWORD_LENGTH} χαρακτήρες</p>
          </div>

          <div className="mt-3">
            <label className="label" htmlFor="signup-confirm">
              Επιβεβαίωση κωδικού
            </label>
            <input
              id="signup-confirm"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
                maxLength={MAX_PASSWORD_LENGTH}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={confirm}
              onChange={changed(setConfirm)}
              className="input h-11"
            />
          </div>

          <div className="mt-2">
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[12.5px] text-fg">
              <input id="signup-remember" type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 shrink-0 accent-fg" />
              Να παραμείνω συνδεδεμένος
            </label>
            <p className="-mt-1 pl-[26px] text-[11px] leading-4 text-fg-3">Απενεργοποίησέ το σε κοινόχρηστη συσκευή</p>
          </div>

          <p
            role={error ? 'alert' : 'status'}
            className={`my-3 min-h-4 text-center text-[11px] font-medium ${error ? 'text-danger animate-shake' : 'text-fg-3'}`}
          >
            {status}
          </p>

          <button type="submit" disabled={isSending} className="btn btn-primary h-12 w-full">
            Υποβολή αίτησης
          </button>

          <button type="button" onClick={onLogin} className="btn btn-ghost mt-2 h-11 w-full text-[12px]">
            Έχω ήδη λογαριασμό
          </button>
        </form>

        <p className="mt-3 text-center text-[10.5px] text-fg-3">Η αίτηση εξετάζεται πριν δημιουργηθεί ο οργανισμός</p>
      </div>
    </div>
  );
};
