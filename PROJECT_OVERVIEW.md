# PROJECT_OVERVIEW — Monteil Depot

Τεχνική περιγραφή του project, βασισμένη αποκλειστικά στον κώδικα. Όπου κάτι δεν προκύπτει από τον
κώδικα γράφεται «Άγνωστο». Δεν περιέχει τιμές κλειδιών ή μεταβλητών περιβάλλοντος. Οδηγίες και
κανόνες για αλλαγές υπάρχουν επιπλέον στο `AGENTS.md`.

## 1. Γενική περιγραφή

Το Monteil Depot είναι mobile-first εγκαταστάσιμη web εφαρμογή (PWA), με όλο το UI στα ελληνικά, για
παρακολούθηση αποθέματος σε εταιρεία καθαρισμού χώρων. Οι χρήστες δηλώνουν ελλείψεις αναλώσιμων
(«Λίγο έμεινε» / «Τελείωσε») και βλάβες μηχανημάτων. Ο Διαχειριστής διαχειρίζεται τη λίστα
παραγγελίας (Παραγγέλθηκε → Παρελήφθη), τις βλάβες, το ιστορικό κινήσεων και τους κωδικούς χρηστών,
και λαμβάνει ειδοποιήσεις με Web Push και email. Η εφαρμογή καταγράφει επίσης την κατανάλωση
αναλώσιμων ανά έργο, ανά μπουκάλι ή τεμάχιο, με προαιρετική φωτογραφία-απόδειξη, προειδοποίηση για ασυνήθιστη
κατανάλωση και κόστος υλικών χωρίς ΦΠΑ, μόνο για τον Διαχειριστή. Δουλεύει και χωρίς σύνδεση. Χρειάζεται πάντα Firebase, και τοπικά τρέχει με τους emulators.

## 2. Tech stack

| Θέμα | Τεχνολογία |
|---|---|
| Γλώσσα | TypeScript (client `~7.0.2`, functions `~5.8.3`), JavaScript `.mjs` για scripts |
| Frontend | React `^19.3.1`, Vite `^8.3.5`, χωρίς router και χωρίς state library (React Context) |
| Backend | Firebase Cloud Functions v2, `firebase-functions ^6.4.0`, `firebase-admin ^13.4.0`, Node 22 (`engines`), region `europe-west1`, `maxInstances: 5` |
| Βάση | Cloud Firestore, με `persistentLocalCache` για offline |
| ORM | Κανένα: απευθείας Firebase SDK |
| Αρχεία | Firebase Storage (φωτογραφίες εργασιών) |
| Authentication | Firebase Auth, email + κωδικός (`signInWithEmailAndPassword`), claim `orgId` στον λογαριασμό |
| Styling | Tailwind CSS `^4.3.3` (`@tailwindcss/vite`, tokens στο `src/index.css`), `clsx ^2.1.1`, `lucide-react ^1.65.0` (εικονίδια), χωρίς UI library |
| PWA | `vite-plugin-pwa ^2.0.0` (`injectManifest`), `workbox-core`, `workbox-precaching`, `workbox-routing` `^7.4.1` |
| Push / email | Firebase Cloud Messaging (Web Push), Resend HTTP API (με `fetch`, χωρίς SDK) |
| Εισαγωγή αρχείων | `pdfjs-dist ^6.4.299`· το `.docx` διαβάζεται χωρίς βιβλιοθήκη (`src/lib/docx.ts`) |
| Client Firebase | `firebase ^13.1.0` |
| Linting / tests | `oxlint ^1.89.0`· `node --test` για unit tests· `playwright-core` με Chrome για σενάρια browser (ξεχωριστό package στο `tests/e2e/`) |
| Αποθετήριο | Git, branch `main`, private repo στο GitHub (`origin`) |
| Hosting / deploy | Firebase Hosting με SPA rewrite (`firebase.json`, `public: dist`). Project στο `.firebaserc`: `monteil-depot`. Στις 9/11/2026 το `monteil-depot.web.app` απαντά 404, άρα δεν φαίνεται deploy του Hosting. Τα δεδομένα της Firestore δεν ελέγχθηκαν |

## 3. Δομή φακέλων

```
StockTracer/
├─ src/
│  ├─ main.tsx, App.tsx          # εκκίνηση· AuthProvider > StockProvider > JobsProvider > MainContent
│  ├─ index.css                  # design tokens (@theme) και κλάσεις .panel, .btn, .input κ.λπ.
│  ├─ types/index.ts             # όλοι οι τύποι δεδομένων
│  ├─ context/
│  │  ├─ AuthContext.tsx         # σύνδεση, εγγραφή, κωδικοί, ρόλοι, συνεδρία
│  │  ├─ StockContext.tsx        # είδη, κινήσεις, αναφορές, παραγγελίες, βλάβες, Συχνά, toasts
│  │  └─ JobsContext.tsx         # έργα, εργασίες, μπουκάλια, φωτογραφίες
│  ├─ components/
│  │  ├─ MainContent.tsx         # κεντρική οθόνη, πλοήγηση με activeTab, λίστα Αποθέματος
│  │  ├─ Navbar.tsx              # header, καρτέλες, μενού χρήστη, ένδειξη «Χωρίς σύνδεση»
│  │  ├─ LoginScreen             # είσοδος (email, κωδικός, «Ξέχασα τον κωδικό μου»)
│  │  ├─ StockCard, SearchAndCategoryChips, HorizontalScroller, CompactStatsStrip, LowStockStrip
│  │  ├─ ItemDetailSheet, ItemModal, ImportModal   # καρτέλα είδους, φόρμα είδους, εισαγωγή αρχείου
│  │  ├─ OrderListView, FaultsView, MovementsLogView, AccessCodesView, NotificationSettingsView
│  │  ├─ JobsView, JobEntryPage, JobCheckinStep, JobProductPicker, JobSizeSheet, JobCheckoutStep, JobSummaryStep, JobParts, JobPhoto   # καταχώρηση εργασίας
│  │  ├─ JobDetailsSheet         # λεπτομέρειες εργασίας, μόνο για ανάγνωση, κοινές για τους δύο ρόλους
│  │  ├─ JobsAdminView           # διαχείριση εργασιών, έργων, κατανάλωσης (από το μενού χρήστη)
│  │  ├─ ToastContainer, InstallBanner
│  │  └─ NumpadModal             # δεν χρησιμοποιείται (ενότητα 13)
│  └─ lib/
│     ├─ firebase.ts             # init Firebase, emulators, firebaseReady
│     ├─ firestorePaths.ts       # όλες οι διαδρομές Firestore του client
│     ├─ stockStatus.ts          # κατάσταση/τύπος είδους, κείμενα αναφορών, helpers λίστας
│     ├─ consumption.ts          # κατανάλωση, μορφή ποσότητας, ανωμαλία, βήματα, πρόχειρο, JOB_CONFIG
│     ├─ measure.ts              # τρόπος μέτρησης: Υγρό, Τεμάχιο, Εξοπλισμός, και ο κανόνας αρχικής τιμής
│     ├─ jobDrafts.ts            # κλειδιά και ανάγνωση/εγγραφή όσων κρατά η συσκευή για την καταχώρηση
│     ├─ jobPhotos.ts            # φωτογραφίες στο IndexedDB, συμπίεση
│     ├─ search.ts, categories.ts, roles.ts, useOnlineStatus.ts
│     ├─ importFile.ts, pdf.ts, docx.ts   # εισαγωγή CSV/JSON/PDF/Word
│     └─ pushNotifications.ts    # εγγραφή συσκευής για Web Push
├─ sw/sw.ts                      # service worker: precache, εμφάνιση push, πάτημα ειδοποίησης
├─ functions/
│  ├─ src/index.ts               # διαχείριση χρηστών (callables Διαχειριστή)
│  ├─ src/create-org.ts          # δημιουργία οργανισμού (script create-organization και e2e)
│  ├─ src/org-logic.ts           # καθαρή λογική: orgId, email, ονόματα
│  ├─ src/cleanup-legacy.ts      # καθαρισμός παλιών δεδομένων σύνδεσης (script cleanup-legacy)
│  ├─ src/notifications.ts       # trigger, προγραμματισμένη εργασία, αποστολή push/email
│  ├─ src/notify-logic.ts        # καθαρή λογική ειδοποιήσεων και κείμενα/templates
│  ├─ src/jobs.ts, jobs-logic.ts # trigger υποβολής εργασίας, ανωμαλία
│  ├─ src/shared.ts              # init admin, ρόλοι, requireMember/requireAdmin
│  ├─ src/paths.ts               # όλες οι διαδρομές Firestore του server και των scripts
│  └─ scripts/                   # create-organization, set-role, seed-products, delete-organization, migrate-emails, cleanup-legacy, target.mjs (.mjs, χειροκίνητα)
├─ scripts/start-local.mjs       # τοπική εκκίνηση με ένα πάτημα
├─ tests/consumption.test.ts     # unit tests κατανάλωσης και ανωμαλίας
├─ tests/pdf-import.test.ts      # εισαγωγή PDF/CSV/JSON/Word, με το tests/fixtures/katalogos-dokimi.pdf
├─ tests/paths.test.ts           # καμία διαδρομή Firestore με το χέρι· client, server και rules δείχνουν τις ίδιες συλλογές
├─ tests/e2e/                    # σενάρια browser (npm run test:e2e, οδηγίες στο README)
├─ public/                       # εικονίδια PWA
├─ firestore.rules, storage.rules # κανόνες ασφαλείας
├─ firebase.json, firebase.test.json, .firebaserc   # Firebase (κανονικό και δοκιμαστικό σετ emulators)
├─ vite.config.ts, tsconfig*.json, .oxlintrc.json, index.html
├─ Εκκίνηση Monteil Depot.cmd      # καλεί το scripts/start-local.mjs
├─ .env.example, .env.emulator   # πρότυπο και ρυθμίσεις emulators
└─ README.md, AGENTS.md          # τεκμηρίωση και οδηγίες
```

## 4. Μοντέλο δεδομένων

Η Firestore δεν έχει schema ή migrations. Οι τύποι ορίζονται στο `src/types/index.ts`, η μετατροπή
εγγράφων στα contexts, και οι περιορισμοί στο `firestore.rules`. Κάθε εγκατάσταση ξεκινά από άδεια βάση.

**Διαδρομές.** Όλες οι συλλογές της ενότητας είναι μέσα σε έναν οργανισμό: `organizations/{orgId}/items/{id}`,
`organizations/{orgId}/movements/{id}` κ.ο.κ. Στο root υπάρχει μόνο το `organizations/{orgId}`· κάθε άλλη διαδρομή του root (και τα παλιά `orgCodes`, `loginAttempts`) απορρίπτεται από τα rules. Οι διαδρομές φτιάχνονται μόνο στο
`src/lib/firestorePaths.ts` (client) και στο `functions/src/paths.ts` (server, scripts), και πετούν σφάλμα χωρίς έγκυρο
οργανισμό (το ελέγχει το `tests/paths.test.ts`). Ο οργανισμός έρχεται πάντα από το claim του token, ποτέ από το αίτημα.

### `accessCodes/{id}` — χρήστες (γράφει μόνο ο server)
`id` = uid του Firebase Auth. Πεδία: `label: string`, `email: string`, `role: 'admin' | 'worker'` (κενό/άγνωστο =
worker), `createdAt: number`, `orgId: string`. Παλιοί χρήστες μπορεί να μην έχουν `email` (δεν μπορούν να συνδεθούν· `migrate-emails`).

### `items/{id}` — είδη
| Πεδίο | Τύπος | Σημείωση |
|---|---|---|
| `name`, `category`, `unit`, `location` | string | Το `location` είναι θέση στην αποθήκη, όχι έργο |
| `description`, `supplier` | string, προαιρετικά | |
| `kind` | `'consumable' \| 'machine'` | Το γράφουν πάντα η φόρμα και η εισαγωγή (η κατηγορία «Μηχανήματα» προτείνει μηχάνημα). Χωρίς αυτό: αναλώσιμο |
| `quantity`, `minQuantity` | number | Πληροφοριακά· δεν καθορίζουν την κατάσταση |
| `status` | `'none' \| 'low' \| 'out'` | Τη δηλώνει ο χρήστης |
| `statusBy`, `statusAt`, `statusReportId` | string, Timestamp, string | Τρέχουσα αναφορά· `statusReportId` → `movements` |
| `orderedBy`, `orderedAt` | string, Timestamp | Εκκρεμής παραγγελία |
| `faultDescription`, `faultBy`, `faultAt`, `faultReportId` | string, string, Timestamp, string | Ανοιχτή βλάβη μηχανήματος |
| `packageSizeMl`, `usageActive` | number, boolean | Προαιρετικά. Με συσκευασία: ένα πάτημα στην καταχώρηση. Ενεργό: φαίνεται χωρίς αναζήτηση |
| `measureMode` | `'liquid' \| 'piece' \| 'equipment'` | Προαιρετικό. Χωρίς αυτό: Υγρό. Τη γράφουν η φόρμα και η εισαγωγή |
| `updatedAt`, `updatedBy` | Timestamp, string | |

Το `pending` του τύπου `StockItem` υπάρχει μόνο στο UI (Firestore `hasPendingWrites`).

### `movements/{id}` — ιστορικό (δεν διαγράφονται)
`itemId` → `items`, `itemName`, `type`, `amount`, `quantityBefore`, `quantityAfter`, `note?`, `userId`
→ `accessCodes`, `userDisplayName`, `timestamp`, `status?`, `previousStatus?`, `previousStatusBy?`,
`previousReportId?`, `undone?`.
Τιμές `type`: `προσθήκη`, `χρήση`, `διόρθωση`, `αναφορά`, `παραγγελία`, `παραλαβή`, `βλάβη`,
`επισκευή`, `ακύρωση`, `αφαίρεση`.

### `locations/{id}` — έργα (στο UI «Έργο»)
`name`, `address`, `active: boolean`, `createdAt`, `createdBy?` (μόνο σε όσα φτιάχνει η καταχώρηση,
με id `project-<κανονικοποιημένο όνομα>`).

### `jobs/{id}` — εργασίες
`locationId` → `locations`, `locationName`, `locationAddress` (αντίγραφα), `workerId` →
`accessCodes`, `workerName`, `status: 'assigned' | 'in_progress' | 'submitted'`, `createdAt`,
`checkinAt?`, `checkoutAt?`, `checkoutPhotoPath?` (διαδρομή στο Storage, ποτέ URL), `photoPending?`, `workerNote?`, `updatedAt?`.
Γράφονται μόνο από τον server: `totals`, `anomaly`, `anomalies[]`
(`productId`, `productName`, `consumed`, `average`), `incompleteBottles`, `missingPhoto` (`true` μόνο
με `requireCheckoutPhoto: true`· τώρα είναι `false` και ο client δεν το διαβάζει).

### `jobConsumables/{id}` — ένα έγγραφο ανά μπουκάλι ή τεμάχιο
`jobId` → `jobs`, `workerId`, `locationId`, `productId` → `items`, `productName`,
`packageSizeSnapshot` (ml: του είδους, ή ακέραιο 50–20000 από τον εργάτη αν το είδος δεν έχει
συσκευασία), `remainingFraction: 1 | 0.75 | 0.5 | 0.25 | 0 | null`,
`consumedAmount: number | null` (ml), `createdAt`, `updatedAt?`.
Στα τεμάχια: `measureMode: 'piece'`, `packageSizeSnapshot: 0`, `remainingFraction` 1 (επέστρεψε) ή 0 (τελείωσε),
`consumedAmount` 0 ή 1. Χωρίς `measureMode` το έγγραφο είναι μπουκάλι, άρα οι παλιές εργασίες δεν αλλάζουν.

### `locationStats/{locationId}` — μόνο server
`products: { [productId]: number[] }` (έως 10 τελευταίες καταναλώσεις, μόνο υγρά), `jobIds: string[]` (έως 100).

### `itemPrices/{itemId}` — μόνο Διαχειριστής
`price: number` (€ ανά συσκευασία, χωρίς ΦΠΑ), `updatedAt`, `updatedBy`. Ξεχωριστά από το `items`, που το διαβάζουν όλοι.

### `jobCosts/{jobId}` — το γράφει μόνο ο server, το διαβάζει μόνο ο Διαχειριστής
Snapshot της υποβολής: `workerId`, `workerName`, `locationId`, `locationName`, `checkoutAt`, `costTotal: number | null`,
`uncosted` και `products[]` (`productId`, `productName`, `consumed`, `price`, `packageSizeMl`, `cost`, `measure?`). Ξεχωριστά από
το `jobs`, που το διαβάζει και ο Εργάτης. Υγρό: ποσότητα × τιμή / επίσημο μέγεθος. Τεμάχιο (`measure: 'piece'`, `consumed` = πόσα
τελείωσαν): ολόκληρη η τιμή για όσα τελείωσαν, 0 αν κανένα, `null` αν τελείωσε και δεν έχει τιμή.

### `organizations/{id}` — μόνο server
`name`, `active`, `createdAt`. Το φτιάχνει μόνο το script `create-organization`, μαζί με τον πρώτο Διαχειριστή. Το `orgId` μπαίνει
στο claim του λογαριασμού Auth, και κάθε `accessCodes/{id}` έχει `orgId`. (Παλιές βάσεις μπορεί να έχουν και πεδίο `code`:
το σβήνει το `cleanup-legacy`.)

### `userPrefs/{uid}`
`favorites: string[]` (ids ειδών, έως 500).

### `notificationSettings/{uid}` — μόνο Διαχειριστές
`email`, `instantOut: { push, email }`, `dailySummary: { push, email, time }`, `tokens: string[]` (έως
20), `updatedAt`, `lastSummaryDate` (το γράφει ο server).

### `notificationLog/{id}` — μόνο server
`kind` (`instant-out`, `daily-summary`, `test`), `channel` (`push`, `email`), `status`, `detail`,
`uid`, `recipient`, `title`, `at`.

### Firebase Storage
`organizations/{orgId}/jobPhotos/{uid}/{jobId}/checkout.jpg`. Η εργασία κρατά τη **διαδρομή** (`jobs.checkoutPhotoPath`), ποτέ
download URL, και η εικόνα κατεβαίνει με `getBlob`, ώστε κάθε λήψη να περνά από τα `storage.rules`: γράφει μόνο ο ίδιος
(εικόνες έως 10 MB), διαβάζουν ο ίδιος και οι Διαχειριστές του οργανισμού (ρόλος από τη Firestore), κανείς δεν σβήνει.
Κάθε άλλη διαδρομή απορρίπτεται. Στην παραγωγή το `getBlob` θέλει CORS στον κάδο (README, «Deploy»).

### Στη συσκευή
- **Κοινά:** `stocktracer_last_name`, `stocktracer_pwa_banner_seen`, `stocktracer_push_token_v1`,
  `stocktracer_job_draft_v2_<jobId>` (σχόλιο), `stocktracer_job_project_v1_<uid>` (ανοιχτό έργο),
  `stocktracer_job_checkin_v2_<uid>_<projectId>` (πρόχειρο check-in, μέχρι την «Έναρξη εργασίας»),
  `stocktracer_job_sizes_v1` (τελευταίο μέγεθος ανά είδος χωρίς συσκευασία).
- **IndexedDB:** `stocktracer_job_photos` (φωτογραφίες που δεν έχουν ανέβει).

## 5. Χρήστες και ρόλοι

**Σύνδεση:** email + κωδικός στο `LoginScreen` → `AuthContext.login` → `signInWithEmailAndPassword` (Firebase Auth). Ο λογαριασμός
έχει claim `{ orgId }` και έγγραφο `organizations/{orgId}/accessCodes/{uid}`· ρόλος, όνομα και email διαβάζονται από το έγγραφο.
«Ξέχασα τον κωδικό μου» → `sendPasswordResetEmail` (ουδέτερη απάντηση). Η συνεδρία δεν λήγει: τελειώνει με αποσύνδεση ή
διαγραφή του χρήστη.

**Νέος οργανισμός:** μόνο με το script `create-organization` (`functions/src/create-org.ts`): οργανισμός και πρώτος Διαχειριστής
με email και κωδικό (ο κωδικός ζητείται από το πληκτρολόγιο). Δεν υπάρχει δημόσια εγγραφή. Οι υπόλοιποι προστίθενται από τη
σελίδα «Χρήστες» (`createAccessCode`: όνομα, email, κωδικός, ρόλος· προεπιλογή `worker`).

**Κωδικοί:** τους κρατά μόνο το Firebase Auth· δεν ανακτώνται. Ο Διαχειριστής ορίζει νέο (`resetAccessCode`) ή στέλνει email
επαναφοράς. Δεν υπάρχει δικός μας έλεγχος ή rate limit (το κάνει το Auth).

**Ρόλοι:**
| Ενέργεια | Εργάτης (`worker`) | Διαχειριστής (`admin`) |
|---|---|---|
| Προβολή Αποθέματος, αναφορά έλλειψης ή βλάβης, «Συχνά» | ✓ | ✓ |
| Αναίρεση αναφοράς | Μόνο δικής του, έως 10″ στον server (5″ στο UI) | ✓ |
| Καταχώρηση εργασιών, νέο έργο με όνομα | Μόνο δικές του εργασίες | ✓ |
| Είδη (δημιουργία, αλλαγή, διαγραφή, εισαγωγή) | — | ✓ |
| Παραγγελία, Βλάβες, Ιστορικό, Ακύρωση αναφοράς | — | ✓ |
| Χρήστες και ρόλοι, ανάθεση εργασιών, αναφορά κατανάλωσης, ρυθμίσεις ειδοποιήσεων | — | ✓ |
| Τιμές ειδών και κόστος εργασιών | — | ✓ |

**Έλεγχος δικαιωμάτων:**
- `firestore.rules`: `isMember`, `isAdmin` (ο ρόλος διαβάζεται από το έγγραφο σε κάθε αίτημα), `isOwnReport`, `isOwnUndo`, `isOwnFault`, `isOwnNewJob`.
- `storage.rules`: ο χρήστης γράφει μόνο στον φάκελό του.
- `functions/src/shared.ts`: `requireMember`, `requireAdmin` στις callables.
- UI: `isAdmin` στο `AuthContext`, μόνο για απόκρυψη.
- Ο ρόλος στο token είναι μόνο αρχική τιμή για το UI.

**Διαγραφή χρήστη:** `deleteAccessCode` σβήνει `accessCodes`, `userPrefs`,
`notificationSettings` και τον χρήστη Auth. Ο listener στο `AuthContext` αποσυνδέει τις ανοιχτές
συσκευές. Ο τελευταίος Διαχειριστής δεν διαγράφεται ούτε υποβιβάζεται.

## 6. Σελίδες / Οθόνες

Δεν υπάρχει router: η πλοήγηση γίνεται με το `activeTab` στο `MainContent.tsx`, με μόνη εξαίρεση το
`/?tab=<όνομα>` κατά το άνοιγμα. Ο Εργάτης μπορεί να δει μόνο `stock` και `jobs`.

| Οθόνη | Component | Τι κάνει | Πρόσβαση |
|---|---|---|---|
| Σύνδεση | `LoginScreen` | Όνομα, numpad κωδικού | Εκτός σύνδεσης |
| Απόθεμα (`stock`) | `MainContent`, `StockCard` κ.ά. | Αναζήτηση (μόνο στο όνομα), κατηγορίες, φίλτρα, αναφορές, βλάβες, «Συχνά». Για Διαχειριστή: νέο είδος, εισαγωγή, μαζική διαγραφή | Όλοι |
| Καρτέλα είδους | `ItemDetailSheet` | Στοιχεία είδους. Για Διαχειριστή: ιστορικό, Επεξεργασία, Διαγραφή, Ακύρωση αναφοράς | Όλοι, με διαφορές |
| Φόρμα είδους | `ItemModal` | Νέο είδος ή επεξεργασία, με τιμή χωρίς ΦΠΑ και «Τρόπο μέτρησης» | Διαχειριστής |
| Εισαγωγή | `ImportModal` | CSV, JSON, PDF, Word· Προσθήκη ή Αντικατάσταση. Προεπισκόπηση με τιμές, μεγέθη (διορθώνονται), ενότητες, ύποπτα και αγνοημένα | Διαχειριστής |
| Εργασίες (`jobs`) | `JobsView` → `JobEntryPage` | Πεδίο «Έργο» και τρία βήματα: `JobCheckinStep` (τι παίρνω), `JobCheckoutStep` (πόσο έμεινε, φωτογραφία), `JobSummaryStep` (σύνολα, σχόλιο, υποβολή). Ίδια για όλους τους ρόλους | Όλοι |
| Τρόπος μέτρησης | `ItemModal`, `lib/measure.ts` | Υγρό, Τεμάχιο («Τελείωσε;», ολόκληρη η τιμή) ή Εξοπλισμός (εκτός καταχώρησης) | Διαχειριστής |
| Τελευταία υποβολή | `LastSubmissionCard` (`JobEntryPage`) | Μία κάρτα, κλειστή από προεπιλογή: έργο, ώρα, πλήθος προϊόντων, τι επιστρέφει. Ανοιχτή: τα είδη, ποια τελείωσαν, κουμπί «Λεπτομέρειες» | Όλοι, δικές τους εργασίες |
| Λεπτομέρειες εργασίας | `JobDetailsSheet` | Μόνο για ανάγνωση: ώρες, διάρκεια, κάρτες μπουκαλιών και τεμαχίων, σύνολα, κόστος (μόνο Διαχειριστής), φωτογραφία σε πλήρη οθόνη, σχόλιο, ανωμαλία. Ανοίγει από την ανοιχτή κάρτα «Τελευταία υποβολή», τις «Ολοκληρωμένες» και, για Διαχειριστή, από τις λίστες του | Εργάτης: δικές του· Διαχειριστής: όλες |
| Εργασίες (`jobsAdmin`, από το μενού) | `JobsAdminView` | Ανάθεση, λίστα και λεπτομέρειες εργασιών | Διαχειριστής |
| Έργα (`projects`, από το μενού) | `JobsAdminView` | Προσθήκη και (απ)ενεργοποίηση έργων | Διαχειριστής |
| Κατανάλωση (`usage`, από το μενού) | `JobsAdminView` | Αναφορά ανά προϊόν, έργο, εργάτη (ml και «τεμ. τελείωσαν / επέστρεψαν»), κόστος χωρίς ΦΠΑ ανά έργο και εργάτη, φίλτρο Από/Έως, εργασίες με ένδειξη, και «Μεγέθη από εργάτες» (ορισμός συσκευασίας στο είδος) | Διαχειριστής |
| Παραγγελία (`orders`) | `OrderListView` | «Προς παραγγελία», «Αναμένεται παραλαβή», αφαίρεση, αντιγραφή, CSV | Διαχειριστής |
| Βλάβες (`faults`) | `FaultsView` | Ανοιχτές βλάβες, «Επισκευάστηκε» | Διαχειριστής |
| Ιστορικό (`movements`) | `MovementsLogView` | Κινήσεις με αναζήτηση και φίλτρα | Διαχειριστής |
| Κωδικοί (`codes`, από το μενού) | `AccessCodesView` | Προσθήκη, ρόλος, νέος κωδικός, διαγραφή | Διαχειριστής |
| Ειδοποιήσεις (`settings`, από το μενού) | `NotificationSettingsView` | Ρυθμίσεις ειδοποιήσεων | Διαχειριστής |

## 7. API / Backend λογική

Δεν υπάρχει REST API. Όλες οι callables είναι HTTPS onCall (POST μέσω του Firebase SDK).

### Callable functions
| Function | Αρχείο | Δικαίωμα | Τι κάνει | Τι αλλάζει |
|---|---|---|---|---|
| `createAccessCode` | `functions/src/index.ts` | Admin | Νέος χρήστης: `{ label, email, password, role }` | Auth (λογαριασμός + claim `orgId`), `accessCodes` |
| `setAccessCodeRole` | `index.ts` | Admin | Αλλαγή ρόλου (όχι του εαυτού, όχι του τελευταίου Διαχειριστή) | `accessCodes` |
| `setAccessCodeEmail` | `index.ts` | Admin | Αλλαγή email χρήστη | Auth, `accessCodes` |
| `resetAccessCode` | `index.ts` | Admin | Νέος κωδικός χρήστη, ακυρώνει τα refresh tokens | Auth |
| `deleteAccessCode` | `index.ts` | Admin | Διαγραφή χρήστη (όχι του εαυτού, όχι του τελευταίου Διαχειριστή) | `accessCodes`, `userPrefs`, `notificationSettings`, Auth |
| `sendSummaryNow` | `notifications.ts` | Admin | Σύνοψη τώρα στον ίδιο | `notificationLog` |
| `sendTestNotification` | `notifications.ts` | Admin | Δοκιμαστική ειδοποίηση στον ίδιο | `notificationLog` |

### Triggers και προγραμματισμένες εργασίες
| Function | Πότε | Τι κάνει | Τι αλλάζει |
|---|---|---|---|
| `notifyOnOutReport` | Δημιουργία στο `movements`, μόνο `αναφορά` + `out` | Ειδοποιεί Διαχειριστές, εκτός από αυτόν που ανέφερε | `notificationLog`, `notificationSettings.tokens` |
| `dailySummary` | Κάθε 15 λεπτά, ώρα Ελλάδας | Σύνοψη σε όσους είναι η ώρα τους | `notificationLog`, `lastSummaryDate` |
| `onJobSubmitted` (`jobs.ts`) | Ενημέρωση `jobs`, όταν γίνει `submitted` | Σύνολα, ανωμαλία και ιστορικό έργου (μόνο υγρά), snapshot κόστους (υγρά και τεμάχια) | `jobs`, `locationStats`, `jobCosts` |

### Απευθείας εγγραφές του client στη Firestore (ελέγχονται από τα rules)
- **`StockContext`:** `addItem`, `importItems`, `updateItem`, `deleteItem(s)`, `reportStatus`, `undoReport`, `markOrdered`, `markReceived`, `reportFault`, `markRepaired`, `cancelReport`, `removeFromOrder`, `undoRemoveFromOrder`, `toggleFavorite`.
- **`JobsContext`:** `addLocation`, `setLocationActive`, `addJob`, `deleteJob`, `createProject`, `startJob`, `addBottle`, `removeBottle`, `setRemaining`, `saveCheckoutPhoto` (και ανέβασμα στο Storage), `submitJob`.
- **`NotificationSettingsView`, `pushNotifications.ts`:** `notificationSettings`.

### Scripts διαχείρισης (Admin SDK, χειροκίνητα)
- `functions/scripts/create-organization.mjs`: νέος οργανισμός με τον πρώτο Διαχειριστή (`--org` όνομα, `--name`, `--email`, κωδικός από το πληκτρολόγιο), με `--dry-run`.
- `functions/scripts/set-role.mjs`: αλλαγή ρόλου μέσα σε έναν οργανισμό (`--org <id>`).
- `functions/scripts/seed-products.mjs`: 4 αρχικά προϊόντα σε έναν οργανισμό (`--org <id>`), χωρίς διπλές εγγραφές.
- `functions/scripts/delete-organization.mjs`: διαγραφή οργανισμού (`--org <id>`, `--dry-run`).
- `functions/scripts/migrate-emails.mjs`: παλιοί χρήστες χωρίς email → email με το ίδιο uid (`--export`, `--dry-run`, `--no-links`).
- `functions/scripts/cleanup-legacy.mjs`: σβήνει τα παλιά `orgCodes`, `loginAttempts`, `nameIndex`, πεδίο `code` (`--dry-run`).
- `functions/scripts/target.mjs`: πού γράφει ένα script (emulator μόνο με τις δύο μεταβλητές, παραγωγή μόνο με ρητό
  `GCLOUD_PROJECT`), και το `--org`. Όσα scripts γράφουν σε υπάρχοντα οργανισμό δεν τρέχουν χωρίς `--org` (το ελέγχει το
  `tests/paths.test.ts`).

## 8. Ειδοποιήσεις και email

### Μέσα στην εφαρμογή
- **Δεν υπάρχει κέντρο ειδοποιήσεων:** ούτε καμπανάκι ούτε λίστα ειδοποιήσεων. Το εικονίδιο `Bell` στο `Navbar.tsx` είναι μόνο το στοιχείο μενού προς τις ρυθμίσεις.
- **Toasts:** μόνο προσωρινά μηνύματα, χωρίς πίνακα στη βάση. `showToast`, `toasts` στο `StockContext.tsx`, εμφάνιση στο `ToastContainer.tsx`. Tones: `ok`, `pending`, `info`, `error`. Το `trackSave` δείχνει επιτυχία μόνο όταν επιβεβαιώσει ο server.
- **Ενδείξεις:** αριθμοί στις καρτέλες Παραγγελία και Βλάβες (`Navbar.tsx`), μπάρα ελλείψεων (`LowStockStrip.tsx`), μήνυμα «Χωρίς σύνδεση» (`useOnlineStatus`). Ενημερώνονται ζωντανά με `onSnapshot`, χωρίς polling.

### Web Push
- **Υπηρεσία:** Firebase Cloud Messaging, με data messages που εμφανίζει ο δικός μας service worker.
- **Κώδικας:** `functions/src/notifications.ts` (`sendPush`), `src/lib/pushNotifications.ts` (εγγραφή συσκευής), `sw/sw.ts` (εμφάνιση και πάτημα).
- **Tokens:** `notificationSettings/{uid}.tokens`, έως 20 συσκευές. Τα άκυρα αφαιρούνται από τον server.
- **iPhone:** ο κώδικας απαιτεί εγκατεστημένη εφαρμογή στην αρχική οθόνη (μήνυμα για iOS 16.4+).
- **Πάτημα:** ανοίγει `/?tab=orders`, ή στέλνει μήνυμα `open-url` σε ανοιχτή εφαρμογή.

### Email
- **Υπηρεσία:** Resend, με `fetch` στο `https://api.resend.com/emails` (`sendEmail` στο `functions/src/notifications.ts`), χωρίς SDK.
- **Αποστολέας:** `EMAIL_FROM`, με προεπιλογή διεύθυνση δοκιμών του Resend, αν δεν έχει οριστεί.
- **Templates (inline, με `htmlPage` και `escapeHtml` στο `functions/src/notify-logic.ts`, όχι ξεχωριστά αρχεία):**
  - `buildInstantOut`: θέμα «Τελείωσε: <είδος>»
  - `buildSummary`: θέμα «Σύνοψη ελλείψεων: …», με «Προς παραγγελία» και «Αναμένουν παραλαβή»
  - δοκιμαστικό μήνυμα μέσα στο `sendTestNotification`
- Κάθε email έχει κείμενο και HTML. Χωρίς κλειδί δεν στέλνεται και καταγράφεται ως `skipped-no-key`.

### Ρυθμίσεις και παραλήπτες
Σελίδα `NotificationSettingsView.tsx` (μενού χρήστη → «Ειδοποιήσεις», μόνο Διαχειριστής).
- **Παραλήπτες:** όλοι οι χρήστες με `role: 'admin'`. Κάθε Διαχειριστής ρυθμίζει μόνο τον εαυτό του. Δεν υπάρχουν εξωτερικοί παραλήπτες ή λίστα.
- **Επιλογές:** Push/Email ανά τύπο, ώρα σύνοψης ανά 15 λεπτά, διεύθυνση email, ενεργοποίηση push ανά συσκευή, κουμπιά «Δοκιμαστική ειδοποίηση» και «Αποστολή σύνοψης τώρα».
- **Προεπιλογές:** push ενεργό, email ανενεργό, σύνοψη 08:00.

### Γεγονότα που στέλνουν ειδοποίηση
| Γεγονός | Κανάλια | Παραλήπτες |
|---|---|---|
| Αναφορά «Τελείωσε» | Push και/ή email | Διαχειριστές, εκτός από αυτόν που ανέφερε |
| Ημερήσια σύνοψη ανοιχτών ελλείψεων (μόνο αν υπάρχουν) | Push και/ή email | Διαχειριστές, στην ώρα τους, μία φορά την ημέρα |
| «Δοκιμαστική ειδοποίηση», «Αποστολή σύνοψης τώρα» | Push και/ή email | Μόνο ο ίδιος |

### Γεγονότα που ΔΕΝ στέλνουν ειδοποίηση
- «Λίγο έμεινε» (εμφανίζεται μόνο στη σύνοψη)
- αλλαγή ποσότητας ή χαμηλή ποσότητα (η κατάσταση δεν υπολογίζεται από την ποσότητα)
- αναφορά βλάβης και «Επισκευάστηκε»
- ανωμαλία κατανάλωσης (μόνο ένδειξη μέσα στην εφαρμογή)
- υποβολή ή ανάθεση εργασίας
- νέα εγγραφή χρήστη
- παραγγελία και παραλαβή

### Κατάσταση υλοποίησης
**Υλοποιημένο στον κώδικα:** ρυθμίσεις ανά Διαχειριστή, άμεσο «Τελείωσε», ημερήσια σύνοψη, push, email, καταγραφή κάθε αποστολής στο `notificationLog`, καθαρισμός άκυρων tokens.

**Εξαρτάται από ρύθμιση (κατάσταση στην παραγωγή: Άγνωστο):**
- Το push θέλει `VITE_FIREBASE_VAPID_KEY`· χωρίς αυτό η σελίδα γράφει ότι δεν έχει ρυθμιστεί.
- Το email θέλει το secret `RESEND_API_KEY` και επιβεβαιωμένο domain για το `EMAIL_FROM`.
- Στους emulators το push δεν παραδίδεται (`skipped-emulator`).
- Από τον κώδικα δεν φαίνεται αν έχει γίνει πραγματική παράδοση push ή email.

**Μισό:** το `notificationLog` γράφεται, αλλά δεν υπάρχει οθόνη που να το δείχνει (φαίνεται μόνο στην Firestore Console).

**Λείπει:** κέντρο ειδοποιήσεων μέσα στην εφαρμογή, ειδοποιήσεις για τα γεγονότα της προηγούμενης λίστας, ειδοποιήσεις σε Εργάτες ή εξωτερικούς παραλήπτες.

## 9. Βασικές ροές

**Αναφορά έλλειψης:** `StockCard` → `StockContext.reportStatus` → αμέσως στην οθόνη και ένα batch (`items` + κίνηση `αναφορά`) → έλεγχος στα `firestore.rules` (`isOwnReport`, `isNewReport`) → `trackSave` → toast με «Αναίρεση» 5″ (`undoReport`). Το `out` πυροδοτεί το `notifyOnOutReport`.

**Πορεία έλλειψης:** `OrderListView` → `markOrdered` (κίνηση `παραγγελία`) → `markReceived` (κίνηση `παραλαβή`, κατάσταση `none`). Εναλλακτικά `removeFromOrder` από τη λίστα «Προς παραγγελία», ή `cancelReport` από το `ItemDetailSheet`.

**Προσθήκη είδους:** `MainContent` → `ItemModal` → `StockContext.addItem` → batch με το είδος και, αν η ποσότητα είναι > 0, κίνηση `προσθήκη`.

**Εισαγωγή αρχείου:** `ImportModal` → `lib/pdf.ts`, `lib/docx.ts` ή κείμενο → `lib/importFile.ts` (αναγνώριση στηλών, προεπισκόπηση με πλήθος ανά ενότητα, γραμμές που αγνοήθηκαν και ύποπτα ονόματα) → `StockContext.importItems` (Προσθήκη ή Αντικατάσταση). Στο PDF, κάθε γραμμή πίνακα με όνομα είναι ένα είδος, και ενώνεται με διπλανή γραμμή μόνο όταν περάσει τον έλεγχο συνέχειας (`continuesCells`). Η τιμή γράφεται στο `itemPrices`, πάντα χωρίς ΦΠΑ, και ο τρόπος μέτρησης βγαίνει από το `inferMeasureMode`.

**Βλάβη:** `StockCard` (υποχρεωτική περιγραφή, 3–200 χαρακτήρες) → `reportFault` (είδος + κίνηση `βλάβη`) → `FaultsView` → `markRepaired` (κίνηση `επισκευή`).

**Καταχώρηση εργασίας:**
1. `JobEntryPage`: επιλογή ή δημιουργία έργου (`createProject`). Χωρίς έργο τα βήματα είναι ανενεργά.
2. Βήμα 1, `JobCheckinStep`: όλα τα αναλώσιμα εκτός από τον εξοπλισμό (`groupCheckinProducts`) σε combobox (`JobProductPicker`), με `JobSizeSheet` για υγρό χωρίς συσκευασία. Τα τεμάχια μπαίνουν με ένα πάτημα, χωρίς ερώτηση για ml. Κάτω από την αναζήτηση μένουν μόνο τα επιλεγμένα, με −/+. Οι επιλογές είναι πρόχειρο στη συσκευή, ανά χρήστη και έργο. Η «Έναρξη εργασίας» καλεί `startJob`, που φτιάχνει εργασία ή ξεκινά την ανατεθειμένη, ορίζει το `checkinAt` και γράφει τα μπουκάλια.
3. Βήμα 2, `JobCheckoutStep`: υπόλοιπο ανά μπουκάλι ή «Τελείωσε;» Ναι/Όχι ανά τεμάχιο με `setRemaining`, προαιρετική φωτογραφία με `saveCheckoutPhoto` → `lib/jobPhotos.ts` → Storage. Κάθε πάτημα αποθηκεύεται. Το «Πίσω» ανοίγει το βήμα 1 για διόρθωση (`addBottle`, `removeBottle`). Η «Ολοκλήρωση» θέλει τιμή σε όλα τα μπουκάλια και δεν υποβάλλει.
4. Βήμα 3, `JobSummaryStep`: σύνολα, διάρκεια από το `checkinAt`, προειδοποίηση από το `locationStats` (μόνο υγρά), κόστος με τις τρέχουσες τιμές (μόνο Διαχειριστής), σχόλιο. Το «Επιστρέφουν στην αποθήκη» μετρά χωριστά μπουκάλια και τεμάχια.
5. `submitJob` → `functions/src/jobs.ts` (`onJobSubmitted`), και το ίδιο έργο ξεκινά από το βήμα 1.

Το βήμα προκύπτει από την κατάσταση της εργασίας (`jobStep`): χωρίς εργασία ή ανατεθειμένη → 1, `in_progress` → 2. Το βήμα 3 και η επιστροφή στο 1 είναι κατάσταση της οθόνης, οπότε μετά από reload η εργασία ανοίγει στο 2.

Αν ο server απορρίψει μπουκάλι (π.χ. ο Διαχειριστής όρισε άλλη συσκευασία όσο ο εργάτης ήταν εκτός σύνδεσης), το μπουκάλι χάνεται από την οθόνη και ο listener του `JobsContext` δείχνει toast λάθους, και μετά από επανεκκίνηση. Οι επιλογές δεν επανέρχονται στο πρόχειρο.

**Διαχείριση χρήστη:** `AccessCodesView` → `AuthContext` (`addCode`, `changeRole`, `resetCode`, `removeCode`) → callables.

**Χωρίς σύνδεση:** οι εγγραφές μένουν στη Firestore της συσκευής και στέλνονται μόλις επανέλθει η σύνδεση, η φωτογραφία μένει στο IndexedDB, και το `trackSave` δείχνει «θα αποθηκευτεί όταν επανέλθει η σύνδεση».

## 10. Environment variables

**Client (`src/lib/firebase.ts`, `src/lib/pushNotifications.ts`; αρχεία `.env`, `.env.emulator`):**
| Μεταβλητή | Αφορά |
|---|---|
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | Ρυθμίσεις Firebase. Χωρίς API key και project id η εφαρμογή δείχνει μόνο μήνυμα |
| `VITE_FIREBASE_VAPID_KEY` | Δημόσιο κλειδί Web Push |
| `VITE_FIREBASE_EMULATORS` | Σύνδεση με τους emulators |
| `VITE_EMULATOR_FIRESTORE_PORT`, `VITE_EMULATOR_AUTH_PORT`, `VITE_EMULATOR_FUNCTIONS_PORT`, `VITE_EMULATOR_STORAGE_PORT` | Θύρες για δεύτερο σετ emulators (δοκιμές) |

**Functions:**
| Μεταβλητή | Αφορά |
|---|---|
| `RESEND_API_KEY` | Secret για το Resend (`defineSecret`) |
| `EMAIL_FROM` | Αποστολέας email (`functions/.env`, τοπικά `functions/.env.local`) |
| `FUNCTIONS_EMULATOR` | Τη θέτει ο emulator· το push δεν παραδίδεται |

**Scripts:**
| Μεταβλητή | Αφορά |
|---|---|
| `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `GCLOUD_PROJECT`, `GOOGLE_APPLICATION_CREDENTIALS` | όλα τα `functions/scripts/*.mjs` (μέσω `target.mjs`) |
| `CHROME_PATH` | Σενάρια browser, αν το Chrome δεν είναι στην προεπιλεγμένη θέση των Windows |
| `LOCALAPPDATA`, `STOCKTRACER_AUTOSAVE_MS` | `start-local.mjs`: φάκελος δεδομένων και συχνότητα αποθήκευσης |

Στο project υπάρχουν `.env.example`, `.env.emulator`, `functions/.env.local`, `functions/.secret.local`. Δεν υπάρχουν `.env` ούτε `functions/.env`, οπότε οι ρυθμίσεις παραγωγής δεν βρίσκονται εδώ.

## 11. Εντολές

| Εντολή | Τι κάνει |
|---|---|
| `npm run dev` | Dev server (`vite`). Χωρίς `.env` δείχνει ότι λείπουν οι ρυθμίσεις |
| `npm run dev:emulator` | Dev server με `.env.emulator` |
| `npm run emulators` | Build functions και Firebase emulators, project `demo-stocktracer` (θέλει Java) |
| Διπλό κλικ στο `Εκκίνηση Monteil Depot.cmd` | `scripts/start-local.mjs`: emulators, εφαρμογή, browser. Δεδομένα και logs στο `%LOCALAPPDATA%\StockTracer` |
| `npm run build` | `tsc -b && vite build` |
| `npm run lint` | `oxlint` |
| `npm test` | `node --test tests/consumption.test.ts tests/pdf-import.test.ts tests/paths.test.ts tests/org.test.ts tests/create-org.test.ts` |
| `npm run test:e2e` | Σενάρια browser, μόνο στο δεύτερο σετ emulators. Περιμένει έως 2 λεπτά να ετοιμαστούν emulators, functions και εφαρμογές (`npm install --prefix tests/e2e` την πρώτη φορά, οδηγίες στο README) |
| `npm run preview` | Προεπισκόπηση του build |
| `npm run build --prefix functions` | Build των functions |
| `npm run create-organization --prefix functions -- --org "<οργανισμός>" --name "<Διαχειριστής>" --email <email>` | Νέος οργανισμός (με `--dry-run` χωρίς εγγραφή) |
| `npm run set-role --prefix functions -- --org "<id οργανισμού>" "<όνομα>" admin` | Αλλαγή ρόλου |
| `npm run seed-products --prefix functions -- --org "<id οργανισμού>"` | Αρχικά προϊόντα σε έναν οργανισμό |
| `npm run cleanup-legacy --prefix functions -- --dry-run` | Τι παλιά δεδομένα σύνδεσης υπάρχουν (χωρίς το `--dry-run`: τα σβήνει) |
| `firebase deploy` | Deploy hosting, rules, storage και functions (εντολή στο README, προαπαιτεί build) |

**Migrations:** δεν υπάρχουν.

**Δεύτερο σετ emulators για δοκιμές:** `firebase.test.json`, με τις οδηγίες στο `AGENTS.md`.

## 12. Συμβάσεις κώδικα

- **Components:** `src/components/`, ένα ανά αρχείο, PascalCase, named export `export const X: React.FC`.
- **Hooks / contexts:** `useAuth`, `useStock`, `useJobs` από το `src/context/`. Μόνο React Context και `useState`.
- **Πλοήγηση:** `activeTab`, όχι router.
- **Καθαρή λογική:** `src/lib/`, χωρίς React όπου γίνεται (π.χ. `stockStatus.ts`, `consumption.ts`). Στις functions, ξεχωριστά αρχεία `*-logic.ts`, χωρίς Firebase.
- **Κλήσεις στη βάση:** απευθείας Firebase SDK μέσα στα contexts, με `onSnapshot` για ανάγνωση και `writeBatch`, `updateDoc`, `setDoc` για εγγραφή. Τα components καλούν ενέργειες του context.
- **Optimistic UI:** αλλαγή στην οθόνη αμέσως, με `trackSave` για το μήνυμα.
- **Κινήσεις:** κάθε ενέργεια είδους γράφει `movements` στο ίδιο batch. Οι κινήσεις δεν διαγράφονται, μόνο σημειώνονται `undone`.
- **Στη συσκευή:** μόνο προτιμήσεις και πρόχειρα (ενότητα 4), ποτέ δεδομένα της εφαρμογής.
- **Ασφάλεια:** κάθε ενέργεια Διαχειριστή ελέγχεται στον server. Ό,τι γράφει μόνο ο server: `accessCodes`, `notificationLog`, `locationStats`, `jobCosts`.
- **Styling:** Tailwind με tokens του `src/index.css` (`bg-canvas`, `text-fg`, `border-line` κ.λπ.) και κλάσεις `.panel`, `.btn`, `.input`, `.label`, `.num`. Μόνο dark theme, mobile-first στα 360px, touch targets ≥ 44px.
- **Κείμενα:** ελληνικά, απευθείας στον κώδικα, χωρίς i18n. Τα σχόλια είναι κυρίως στα ελληνικά.
- **Τύποι:** `src/types/index.ts`, με `import type`. Strict TypeScript, `noUnusedLocals`.
- **Ίδιοι κανόνες σε client και server** διπλασιάζονται, γιατί οι functions χτίζονται ξεχωριστά: `JOB_CONFIG`, `bottleCost`, `productCost`, `costOfProducts` (τα ελέγχει το test), `normalizeLabel`, προεπιλογές ειδοποιήσεων, έλεγχος μηχανήματος.

## 13. Γνωστά προβλήματα / TODO

**Σχόλια TODO/FIXME:** δεν βρέθηκαν στον κώδικα.

**Κώδικας που δεν χρησιμοποιείται:**
- `src/components/NumpadModal.tsx`: δεν γίνεται import πουθενά.
- `adjustQuantity`, `setExactQuantity` στο `StockContext`: δεν τα καλεί κανένα component, άρα και το debounce κινήσεων που εξαρτάται από αυτά. Το `AGENTS.md` ζητά να μείνουν για μελλοντική χρήση.
- `IMPORT_TEMPLATE_CSV` (`importFile.ts`): αντικαταστάθηκε από το `buildImportTemplateCsv`.
- `.touch-btn` (`index.css`), `isValidStatus` (`firestore.rules`).
- `public/icons.svg`, `public/favicon.svg`: δεν βρέθηκαν αναφορές σε `src` ή `index.html`.
- `autoprefixer`, `postcss` στα dependencies: δεν βρέθηκε ρύθμιση ή χρήση τους.
- `jobs.totals`: το γράφει ο server, αλλά ο client δεν το διαβάζει.

**Μερικώς υλοποιημένο:**
- Αλλαγή ανάθεσης εργασίας: τα rules την επιτρέπουν, αλλά δεν υπάρχει UI.
- Αλλαγή ονόματος ή διεύθυνσης έργου: δεν υπάρχει UI. Μόνο προσθήκη και (απ)ενεργοποίηση.
- `notificationLog`: χωρίς οθόνη (ενότητα 8).
- Εργάτης χωρίς ανάθεση: μπορεί να ξεκινήσει εργασία μόνος του, οπότε η ανάθεση είναι προαιρετική.

**Περιορισμοί και ρίσκα στον κώδικα:**
- Η σύνδεση προστατεύεται από τα όρια του Firebase Auth (password policy, `too-many-requests`). Δεν υπάρχει App Check.
- Το αρχείο της φωτογραφίας μπορεί να αντικατασταθεί από τον εργάτη και μετά την υποβολή, με απευθείας κλήση, γιατί τα `storage.rules` δεν βλέπουν την κατάσταση της εργασίας.
- Υποβολή χωρίς τιμές περνά με απευθείας κλήση. Δεν απορρίπτεται, αλλά ο server τη σημειώνει (`incompleteBottles`). Μπουκάλι χωρίς τιμή μετρά ως 0 στο ιστορικό του έργου και χαμηλώνει τον μέσο όρο.
- Ο «Νέος κωδικός» δεν αποσυνδέει τις ήδη ανοιχτές συνεδρίες.
- Όρια φόρτωσης: Ιστορικό 150 κινήσεις, Διαχειριστής 500 εργασίες και 3000 μπουκάλια. Παλαιότερα δεν μετρούν στην αναφορά κατανάλωσης.
- Δεν υπάρχει error boundary.
- Unit tests για κατανάλωση, ανωμαλία, κόστος, τρόπο μέτρησης, εισαγωγή αρχείων, διαδρομές, οργανισμούς, ονόματα χρηστών και δημιουργία οργανισμού. Όχι για τη λογική ειδοποιήσεων (`notify-logic.ts`). Τα σενάρια browser δεν καλύπτουν το UI των Χρηστών, των Βλαβών και των ειδοποιήσεων, ούτε την «Αφαίρεση» από την παραγγελία: λίστα στο `docs/ORGANIZATIONS_PLAN.md`, «Κενά κάλυψης».
- **Ανενεργός οργανισμός:** η νέα σύνδεση απορρίπτεται, αλλά οι ήδη ανοιχτές συνεδρίες του συνεχίζουν (rules, callables και ανανέωση token δεν κοιτούν το `active`). Η λύση είναι στο «Σε αναμονή» του `docs/ORGANIZATIONS_PLAN.md`.
- Αν το `create-organization` κοπεί ανάμεσα στη δημιουργία του χρήστη Auth και στο transaction της Firestore, μένει ένας χρήστης Auth χωρίς έγγραφο κωδικού. Δεν μπορεί να συνδεθεί ούτε να διαβάσει τίποτα.
- Το `notifyOnOutReport` αγνοεί γεγονότα που φτάνουν στη function πάνω από 5' μετά την εγγραφή τους (`isFreshEvent`, με το `event.time`, όχι με την ώρα του εγγράφου): ένα «Τελείωσε» χωρίς δίκτυο ειδοποιεί όταν συγχρονιστεί, αλλά μια εκτέλεση που καθυστερήσει πάνω από 5' (π.χ. μετά από διακοπή του Cloud Functions) χάνεται χωρίς ειδοποίηση. Το `onJobSubmitted` δεν έχει όριο: είναι idempotent (ένα transaction, σημάδι το `jobCosts/{jobId}`), οπότε μια καθυστερημένη εκτέλεση δίνει σύνολα και κόστος, και μια επανάληψη δεν αλλάζει τίποτα. Το κόστος παίρνει τις τιμές της στιγμής που τρέχει, όχι της υποβολής.
- Ο κώδικας για συνεδρίες χωρίς claim `orgId` («Συνδέσου ξανά») μένει, για token που για οποιονδήποτε λόγο δεν έχει οργανισμό.

**Μικρές ασυνέπειες σε σχόλια:**
- `firestore.rules` γραμμή 11: περιέχει κυριολεκτικό `\n` μέσα στο σχόλιο.
- `MainContent.tsx`, σχόλιο πριν το `useEffect` του `open-url`: γράφει ότι ο Εργάτης μένει πάντα στο Απόθεμα, ενώ έχει και καρτέλα Εργασίες.
- `notify-logic.ts`: το σχόλιο του `isValidEmail` είναι πάνω από το `isMachineItem`.

---
Ημερομηνία δημιουργίας: 7 Νοεμβρίου 2026
