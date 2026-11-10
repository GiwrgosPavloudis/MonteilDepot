import { useState } from 'react';
import { Check, Package } from 'lucide-react';

import { CODE_LENGTH, useAuth } from '../context/AuthContext';

/**
 * Δημιουργία του πρώτου κωδικού της εγκατάστασης, από την οθόνη σύνδεσης («Δεν έχω κωδικό»):
 * ο χρήστης δημιουργεί όνομα + κωδικό, γίνεται Διαχειριστής και μπαίνει αμέσως.
 */
export const RegisterScreen: React.FC<{ onLogin: () => void }> = ({ onLogin }) => {
  const { registerCode } = useAuth();
  const [orgCode, setOrgCode] = useState('');
  const [label, setLabel] = useState('');
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    if (code.length !== CODE_LENGTH) {
      setError(`Ο κωδικός πρέπει να έχει ${CODE_LENGTH} ψηφία.`);
      return;
    }
    if (code !== confirm) {
      setError('Οι δύο κωδικοί δεν είναι ίδιοι.');
      return;
    }

    setIsSaving(true);
    const result = await registerCode(orgCode, label, code);
    setIsSaving(false);

    if (!result.success) {
      setError(result.message || 'Δεν ήταν δυνατή η δημιουργία κωδικού.');
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[340px]">
        <div className="mb-8 flex flex-col items-center">
          <div className="mb-3 grid h-9 w-9 place-items-center rounded-lg bg-fg text-canvas">
            <Package className="h-5 w-5" strokeWidth={2} />
          </div>
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">StockTracer</h1>
          <p className="mt-1 text-[11.5px] text-fg-3">Νέος κωδικός</p>
        </div>

        <form onSubmit={handleSubmit} className="panel space-y-3.5 p-5">
          <div>
            <p className="text-[12.5px] font-medium text-fg">Δημιουργία κωδικού</p>
            <p className="mt-0.5 text-[11.5px] leading-5 text-fg-3">
              Επιλέξτε το όνομα που θα φαίνεται στο ιστορικό και έναν {CODE_LENGTH}ψήφιο κωδικό.
            </p>
          </div>

          {error && (
            <p className="rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11.5px] font-medium text-danger animate-shake">
              {error}
            </p>
          )}

          <div>
            <label className="label" htmlFor="register-org">Κωδικός οργανισμού</label>
            <input
              id="register-org"
              type="text"
              required
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="π.χ. katharotita-7k2m"
              value={orgCode}
              onChange={(e) => setOrgCode(e.target.value)}
              className="input"
            />
          </div>

          <div>
            <label className="label">Όνομα</label>
            <input
              type="text"
              required
              autoCapitalize="words"
              placeholder="π.χ. Νίκος"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="input"
            />
          </div>

          <div>
            <label className="label">Κωδικός ({CODE_LENGTH} ψηφία)</label>
            <input
              type="text"
              required
              inputMode="numeric"
              autoComplete="off"
              maxLength={CODE_LENGTH}
              placeholder="••••"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className="input num tracking-[0.35em]"
            />
          </div>

          <div>
            <label className="label">Επιβεβαίωση κωδικού</label>
            <input
              type="text"
              required
              inputMode="numeric"
              autoComplete="off"
              maxLength={CODE_LENGTH}
              placeholder="••••"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ''))}
              className="input num tracking-[0.35em]"
            />
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="btn btn-primary h-10 w-full"
          >
            <Check className="h-4 w-4" strokeWidth={2.25} />
            <span>{isSaving ? 'Δημιουργία…' : 'Δημιουργία και είσοδος'}</span>
          </button>
        </form>

        <button
          type="button"
          onClick={onLogin}
          className="btn btn-ghost mt-3 h-11 w-full text-[12px]"
        >
          Έχω ήδη κωδικό — Σύνδεση
        </button>

        <p className="mt-2 text-center text-[10.5px] leading-5 text-fg-3">
          Ο πρώτος λογαριασμός γίνεται Διαχειριστής. Τους υπόλοιπους τους προσθέτει εκείνος από
          τους Κωδικούς.
        </p>
      </div>
    </div>
  );
};
