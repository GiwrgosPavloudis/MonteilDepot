/**
 * Φωτογραφίες εργασιών στη συσκευή. Η Firestore κρατά offline τις εγγραφές, όχι όμως αρχεία: η
 * φωτογραφία μένει εδώ (IndexedDB) μέχρι να ανέβει, ώστε να μη χαθεί με κακή σύνδεση ή επανεκκίνηση.
 * Σε local mode (χωρίς Firebase) μένει εδώ μόνιμα.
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

/** Μικραίνει τη φωτογραφία της κάμερας για να ανεβαίνει γρήγορα· αν δεν γίνεται, κρατά το αρχείο. */
export const compressPhoto = async (file: Blob): Promise<Blob> => {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const compressed = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    return compressed ?? file;
  } catch {
    return file;
  }
};
