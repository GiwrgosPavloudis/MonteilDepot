import React, { useEffect, useState } from 'react';
import { getBlob } from 'firebase/storage';

import { useAuth } from '../context/AuthContext';
import { storage } from '../lib/firebase';
import { jobPhotoRef } from '../lib/firestorePaths';
import { loadLocalPhoto } from '../lib/jobPhotos';
import type { Job } from '../types';

// Όσες φωτογραφίες κατέβηκαν σε αυτή τη συνεδρία (π.χ. μικρογραφία και μετά πλήρης οθόνη): μία λήψη.
const MAX_CACHED = 30;
const downloaded = new Map<string, Blob>();

const download = async (orgId: string, path: string): Promise<Blob> => {
  const cached = downloaded.get(path);
  if (cached) return cached;
  // Μέσω του SDK: κάθε λήψη περνά από τα Storage rules (μόνο ο εργάτης και οι Διαχειριστές του οργανισμού).
  const blob = await getBlob(jobPhotoRef(storage, orgId, path));
  downloaded.set(path, blob);
  if (downloaded.size > MAX_CACHED) downloaded.delete(downloaded.keys().next().value as string);
  return blob;
};

/**
 * Η φωτογραφία-απόδειξη: από τη συσκευή όσο δεν έχει ανέβει, αλλιώς από το Storage.
 * `fallback`: τι δείχνει αν δεν φορτώσει (π.χ. χωρίς σύνδεση). `onOpen`: η εικόνα γίνεται κουμπί.
 */
export const JobPhoto: React.FC<{
  job: Job;
  className?: string;
  fallback?: React.ReactNode;
  onOpen?: () => void;
}> = ({ job, className, fallback = null, onOpen }) => {
  const { currentUser } = useAuth();
  const orgId = currentUser?.orgId;
  const [photo, setPhoto] = useState<{ key: string; url: string | null } | null>(null);
  const usesDevice = Boolean(job.photoPending);
  const path = job.checkoutPhotoPath;
  const key = usesDevice ? `device:${job.id}` : path ? `storage:${path}` : '';

  useEffect(() => {
    if (!key) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    const load = usesDevice ? loadLocalPhoto(job.id) : orgId && path ? download(orgId, path) : Promise.resolve(null);
    void load
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          // Χωρίς τοπικό αντίγραφο (π.χ. άλλη συσκευή): δεν δείχνουμε τίποτα, όπως πριν.
          setPhoto({ key, url: usesDevice ? '' : null });
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setPhoto({ key, url: objectUrl });
      })
      .catch((err) => {
        console.warn('Photo load failed:', err);
        if (!cancelled) setPhoto({ key, url: null });
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [key, usesDevice, job.id, orgId, path]);

  if (!key) return null;
  const current = photo?.key === key ? photo : null;
  // Φορτώνει ακόμη.
  if (!current) return null;
  // Η συσκευή δεν έχει τη φωτογραφία που περιμένει να ανέβει.
  if (current.url === '') return null;
  if (current.url === null) return <>{fallback}</>;

  const image = (
    <img
      src={current.url}
      alt={`Απόδειξη εργασίας: ${job.locationName}`}
      className={className}
      onError={() => setPhoto({ key, url: null })}
    />
  );
  if (!onOpen) return image;
  return (
    <button type="button" onClick={onOpen} aria-label="Άνοιγμα φωτογραφίας" className="block rounded-[10px]">
      {image}
    </button>
  );
};
