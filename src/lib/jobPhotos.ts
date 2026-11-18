/**
 * Φωτογραφίες εργασιών στη συσκευή. Η Firestore κρατά offline τις εγγραφές, όχι όμως αρχεία: η
 * φωτογραφία μένει εδώ (IndexedDB) μέχρι να ανέβει, ώστε να μη χαθεί με κακή σύνδεση ή επανεκκίνηση.
 */
const DB_NAME = 'stocktracer_job_photos';
const STORE = 'photos';
const MAX_SIDE = 1600;
const JPEG_QUALITY = 0.8;

const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const withStore = async <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const database = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(database.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
};

export const savePhotoLocally = (jobId: string, photo: Blob) =>
  withStore('readwrite', (store) => store.put(photo, jobId)).then(() => undefined);

export const loadLocalPhoto = (jobId: string) =>
  withStore<Blob | undefined>('readonly', (store) => store.get(jobId) as IDBRequest<Blob | undefined>);

export const deleteLocalPhoto = (jobId: string) =>
  withStore('readwrite', (store) => store.delete(jobId)).then(() => undefined);

/** Η φωτογραφία δεν μπορεί να γίνει jpeg κάτω από το όριο των Storage rules (5 MB). */
export const PHOTO_UNUSABLE_MESSAGE = 'Η φωτογραφία δεν μπορεί να χρησιμοποιηθεί, τράβηξε νέα';
export class PhotoUnusableError extends Error {
  constructor() {
    super(PHOTO_UNUSABLE_MESSAGE);
    this.name = 'PhotoUnusableError';
  }
}

const MAX_UPLOAD_BYTES = 4.5 * 1024 * 1024;
const PASSES = [
  { side: MAX_SIDE, quality: JPEG_QUALITY },
  { side: 1200, quality: 0.7 },
];

const renderJpeg = async (file: Blob, side: number, quality: number): Promise<Blob> => {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob || blob.type !== 'image/jpeg') throw new Error('toBlob');
    return blob;
  } finally {
    bitmap.close();
  }
};

/**
 * Μικραίνει τη φωτογραφία σε jpeg κάτω από 4,5 MB (δεύτερο πέρασμα: 1200px, 0,7). Ποτέ δεν επιστρέφει το
 * αρχικό αρχείο (π.χ. HEIC ή τεράστιο): σε αποτυχία πετά PhotoUnusableError.
 */
export const compressPhoto = async (file: Blob): Promise<Blob> => {
  for (const { side, quality } of PASSES) {
    try {
      const blob = await renderJpeg(file, side, quality);
      if (blob.size < MAX_UPLOAD_BYTES) return blob;
    } catch {
      break;
    }
  }
  throw new PhotoUnusableError();
};
