import { Package } from 'lucide-react';

import { useAuth } from '../context/AuthContext';

/**
 * Συνδεδεμένος λογαριασμός χωρίς οργανισμό (claim `orgId`): η αίτηση εγγραφής περιμένει ή απορρίφθηκε. Δεν
 * διαβάζει τίποτα από οργανισμό· μόνο το δικό του `signupRequests/{uid}` (μέσω του AuthContext).
 */
export const PendingApprovalScreen: React.FC = () => {
  const { signupStatus, signupOrgName, rejectReason, logout } = useAuth();
  const rejected = signupStatus === 'rejected';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[320px]">
        <div className="mb-8 flex flex-col items-center">
          <div className="mb-3 grid h-9 w-9 place-items-center rounded-lg bg-fg text-canvas">
            <Package className="h-5 w-5" strokeWidth={2} />
          </div>
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">Monteil Depot</h1>
        </div>

        <section className="panel p-5 text-center" data-signup-status={signupStatus ?? ''}>
          {rejected ? (
            <>
              <h2 className="text-[13px] font-semibold text-fg">Η αίτηση δεν εγκρίθηκε</h2>
              {rejectReason && <p className="mt-2 text-[12.5px] leading-5 text-fg-2">{rejectReason}</p>}
            </>
          ) : (
            <p className="text-[12.5px] leading-5 text-fg-2">
              Η αίτηση για τον οργανισμό <span className="font-semibold text-fg">{signupOrgName || '—'}</span> εξετάζεται. Θα λάβεις email όταν
              εγκριθεί.
            </p>
          )}
          <button type="button" onClick={logout} className="btn btn-outline mt-4 h-11 w-full">
            Αποσύνδεση
          </button>
        </section>
      </div>
    </div>
  );
};
