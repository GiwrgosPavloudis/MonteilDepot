// Ό,τι κρατά η συσκευή για την καταχώρηση εργασίας: το ανοιχτό έργο, το πρόχειρο του check-in και
// το σχόλιο που δεν έχει υποβληθεί. Οι εργασίες και τα μπουκάλια ζουν στη Firestore (ή στο local mode).
export const noteKey = (jobId: string) => `stocktracer_job_draft_v2_${jobId}`;
export const projectKey = (userId: string) => `stocktracer_job_project_v1_${userId}`;
export const checkinKey = (userId: string, projectId: string) => `stocktracer_job_checkin_v2_${userId}_${projectId}`;
/** Το τελευταίο μέγεθος που διαλέχτηκε ανά είδος χωρίς συσκευασία. */
export const LAST_SIZES_KEY = 'stocktracer_job_sizes_v1';

export const readStored = (key: string): string => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};

export const writeStored = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // storage full or unavailable — μένει μόνο στη μνήμη
  }
};
