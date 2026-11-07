import React, { useRef, useState } from 'react';
import { Camera, CloudOff } from 'lucide-react';
import clsx from 'clsx';

import { useJobs } from '../context/JobsContext';
import { useStock } from '../context/StockContext';
import {
  bottleLabels,
  consumedAmount,
  formatAmount,
  isCheckoutReady,
  packageLabel,
  REMAINING_OPTIONS,
} from '../lib/consumption';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import type { Job, JobConsumable } from '../types';
import { JobStepHeader, StickyAction } from './JobParts';
import { JobPhoto } from './JobPhoto';

/** Βήμα 2: πόσο έμεινε σε κάθε μπουκάλι και μία φωτογραφία όλων μαζί. Κάθε πάτημα αποθηκεύεται. */
export const JobCheckoutStep: React.FC<{
  job: Job;
  bottles: JobConsumable[];
  onBack: () => void;
  onComplete: () => void;
}> = ({ job, bottles, onBack, onComplete }) => {
  const { setRemaining, saveCheckoutPhoto } = useJobs();
  const { showToast } = useStock();
  const online = useOnlineStatus();
  const fileInput = useRef<HTMLInputElement>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  // Η νέα φωτογραφία έχει το ίδιο κλειδί στη συσκευή: το JobPhoto πρέπει να την ξαναδιαβάσει.
  const [photoVersion, setPhotoVersion] = useState(0);

  const labels = bottleLabels(bottles);
  const ready = bottles.filter((bottle) => bottle.remainingFraction !== null).length;
  const hasPhoto = Boolean(job.checkoutPhotoUrl || job.photoPending);

  const handlePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setSavingPhoto(true);
    try {
      await saveCheckoutPhoto(job, file);
      setPhotoVersion((version) => version + 1);
    } catch (err) {
      console.warn('Photo save failed:', err);
      showToast('Η φωτογραφία δεν αποθηκεύτηκε. Δοκίμασε ξανά.', { tone: 'error' });
    } finally {
      setSavingPhoto(false);
    }
  };

  return (
    <>
      <JobStepHeader
        indicator="Βήμα 2 από 2 · Check-out"
        title="Πόσο έμεινε;"
        subtitle="Πάτα ένα κουμπί για κάθε μπουκάλι"
        onBack={onBack}
      />

      {bottles.length === 0 && (
        <section className="panel px-4 py-10 text-center text-[12px] text-fg-3">
          Δεν έχεις προϊόντα σε αυτή την εργασία. Γύρνα πίσω για να προσθέσεις.
        </section>
      )}

      {bottles.map((bottle) => {
        const value = bottle.remainingFraction;
        return (
          <div
            key={bottle.id}
            data-bottle={bottle.productName}
            className={clsx('panel space-y-2 p-3', value === null && 'border-dashed! border-line-2!')}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium text-fg">{bottle.productName}</div>
                <div className="mt-0.5 text-[11.5px] text-fg-3">{packageLabel(bottle.packageSizeSnapshot)}</div>
              </div>
              {labels.get(bottle.id) && <span className="num shrink-0 text-[11.5px] text-fg-3">{labels.get(bottle.id)}</span>}
            </div>
            <div className="grid grid-cols-5 gap-1" role="radiogroup" aria-label={`Πόσο έμεινε: ${bottle.productName}`}>
              {REMAINING_OPTIONS.map((option) => {
                const active = value === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setRemaining(bottle, option.value)}
                    className={clsx(
                      'h-12 min-w-0 rounded-md border text-[12px] font-medium transition-colors',
                      active ? 'border-accent bg-accent text-white' : 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg'
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            {value === null ? (
              <p className="text-[11.5px] text-fg-3">Δεν έχει επιλεγεί ακόμα</p>
            ) : (
              <p className="num text-[11.5px] font-medium text-ok">
                Κατανάλωση: {formatAmount(consumedAmount(bottle.packageSizeSnapshot, value))}
              </p>
            )}
            {bottle.pending && !online && <p className="text-[11.5px] text-warn">Δεν έχει αποθηκευτεί ακόμη</p>}
          </div>
        );
      })}

      <input ref={fileInput} type="file" accept="image/*" capture="environment" onChange={handlePhoto} className="hidden" />
      {hasPhoto ? (
        <section data-photo className="panel flex items-center gap-3 p-2">
          <JobPhoto key={photoVersion} job={job} className="h-14 w-14 shrink-0 rounded-md border border-line object-cover" />
          <span className="min-w-0 flex-1 text-[12px] text-fg-2">Φωτογραφία απόδειξης</span>
          <button
            type="button"
            disabled={savingPhoto}
            onClick={() => fileInput.current?.click()}
            className="btn btn-outline h-11 shrink-0 px-3"
          >
            Αλλαγή
          </button>
        </section>
      ) : (
        <button
          type="button"
          disabled={savingPhoto}
          onClick={() => fileInput.current?.click()}
          className="btn btn-outline h-12 w-full border-dashed! border-line-2!"
        >
          <Camera className="h-4 w-4" strokeWidth={1.75} />
          <span>Φωτογραφία όλων μαζί (προαιρετική)</span>
        </button>
      )}
      {job.photoPending && (
        <p className="flex items-center gap-1.5 text-[11.5px] text-warn">
          <CloudOff className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          {online ? 'Η φωτογραφία ανεβαίνει…' : 'Η φωτογραφία θα ανέβει όταν επανέλθει η σύνδεση.'}
        </p>
      )}

      {/* Όσο αποθηκεύεται φωτογραφία περιμένει, αλλιώς η εργασία θα έφευγε χωρίς αυτή. */}
      <StickyAction disabled={savingPhoto || !isCheckoutReady(bottles, hasPhoto)} onClick={onComplete}>
        Ολοκλήρωση · <span className="num">{ready}</span> από <span className="num">{bottles.length}</span> έτοιμα
      </StickyAction>
    </>
  );
};
