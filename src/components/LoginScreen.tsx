import { useState } from 'react';
import { Delete, Package } from 'lucide-react';

import { CODE_LENGTH, useAuth } from '../context/AuthContext';

export const LoginScreen: React.FC = () => {
  const { loginWithCode } = useAuth();
  const [pin, setPin] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [isChecking, setIsChecking] = useState<boolean>(false);

  const handleDigit = async (digit: string) => {
    if (isChecking || pin.length >= CODE_LENGTH) return;

    const newPin = pin + digit;
    setPin(newPin);
    setError('');

    if (newPin.length === CODE_LENGTH) {
      setIsChecking(true);
      const res = await loginWithCode(newPin);
      setIsChecking(false);
      if (!res.success) {
        setError(res.message || 'Λάθος κωδικός.');
        setPin('');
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

        <div className="panel p-5">
          <p className="text-center text-[11.5px] text-fg-3">Εισάγετε τον κωδικό σας</p>

          {/* Code slots */}
          <div className="my-5 flex items-center justify-center gap-2.5">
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
            className={`mb-3 h-4 text-center text-[11px] font-medium ${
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

        <p className="mt-4 text-center text-[10.5px] text-fg-3">
          Εξουσιοδοτημένο προσωπικό μόνο
        </p>
      </div>
    </div>
  );
};
