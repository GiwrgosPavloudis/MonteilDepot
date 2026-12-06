/**
 * Κατηγορίες και μονάδες είναι ελεύθερο κείμενο: προκύπτουν από τα ίδια τα είδη
 * (π.χ. από εισαγωγή αρχείου) και δεν υπάρχει κλειστή λίστα.
 */
export type ItemCategory = string;

export type ItemUnit = string;

/**
 * Κατάσταση αποθέματος που δηλώνει ο χρήστης· δεν υπολογίζεται από την ποσότητα ή το όριο.
 * `none` = καμία ένδειξη (προεπιλογή), `low` = «Μικρό απόθεμα», `out` = «Τελείωσε».
 */
export type StockStatus = 'none' | 'low' | 'out';

/**
 * Τύπος είδους. `consumable` (Αναλώσιμο, προεπιλογή): αναφορές «Λίγο έμεινε»/«Τελείωσε» και
 * παραγγελίες. `machine` (Μηχάνημα): μόνο «Αναφορά βλάβης» → «Επισκευάστηκε».
 * Η φόρμα και η εισαγωγή το γράφουν πάντα· η κατηγορία «Μηχανήματα» το προτείνει (`inferKind`).
 */
export type ItemKind = 'consumable' | 'machine';

/** Τρόπος μέτρησης στις εργασίες (`lib/measure.ts`). Χωρίς τιμή: `liquid`. */
export type MeasureMode = 'liquid' | 'piece' | 'equipment';

export interface StockItem {
  id: string;
  name: string; // short name, e.g. "Χλωρίνη Ultra 4L"
  description?: string; // longer description
  category: ItemCategory;
  unit: ItemUnit;
  quantity: number;
  minQuantity: number; // κρατιέται ως πληροφορία· δεν καθορίζει πια την κατάσταση
  location: string;
  supplier?: string;
  status: StockStatus;
  /** Ποιος έκανε την τρέχουσα αναφορά (όνομα κωδικού) και πότε (ms). Κενά όταν `none`. */
  statusBy?: string;
  statusAt?: number;
  /**
   * Id της κίνησης `αναφορά` που έδωσε την τρέχουσα κατάσταση. Γράφεται στο ίδιο batch με την
   * κίνηση, ώστε τα rules να επαληθεύουν ότι κάθε αλλαγή κατάστασης Εργάτη είναι δική του
   * αναφορά ή αναίρεσή της (firestore.rules: isOwnReport / isOwnUndo).
   */
  statusReportId?: string;
  /**
   * Ποιος ακύρωσε την αναφορά ΑΛΛΟΥ και πότε (ms). Μένουν στο είδος (ο Εργάτης δεν διαβάζει το
   * Ιστορικό) για τη γραμμή «Ακυρώθηκε από». Σβήνουν με τη επόμενη αναφορά ή παραλαβή.
   */
  cancelledBy?: string;
  cancelledAt?: number;
  /**
   * Πορεία έλλειψης: Δηλώθηκε (status) → Παραγγέλθηκε (orderedAt/orderedBy) → Παρελήφθη
   * (όλα πίσω σε `none`). Όσο υπάρχει `orderedAt` δεν γίνονται νέες αναφορές.
   */
  orderedBy?: string;
  orderedAt?: number;
  kind: ItemKind;
  /** Ανοιχτή βλάβη μηχανήματος (υπάρχει όσο `faultAt` ≠ undefined). Κλείνει με «Επισκευάστηκε». */
  faultDescription?: string;
  faultBy?: string;
  faultAt?: number;
  /** Id της κίνησης `βλάβη` της ανοιχτής βλάβης (όπως το statusReportId). */
  faultReportId?: string;
  /** Μέγεθος συσκευασίας σε ml. Με `usageActive` το είδος εμφανίζεται στο check-in των εργασιών. */
  packageSizeMl?: number;
  usageActive?: boolean;
  measureMode?: MeasureMode;
  updatedAt: string | number;
  updatedBy: string; // label of the access code used
  /** Μόνο στο UI (δεν αποθηκεύεται): υπάρχει αλλαγή που δεν έχει φτάσει ακόμη στον server. */
  pending?: boolean;
}

/**
 * `αναφορά`: ο χρήστης δήλωσε κατάσταση («Λίγο έμεινε» / «Τελείωσε»).
 * `παραγγελία`: ο Διαχειριστής σημείωσε «Παραγγέλθηκε» (amount = ποσότητα παραγγελίας).
 * `παραλαβή`: ο Διαχειριστής σημείωσε «Παρελήφθη» — η κατάσταση γυρίζει σε `none`.
 */
export type MovementType =
  | 'προσθήκη'
  | 'χρήση'
  | 'διόρθωση'
  | 'αναφορά'
  | 'παραγγελία'
  | 'παραλαβή'
  | 'βλάβη' // «Αναφορά βλάβης» σε μηχάνημα (note = περιγραφή)
  | 'επισκευή' // ο Διαχειριστής την έκλεισε με «Επισκευάστηκε» (note = η περιγραφή της βλάβης)
  // ακύρωση αναφοράς από οποιονδήποτε χρήστη (userDisplayName = ποιος ακύρωσε, previousStatus /
  // previousStatusBy / previousReportId = η αναφορά που ακυρώθηκε) — η κατάσταση γίνεται `none`
  | 'ακύρωση'
  // ο Διαχειριστής αφαίρεσε το είδος από τη λίστα «Προς παραγγελία» (amount = ποσότητα παραγγελίας)·
  // με «Αναίρεση» σημειώνεται `undone` και το είδος παίρνει πίσω την αναφορά (previous*)
  | 'αφαίρεση';

/**
 * Πεδία που δίνει ο χρήστης· το id/updatedAt/updatedBy τα βάζει το context, και η
 * κατάσταση ξεκινά πάντα από `none` (χειροκίνητη προσθήκη ή εισαγωγή αρχείου).
 */
export type NewStockItem = Omit<
  StockItem,
  | 'id'
  | 'updatedAt'
  | 'updatedBy'
  | 'status'
  | 'statusBy'
  | 'statusAt'
  | 'statusReportId'
  | 'cancelledBy'
  | 'cancelledAt'
  | 'faultReportId'
  | 'orderedBy'
  | 'orderedAt'
  | 'faultDescription'
  | 'faultBy'
  | 'faultAt'
  | 'pending'
>;

export interface StockMovement {
  id: string;
  itemId: string;
  itemName: string;
  type: MovementType;
  amount: number;
  quantityBefore: number;
  quantityAfter: number;
  note?: string;
  userId: string;
  userDisplayName: string;
  timestamp: number;
  /** Μόνο σε `αναφορά`: η κατάσταση που δηλώθηκε και η προηγούμενη. */
  status?: StockStatus;
  previousStatus?: StockStatus;
  /**
   * Σε `αναφορά`: η προηγούμενη αναφορά του είδους (ποιος, id κίνησης). Η αναίρεση τα
   * επαναφέρει, και τα rules ελέγχουν ότι επαναφέρονται ακριβώς αυτά. Σε `ακύρωση`: η αναφορά
   * που ακυρώθηκε (ποιος τη δήλωσε, id κίνησης).
   */
  previousStatusBy?: string;
  previousReportId?: string;
  /** Η αναφορά αναιρέθηκε· μένει στο ιστορικό, αλλά δεν ισχύει. */
  undone?: boolean;
}

/** Τοποθεσία εργασίας (πελάτης/κτίριο) — όχι το `location` του είδους, που είναι θέση στην αποθήκη. */
export interface JobLocation {
  id: string;
  name: string;
  address: string;
  active: boolean;
  createdAt: number;
}

/** `assigned` → (check-in) → `in_progress` → (υποβολή) → `submitted`. */
export type JobStatus = 'assigned' | 'in_progress' | 'submitted';

export interface JobAnomaly {
  productId: string;
  productName: string;
  consumed: number;
  average: number;
}

/** Εργασία που αναθέτει ο Διαχειριστής σε έναν εργάτη· κρατά αντίγραφο της τοποθεσίας. */
/**
 * Προϊόν που όρισε ο Διαχειριστής στην ανάθεση, στη μορφή του check-in: πλήθος τεμαχίων και, για υγρά,
 * το μέγεθος του μπουκαλιού σε ml (π.χ. 2 × 1000 ml). Τεμάχιο: μόνο πλήθος. Χωρίς τιμές.
 */
export interface AssignedProduct {
  productId: string;
  productName: string;
  count: number;
  sizeMl?: number;
}

export interface Job {
  id: string;
  locationId: string;
  locationName: string;
  locationAddress: string;
  workerId: string;
  workerName: string;
  status: JobStatus;
  /** Προαιρετικά: τα γράφει μόνο ο Διαχειριστής με την ανάθεση (firestore.rules). */
  assignedProducts?: AssignedProduct[];
  createdAt: number;
  checkinAt?: number;
  checkoutAt?: number;
  /**
   * Φωτογραφία-απόδειξη: διαδρομή στο Storage (όχι download URL), ώστε να διαβάζεται μόνο μέσω των
   * Storage rules. `photoPending`: τραβήχτηκε, περιμένει να ανέβει από τη συσκευή.
   */
  checkoutPhotoPath?: string;
  photoPending?: boolean;
  workerNote?: string;
  /** Τα γράφει ο server με την υποβολή (functions/src/jobs.ts). */
  anomaly?: boolean;
  anomalies?: JobAnomaly[];
  incompleteBottles?: number;
}

/** Κόστος υποβληθείσας εργασίας, με τις τιμές εκείνης της στιγμής. Μόνο για Διαχειριστή. */
export interface JobCost {
  jobId: string;
  workerId: string;
  workerName: string;
  locationId: string;
  locationName: string;
  checkoutAt: number;
  costTotal: number | null;
  uncosted: number;
  products: Array<{
    productId: string;
    productName: string;
    consumed: number;
    price: number | null;
    packageSizeMl: number | null;
    cost: number | null;
    /** Μόνο σε τεμάχια: `consumed` = πόσα τελείωσαν. */
    measure?: 'piece';
  }>;
}

/** Ένα φυσικό μπουκάλι σε μία εργασία. Τα `*Snapshot`/`productName` δεν αλλάζουν με το είδος. */
export interface JobConsumable {
  id: string;
  jobId: string;
  workerId: string;
  locationId: string;
  productId: string;
  productName: string;
  /** Μέγεθος συσκευασίας σε ml τη στιγμή του check-in. Στα τεμάχια 0. */
  packageSizeSnapshot: number;
  /** 1, 0.75, 0.5, 0.25, 0 — null μέχρι το check-out. Στα τεμάχια: 1 επέστρεψε, 0 τελείωσε. */
  remainingFraction: number | null;
  /** ml: packageSizeSnapshot × (1 − remainingFraction). Στα τεμάχια: 1 αν τελείωσε, αλλιώς 0. */
  consumedAmount: number | null;
  /** Μόνο σε τεμάχια. Χωρίς αυτό είναι μπουκάλι, άρα οι παλιές εργασίες δεν αλλάζουν. */
  measureMode?: 'piece';
  createdAt: number;
  /** Μόνο στο UI: δεν το έχει επιβεβαιώσει ακόμη ο server (Firestore `hasPendingWrites`). */
  pending?: boolean;
}

/**
 * Ρόλος κωδικού. `worker` (Εργάτης): βλέπει το Απόθεμα και κάνει αναφορές.
 * `admin` (Διαχειριστής): πλήρης πρόσβαση, διαχείριση κωδικών. Τα δικαιώματα
 * ελέγχονται και στον server (firestore.rules, functions/src/index.ts).
 */
export type Role = 'admin' | 'worker';

/**
 * Ένας χρήστης του οργανισμού (έγγραφο `accessCodes/{uid}`). Ο κωδικός **δεν** είναι εδώ: τον κρατά μόνο το
 * Firebase Auth και δεν μπορεί να εμφανιστεί ξανά.
 */
export interface AccessCode {
  id: string;
  label: string; // ποιος χρησιμοποιεί τον κωδικό, π.χ. "Νίκος" ή "Αποθήκη"
  email?: string;
  role: Role;
  createdAt: number;
}

/** Η κατάσταση της αίτησης εγγραφής (`signupRequests/{uid}.status`). */
export type SignupStatus = 'pending' | 'rejected' | 'approved';

/** Η ενεργή συνεδρία — μόνο ό,τι χρειάζεται το UI. */
export interface SessionUser {
  id: string;
  label: string;
  role: Role;
  /**
   * Από το claim του token (χωρίς δίκτυο: από το token της συσκευής). Όλα τα δεδομένα είναι εκεί.
   * Κενό μόνο σε παλιά συνεδρία χωρίς δίκτυο: τότε δεν διαβάζεται ούτε γράφεται τίποτα.
   */
  orgId: string;
}

export interface FilterState {
  search: string;
  category: string;
  status: 'all' | 'low' | 'out';
}
