import { useState } from 'react';
import { Delete, Package } from 'lucide-react';

import { CODE_LENGTH, useAuth } from '../context/AuthContext';

// Η συσκευή θυμάται ποιος συνδέθηκε τελευταίος, ώστε να μένει μόνο ο κωδικός.
const LAST_NAME_KEY = 'stocktracer_last_name';
const LAST_ORG_KEY = 'stocktracer_last_org';

const readStored = (key: string) => {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
};

export const LoginScreen: React.FC<{ onRegister: () => void }> = ({ onRegister }) => {
  const { loginWithCode, canRegister, sessionNotice } = useAuth();
  const [savedOrg, setSavedOrg] = useState<string>(() => readStored(LAST_ORG_KEY));
  const [orgCode, setOrgCode] = useState<string>(savedOrg);
  const [name, setName] = useState<string>(() => readStored(LAST_NAME_KEY));
  const [pin, setPin] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [isChecking, setIsChecking] = useState<boolean>(false);

  const handleDigit = async (digit: string) => {
    if (isChecking || pin.length >= CODE_LENGTH) return;

    const newPin = pin + digit;
    setPin(newPin);
    setError('');

    if (newPin.length === CODE_LENGTH) {
      if (!orgCode.trim()) {
        setError('Εισάγετε πρώτα τον κωδικό οργανισμού.');
        setPin('');
        return;
      }
      if (!name.trim()) {
        setError('Εισάγετε πρώτα το όνομά σας.');
        setPin('');
        return;
      }

      setIsChecking(true);
      const res = await loginWithCode(orgCode, name, newPin);
      setIsChecking(false);
      // Πάντα άδειο μετά την απάντηση: μια συνεδρία που απορρίφθηκε (π.χ. «Συνδέσου ξανά») γυρίζει
      // σε αυτή την ίδια οθόνη, και με γεμάτο κωδικό το πληκτρολόγιο δεν θα δεχόταν ψηφία.
      setPin('');
      if (res.success) {
        try {
          localStorage.setItem(LAST_NAME_KEY, name.trim());
          localStorage.setItem(LAST_ORG_KEY, orgCode.trim());
        } catch {
          // storage unavailable — απλώς δεν θυμόμαστε το όνομα
        }
      } else {
        setError(res.message || 'Λάθος στοιχεία.');
      }
    }
  };

  const handleBackspace = () => {
    setPin((prev) => prev.slice(0, -1));
    setError('');
  };

  const handleClear = () => {
    setPin('');
    setError('');
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[320px]">
        {/* Brand */}
        <div className="mb-8 flex flex-col items-center">
          <div className="mb-3 grid h-9 w-9 place-items-center rounded-lg bg-fg text-canvas">
            <Package className="h-5 w-5" strokeWidth={2} />
          </div>
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">StockTracer</h1>
          <p className="mt-1 text-[11.5px] text-fg-3">Πρόσβαση αποθήκης</p>
        </div>

        {sessionNotice && (
          <p role="status" data-session-notice className="panel mb-3 px-3 py-2.5 text-center text-[12.5px] font-medium text-fg">
            {sessionNotice}
          </p>
        )}

        <div className="panel p-5">
          {savedOrg ? (
            <div data-org-remembered className="mb-3 flex items-center justify-between gap-2">
              <span className="min-w-0 text-[12px] text-fg-2">
                Οργανισμός: <span className="break-words font-medium text-fg">{savedOrg}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setSavedOrg('');
                  setOrgCode('');
                  setError('');
                }}
                className="btn btn-ghost h-11 shrink-0 px-2 text-[12px]"
              >
                Άλλαξε οργανισμό
              </button>
            </div>
          ) : (
            <div className="mb-3">
              <label className="label" htmlFor="login-org">
                Κωδικός οργανισμού
              </label>
              <input
                id="login-org"
                type="text"
                autoComplete="organization"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="π.χ. katharotita-7k2m"
                value={orgCode}
                onChange={(e) => {
                  setOrgCode(e.target.value);
                  setError('');
                }}
                className="input h-11"
              />
            </div>
          )}

          <label className="label" htmlFor="login-name">
            Όνομα
          </label>
          <input
            id="login-name"
            type="text"
            autoComplete="username"
            autoCapitalize="words"
            placeholder="π.χ. Νίκος"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError('');
            }}
            className="input h-11"
          />

          <p className="mt-4 text-center text-[11.5px] text-fg-3">Εισάγετε τον κωδικό σας</p>

          {/* Code slots */}
          <div data-pin-length={pin.length} className="my-5 flex items-center justify-center gap-2.5">
            {Array.from({ length: CODE_LENGTH }).map((_, idx) => (
              <div
                key={idx}
                className={`h-2.5 w-2.5 rounded-full transition-all duration-150 ${
                  pin.length > idx ? 'bg-fg' : 'bg-surface-3 ring-1 ring-inset ring-line-2'
                }`}
              />
            ))}
          </div>

          <p
            className={`mb-3 min-h-4 text-center text-[11px] font-medium ${
              error ? 'text-danger animate-shake' : 'text-fg-3'
            }`}
          >
            {error || (isChecking ? 'Έλεγχος…' : '')}
          </p>

          {/* Numpad */}
          <div className="grid grid-cols-3 gap-1.5">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                onClick={() => handleDigit(digit)}
                className="h-12 rounded-md bg-surface-2 text-[16px] font-medium text-fg transition-colors hover:bg-surface-3 active:bg-surface-3"
              >
                {digit}
              </button>
            ))}

            <button
              onClick={handleClear}
              className="h-12 rounded-md text-[12px] font-medium text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg active:bg-surface-2"
            >
              C
            </button>

            <button
              onClick={() => handleDigit('0')}
              className="h-12 rounded-md bg-surface-2 text-[16px] font-medium text-fg transition-colors hover:bg-surface-3 active:bg-surface-3"
            >
              0
            </button>

            <button
              onClick={handleBackspace}
              className="grid h-12 place-items-center rounded-md text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg active:bg-surface-2"
              title="Διαγραφή"
              aria-label="Διαγραφή"
            >
              <Delete className="h-4 w-4" />
            </button>
          </div>
        </div>

        {canRegister ? (
          <button
            type="button"
            onClick={onRegister}
            className="btn btn-ghost mt-3 h-11 w-full text-[12px]"
          >
            Δεν έχω κωδικό — Δημιουργία
          </button>
        ) : (
          <p className="mt-3 text-center text-[12px] leading-5 text-fg-2">
            Δεν έχεις λογαριασμό; Ζήτησε από τον Διαχειριστή να σε προσθέσει.
          </p>
        )}

        <p className="mt-2 text-center text-[10.5px] text-fg-3">
          Εξουσιοδοτημένο προσωπικό μόνο
        </p>
      </div>
    </div>
  );
};
