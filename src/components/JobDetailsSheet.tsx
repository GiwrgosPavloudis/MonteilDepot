import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { bottleLabels, formatAssignedProduct, formatJobPeriod, JOB_STATUS_LABEL, sortBottles } from '../lib/consumption';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import type { Job } from '../types';
import { AnomalyCard, BottleCard, JobTotals } from './JobParts';
import { JobPhoto } from './JobPhoto';

/**
 * Λεπτομέρειες εργασίας, μόνο για ανάγνωση, ίδιες για όλους τους ρόλους. Τα δεδομένα έρχονται από το
 * `JobsContext`, που δίνει στον Εργάτη μόνο τα δικά του (το επιβάλλουν τα firestore.rules), και
 * χωρίς σύνδεση από την cache της Firestore.
 */
export const JobDetailsSheet: React.FC<{ job: Job; onClose: () => void }> = ({ job, onClose }) => {
  const { consumables, jobCosts } = useJobs();
  const { isAdmin } = useAuth();
  const online = useOnlineStatus();
  const [fullscreen, setFullscreen] = useState(false);

  const bottles = useMemo(() => sortBottles(consumables.filter((bottle) => bottle.jobId === job.id)), [consumables, job.id]);
  const labels = bottleLabels(bottles);
  const hasPhoto = Boolean(job.checkoutPhotoPath || job.photoPending);

  const period = formatJobPeriod(job.checkinAt, job.checkoutAt);
  // Το snapshot της υποβολής. Παλιά εργασία χωρίς snapshot: «—», όχι κόστος με τις σημερινές τιμές.
  const costs = !isAdmin || job.status !== 'submitted'
    ? undefined
    : (jobCosts[job.id] ?? { products: [], costTotal: null, uncosted: 0 });

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim animate-fade sm:items-center sm:p-4">
        <div
          role="dialog"
          aria-label="Λεπτομέρειες εργασίας"
          data-job-details
          className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-[2px] border border-line bg-surface animate-sheet sm:rounded-xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0">
              <p className="text-[11.5px] font-medium text-fg-3">Λεπτομέρειες εργασίας</p>
              <h2 className="mt-0.5 break-words text-[15px] font-semibold text-fg">
                {[job.locationName, job.locationAddress].filter(Boolean).join(' · ')}
              </h2>
              {period && <p className="num mt-0.5 text-[11.5px] leading-5 text-fg-2">{period}</p>}
              <p className="mt-0.5 truncate text-[11.5px] text-fg-3">
                {job.workerName} · {JOB_STATUS_LABEL[job.status]}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Κλείσιμο"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 space-y-3 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {job.assignedProducts && (
              <div data-assigned-list>
                <p className="label">Ανατέθηκαν</p>
                <ul className="space-y-0.5 text-[13px] leading-5 text-fg-2">
                  {job.assignedProducts.map((product) => (
                    <li key={product.productId}>{formatAssignedProduct(product)}</li>
                  ))}
                </ul>
              </div>
            )}
            {bottles.length > 0 ? (
              <>
                {bottles.map((bottle) => (
                  <BottleCard key={bottle.id} bottle={bottle} label={labels.get(bottle.id)} />
                ))}
                <JobTotals bottles={bottles} costs={costs} />
              </>
            ) : (
              <p className="text-[12px] text-fg-3">Δεν έχει γίνει ακόμη check-in.</p>
            )}
            {(job.incompleteBottles ?? 0) > 0 && (
              <p className="text-[12px] text-warn">Υποβλήθηκε με {job.incompleteBottles} είδη χωρίς απάντηση.</p>
            )}

            {hasPhoto && (
              // Νέα προσπάθεια όταν επανέλθει η σύνδεση.
              <JobPhoto
                key={String(online)}
                job={job}
                onOpen={() => setFullscreen(true)}
                className="h-24 w-24 rounded-xl border border-line object-cover"
                fallback={<p data-photo-unavailable className="text-[12px] text-fg-3">Η φωτογραφία δεν φορτώνει. Χρειάζεται σύνδεση.</p>}
              />
            )}
            {job.photoPending && <p className="text-[12px] text-fg-3">Η φωτογραφία δεν έχει ανέβει ακόμη.</p>}
            {!hasPhoto && job.status === 'submitted' && <p data-no-photo className="text-[12px] text-fg-3">Χωρίς φωτογραφία</p>}

            {job.workerNote && (
              <div>
                <p className="label">Σχόλιο</p>
                <p className="break-words text-[13px] leading-5 text-fg-2">{job.workerNote}</p>
              </div>
            )}

            {job.anomalies?.map((anomaly) => (
              <AnomalyCard key={anomaly.productId} productName={anomaly.productName} consumed={anomaly.consumed} average={anomaly.average} />
            ))}
          </div>
        </div>
      </div>

      {/* Εκτός του φύλλου: το transform και το blur του θα περιόριζαν το `fixed` μέσα του. */}
      {fullscreen && (
        <div role="dialog" aria-label="Φωτογραφία" data-photo-fullscreen className="fixed inset-0 z-[60] flex items-center justify-center bg-black animate-fade">
          <JobPhoto
            job={job}
            className="max-h-full max-w-full object-contain"
            fallback={<p className="px-6 text-center text-[13px] text-fg-2">Η φωτογραφία δεν φορτώνει. Χρειάζεται σύνδεση.</p>}
          />
          <button
            type="button"
            onClick={() => setFullscreen(false)}
            aria-label="Κλείσιμο φωτογραφίας"
            className="absolute right-2 top-[calc(0.5rem+env(safe-area-inset-top))] grid h-11 w-11 place-items-center rounded-xl bg-black/70 text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
    </>
  );
};
