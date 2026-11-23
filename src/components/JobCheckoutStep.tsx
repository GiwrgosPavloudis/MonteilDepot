import React, { useRef, useState } from 'react';
import { Camera, CloudOff } from 'lucide-react';

import { PHOTO_UNUSABLE_MESSAGE, PhotoUnusableError } from '../lib/jobPhotos';
import { useJobs } from '../context/JobsContext';
import { useStock } from '../context/StockContext';
import { bottleLabels, isCheckoutReady, isPieceBottle, summarizeBottles } from '../lib/consumption';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import type { Job, JobConsumable } from '../types';
import { BottleCard, JobStepHeader, StickyAction } from './JobParts';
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
  const pieces = bottles.filter(isPieceBottle).length;
  const onlyPieces = pieces > 0 && pieces === bottles.length;
  const hasPhoto = Boolean(job.checkoutPhotoPath || job.photoPending);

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
      showToast(err instanceof PhotoUnusableError ? PHOTO_UNUSABLE_MESSAGE : 'Η φωτογραφία δεν αποθηκεύτηκε. Δοκιμάστε ξανά.', { tone: 'error' });
    } finally {
      setSavingPhoto(false);
    }
  };

  return (
    <>
      <JobStepHeader
        indicator="Βήμα 2 από 2 · Check-out"
        title={onlyPieces ? 'Τι τελείωσε;' : 'Πόσο έμεινε;'}
        subtitle={`Πατήστε ένα κουμπί για κάθε ${onlyPieces ? 'τεμάχιο' : pieces > 0 ? 'μπουκάλι και τεμάχιο' : 'μπουκάλι'}`}
        onBack={onBack}
      />

      {bottles.length === 0 && (
        <section className="panel px-4 py-10 text-center text-[12px] text-fg-3">
          Δεν έχετε προϊόντα σε αυτή την εργασία. Επιστρέψτε για να προσθέσετε.
        </section>
      )}

      {bottles.map((bottle) => (
        <BottleCard key={bottle.id} bottle={bottle} label={labels.get(bottle.id)} onRemaining={(value) => setRemaining(bottle, value)} />
      ))}

      <input ref={fileInput} type="file" accept="image/*" capture="environment" onChange={handlePhoto} className="hidden" />
      {hasPhoto ? (
        <section data-photo className="panel flex items-center gap-3 p-2">
          <JobPhoto key={photoVersion} job={job} className="h-14 w-14 shrink-0 rounded-[2px] border border-line object-cover" />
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
          <Camera className="h-4 w-4" strokeWidth={1.4} />
          <span>Φωτογραφία όλων μαζί (προαιρετική)</span>
        </button>
      )}
      {job.photoPending && (
        <p className="flex items-center gap-1.5 text-[11.5px] text-warn">
          <CloudOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.4} />
          {online ? 'Η φωτογραφία ανεβαίνει…' : 'Η φωτογραφία θα ανέβει όταν επανέλθει η σύνδεση.'}
        </p>
      )}

      {/* Όσο αποθηκεύεται φωτογραφία περιμένει, αλλιώς η εργασία θα έφευγε χωρίς αυτή. */}
      <StickyAction
        disabled={savingPhoto || !isCheckoutReady(bottles, hasPhoto)}
        onClick={onComplete}
        projectName={job.locationName}
        materials={summarizeBottles(bottles).length}
      >
        Ολοκλήρωση · <span className="num">{ready}</span> από <span className="num">{bottles.length}</span> έτοιμα
      </StickyAction>
    </>
  );
};
