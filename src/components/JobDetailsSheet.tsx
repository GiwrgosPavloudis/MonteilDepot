import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { bottleLabels, formatJobPeriod, JOB_STATUS_LABEL, sortBottles } from '../lib/consumption';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import type { Job } from '../types';
import { AnomalyCard, BottleCard, JobTotals } from './JobParts';
import { JobPhoto } from './JobPhoto';
import { ModalShell } from './ModalShell';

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
      <ModalShell
        onClose={onClose}
        onEscape={() => (fullscreen ? setFullscreen(false) : onClose())}
        eyebrow="Λεπτομέρειες εργασίας"
        title={[job.locationName, job.locationAddress].filter(Boolean).join(' · ')}
        label="Λεπτομέρειες εργασίας"
        panelProps={{ 'data-job-details': '' }}
        className="max-h-[85vh]"
        meta={
          <>
            {period && <p className="num leading-5 text-fg-2">{period}</p>}
            <p className="truncate">
              {job.workerName} · {JOB_STATUS_LABEL[job.status]}
            </p>
          </>
        }
      >
          <div className="min-h-0 space-y-3 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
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
                className="h-24 w-24 rounded-[2px] border border-line object-cover"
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
      </ModalShell>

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
            className="absolute right-2 top-[calc(0.5rem+env(safe-area-inset-top))] grid h-11 w-11 place-items-center rounded-[2px] bg-black/70 text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
    </>
  );
};
