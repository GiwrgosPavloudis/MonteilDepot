import { useAuth } from '../context/AuthContext';
import { LogoMark, Wordmark } from './LogoMark';

/**
 * Συνδεδεμένος λογαριασμός χωρίς οργανισμό (claim `orgId`): η αίτηση εγγραφής περιμένει ή απορρίφθηκε. Δεν
 * διαβάζει τίποτα από οργανισμό· μόνο το δικό του `signupRequests/{uid}` (μέσω του AuthContext).
 */
export const PendingApprovalScreen: React.FC = () => {
  const { signupStatus, signupOrgName, rejectReason, logout } = useAuth();
  const rejected = signupStatus === 'rejected';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center">
          <LogoMark width={44} className="mb-4" />
          <h1>
            <Wordmark size={32} />
          </h1>
        </div>

        <section className="panel toile p-6 text-center" data-signup-status={signupStatus ?? ''}>
          <p className="eyebrow">Αίτηση εγγραφής</p>
          {rejected ? (
            <>
              <h2 className="font-title mt-3 text-[22px] leading-[1.15] text-fg">Η αίτηση δεν εγκρίθηκε</h2>
              {rejectReason && <p className="mt-3 text-[12.5px] leading-5 text-fg-2">{rejectReason}</p>}
            </>
          ) : (
            <>
              <h2 className="font-title mt-3 text-[22px] leading-[1.15] text-fg">Αναμονή έγκρισης</h2>
              <p className="mt-3 text-[12.5px] leading-5 text-fg-2">
                Η αίτηση για τον οργανισμό <span className="font-medium text-fg">{signupOrgName || '—'}</span> εξετάζεται. Θα λάβεις email όταν
                εγκριθεί.
              </p>
            </>
          )}
          <button type="button" onClick={logout} className="btn btn-outline mt-6 h-12 w-full">
            Αποσύνδεση
          </button>
        </section>
      </div>
    </div>
  );
};
