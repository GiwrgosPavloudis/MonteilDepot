import React, { useEffect, useState } from 'react';

import { loadLocalPhoto } from '../lib/jobPhotos';
import type { Job } from '../types';

/** Η φωτογραφία-απόδειξη: από τη συσκευή όσο δεν έχει ανέβει (ή σε local mode), αλλιώς από το URL. */
export const JobPhoto: React.FC<{ job: Job; className?: string }> = ({ job, className }) => {
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const usesDevice = job.photoPending || job.checkoutPhotoUrl === 'local';

  useEffect(() => {
    if (!usesDevice) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    void loadLocalPhoto(job.id)
      .then((photo) => {
        if (cancelled || !photo) return;
        objectUrl = URL.createObjectURL(photo);
        setLocalUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [job.id, usesDevice, job.photoPending]);

  const src = usesDevice ? localUrl : job.checkoutPhotoUrl;
  if (!src) return null;
  return <img src={src} alt={`Απόδειξη εργασίας: ${job.locationName}`} className={className} />;
};
