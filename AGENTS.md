# AGENTS.md — Monteil Depot

Οδηγίες για AI agents που δουλεύουν σε αυτό το repo. Διαβάστε το πριν από οποιαδήποτε αλλαγή.

## Τι είναι

Mobile-first PWA παρακολούθησης αποθέματος για εταιρεία καθαρισμού χώρων. Χρήση με ένα χέρι
από κινητό, μέσα σε αποθήκη. Όλο το UI είναι **στα ελληνικά**.

## Stack

- React 19 + TypeScript 7 (strict), Vite 8
- Tailwind CSS 4 (μέσω `@tailwindcss/vite`, χωρίς `tailwind.config.js`)
- Firebase 13 (Firestore + PWA caching), `vite-plugin-pwa`
- `lucide-react` για icons, `clsx` για conditional classes
- Linting: `oxlint` (όχι ESLint)

## Commands

```bash
npm run dev       # dev server στο http://localhost:5173
npm run build     # tsc -b && vite build  ← πρέπει να περνάει ΠΑΝΤΑ
npm run lint      # oxlint
npm test          # κατανάλωση, ανωμαλία, εισαγωγή αρχείων (node --test, θέλει Node ≥ 22.18)
npm run preview   # preview του build
npm run build --prefix functions   # build των Cloud Functions
npm run test:e2e                   # σενάρια browser (και `csp`: headers + παραβιάσεις CSP), μόνο στο δεύτερο σετ (README, «Δοκιμές στον browser»)
npm run emulators                  # Firebase emulators (project demo-stocktracer, θέλει Java)
npm run dev:emulator               # dev server συνδεδεμένος στους emulators (.env.emulator)
npm run preflight                  # πριν το deploy, μόνο ανάγνωση (docs/DEPLOY_CHECKLIST.md)
```

**Εκκίνηση με ένα πάτημα:** `Εκκίνηση Monteil Depot.cmd` (μόνο ASCII μέσα, CRLF — `.gitattributes`)
→ `scripts/start-local.mjs`: build functions, emulators, `vite --mode emulator`, browser. Δεδομένα
και logs στο `%LOCALAPPDATA%\StockTracer` (**όχι** στο έργο: μέσα στο OneDrive το export των
emulators αποτυγχάνει με EPERM — γι' αυτό και οι emulators τρέχουν με cwd εκεί και `--config`).
Autosave κάθε 2' (export σε `.tmp` και μετά αντικατάσταση) + `--export-on-exit`. Το «Τρέχει»
βγαίνει μόνο μετά το «All emulators ready» (οι θύρες ανοίγουν πριν φορτώσουν οι functions), και
η θύρα της Vite ελέγχεται και σε `::1`.

**Δοκιμές χωρίς να αγγίξεις τα τοπικά δεδομένα του χρήστη:** αν τρέχει ήδη το κανονικό σετ
(θύρες 8080/9099/5001/5173), **μην** τρέχεις δοκιμές πάνω του ούτε να το κλείσεις. Σήκωσε δεύτερο
σετ με το `firebase.test.json` (Firestore 8180, Auth 9199, Functions 5101, χωρίς UI) —
`firebase emulators:start --config firebase.test.json --project demo-stocktracer` με cwd εκτός
OneDrive — και την εφαρμογή με `VITE_EMULATOR_FIRESTORE_PORT=8180 VITE_EMULATOR_AUTH_PORT=9199
VITE_EMULATOR_FUNCTIONS_PORT=5101 VITE_EMULATOR_STORAGE_PORT=9290 vite --mode emulator --port 5273`.
Μετά κλείσε μόνο αυτές τις θύρες.

Πριν παραδώσεις αλλαγή: `npm run build` και `npm run lint` καθαρά.

## Δομή

```
src/
  App.tsx                    # AuthProvider > StockProvider > MainContent
  main.tsx
  types/index.ts             # StockItem, StockStatus, StockMovement, AccessCode, SessionUser, FilterState
  lib/stockStatus.ts         # κατάσταση είδους (none/low/out): helpers για φίλτρα, counts, ταξινόμηση
  lib/roles.ts               # ρόλοι (Εργάτης/Διαχειριστής): ετικέτες, parseRole
  lib/search.ts              # αναζήτηση χωρίς τόνους, φίλτρο κατηγορίας / «Συχνά»
  lib/firebase.ts            # init + firebaseReady flag
  lib/firestorePaths.ts      # ΟΛΕΣ οι διαδρομές Firestore του client (dataCollection, dataDoc)
  lib/categories.ts          # DEFAULT_CATEGORIES/DEFAULT_UNITS + sortCategories
  lib/importFile.ts          # parser CSV/JSON, aliases, IMPORT_TEMPLATE_CSV
  context/AuthContext.tsx    # σύνδεση email/κωδικός, χρήστες (Διαχειριστής), συνεδρία χωρίς λήξη
  context/StockContext.tsx   # items/movements/categories state, debounce, optimistic UI
  components/                # MainContent + παρουσιακά components
                             # NumpadModal.tsx: ΑΧΡΗΣΤΟ — δεν το εισάγει κανένα component (έλεγχος 20/11/2026). Μην το χρησιμοποιείς χωρίς απόφαση· συντηρείται μόνο για το design system.
functions/src/index.ts       # Cloud Functions: διαχείριση χρηστών (createAccessCode, resetAccessCode, setAccessCodeRole/Email, deleteAccessCode)
functions/src/paths.ts       # ΟΛΕΣ οι διαδρομές Firestore του server και των scripts (θέλουν Node ≥ 22.18)
tests/e2e/paths.mjs          # οι διαδρομές Firestore των σεναρίων browser
functions/src/create-org.ts  # δημιουργία οργανισμού (η μόνη): script και e2e
functions/src/approve-signup.ts # έγκριση/απόρριψη/καθαρισμός αιτήσεων εγγραφής: καθαρή λογική, deps ως παράμετροι (χωρίς Firebase)
functions/scripts/signup-requests.mjs # list / approve / reject / cleanup των αιτήσεων (--dry-run· στο cleanup, στην παραγωγή, επιβεβαίωση με το id του project)
functions/src/signup-actions.ts # σύνδεση της έγκρισης/απόρριψης με Firestore/Auth (`createSignupActions`, `decidedBy: 'script' | 'email-link'`): ΜΙΑ υλοποίηση για το script και τη function· μην την αντιγράψεις
functions/src/signup-decision.ts # HTTPS `signupDecision`: κουμπιά «Έγκριση»/«Απόρριψη» του email νέας αίτησης. GET = μόνο σελίδα επιβεβαίωσης (ποτέ ενέργεια, λόγω email scanners)· η ενέργεια ΜΟΝΟ με POST. Λογική στο signup-decision-logic.ts, tokens στο signup-token.ts (HMAC-SHA256, uid + ενέργεια + λήξη 7 ημερών, secret `SIGNUP_ACTION_SECRET`, ποτέ στον κώδικα)· μία χρήση = η αίτηση πρέπει να είναι ακόμη `pending`
functions/src/org-logic.ts   # καθαρή λογική: έγκυρο orgId, email, cleanLabel/normalizeLabel, runEach
functions/src/cleanup-legacy.ts # καθαρισμός παλιών δεδομένων (orgCodes, loginAttempts, nameIndex, code)
functions/scripts/cleanup-legacy.mjs # το script του (--dry-run· στην παραγωγή επιβεβαίωση με το id του project)
functions/scripts/migrate-emails.mjs # παλιοί χρήστες → email με το ίδιο uid (--export, --dry-run, --no-links)
functions/scripts/create-organization.mjs # νέος οργανισμός + πρώτος Διαχειριστής με email (--dry-run)
functions/scripts/target.mjs  # πού γράφει ένα script (emulator ή παραγωγή), αλλιώς αρνείται
functions/scripts/set-role.mjs # αλλαγή ρόλου χρήστη (--org <id οργανισμού>, emulator ή παραγωγή)
tests/e2e/orgs.mjs           # οι οργανισμοί των σεναρίων, με τη λογική του create-org.ts
functions/scripts/seed-products.mjs # αρχικά προϊόντα εργασιών σε έναν οργανισμό (--org <id>, μόνο χειροκίνητα)
functions/src/email.ts       # ο ΜΟΝΑΔΙΚΟΣ αποστολέας email (Resend): ειδοποιήσεις, νέα αίτηση, script εγκρίσεων· μην φτιάξεις άλλον
functions/src/signup-notify.ts # email στον ιδιοκτήτη σε κάθε νέο signupRequests/{uid} (OWNER_NOTIFY_EMAIL, λογική στο signup-notify-logic.ts, ποτέ σφάλμα)
functions/src/delete-org.ts  # διαγραφή οργανισμού (η μόνη): δέντρο εγγράφων, Auth, Storage
functions/scripts/delete-organization.mjs # διαγραφή οργανισμού (--org <id>, --dry-run· στην παραγωγή επιβεβαίωση με το όνομα)
scripts/preflight.mjs        # έλεγχος πριν το deploy, ΜΟΝΟ ανάγνωση: branch, firebase use, .env, dist/, functions/lib
docs/DEPLOY_CHECKLIST.md     # βήματα του πρώτου deploy (monteil-depot), με έλεγχο ανά βήμα
cors.json                    # CORS του κάδου Storage: origins του monteil-depot, μόνο GET
firestore.rules              # security rules (ρόλοι, εργασίες)
storage.rules                # φωτογραφίες εργασιών
tests/                       # unit tests (npm test)
```

**Διαδρομές Firestore:** ποτέ με το χέρι (`doc(db, 'items', id)`, `db.collection('items')`). Κάθε νέα συλλογή
μπαίνει στα κεντρικά αρχεία και στα rules· το `tests/paths.test.ts` αποτυγχάνει αλλιώς.

### Σύνδεση με Firebase
Η σύνδεση γίνεται με **email + κωδικό** απευθείας στο Firebase Auth (`signInWithEmailAndPassword` στο `AuthContext`), και
ο κωδικός **δεν περνά ποτέ από δικό μας server ή έγγραφο**: τον κρατά μόνο το Auth. Κάθε χρήστης είναι λογαριασμός Auth με
claim `{ orgId }` (μόνο αυτό) και έγγραφο `organizations/{orgId}/accessCodes/{uid}` `{ label, email, role, createdAt, orgId }`
(`uid` = id του εγγράφου). Τα rules ελέγχουν ότι το έγγραφο υπάρχει (`isMember()`/`inOrg`): σβήνεται → το επόμενο αίτημα
παίρνει 403, ακόμη κι αν το token ισχύει. Ρόλος, όνομα και email διαβάζονται **από το έγγραφο**, όχι από το token.
Η σύνδεση με κωδικό οργανισμού + 4ψήφιο **έχει αφαιρεθεί** (απόφαση του χρήστη, 14/11/2026): δεν υπάρχουν πια `loginWithCode`,
`codes.ts`, scrypt hash, rate limit, `orgCodes`, `nameIndex`, `loginAttempts`. **Μην τα ξαναβάλεις.** Σε παλιές βάσεις μένουν
έγγραφα που δεν τα διαβάζει κανείς· τα σβήνει το script `cleanup-legacy` (μόνο αυτό τα αγγίζει, μέσω `LEGACY_*` στο `paths.ts`).
Τα ονόματα (`label`) δεν είναι μοναδικά στον server· η φόρμα «Χρήστες» ελέγχει διπλά ονόματα (`normalizeLabel`), ο
μοναδικός κωδικός είναι το email (το Auth το επιβάλλει).
**Οργανισμοί: πλήρες πλάνο, αποφάσεις και κατάσταση στο [`docs/ORGANIZATIONS_PLAN.md`](docs/ORGANIZATIONS_PLAN.md)· χρήστες και
σύνδεση στο [`docs/USER_REGISTRATION.md`](docs/USER_REGISTRATION.md).**
**Οργανισμοί:** `organizations/{id}` `{ name, active, createdAt }`, μόνο server. Το `orgId` μπαίνει στον **λογαριασμό** Auth
(`setCustomUserClaims`, από τα `createAccessCode`, `create-organization`, `migrate-emails`), ώστε να μένει σε κάθε
ανανέωση. Ο οργανισμός έρχεται **μόνο από το token**, ποτέ από το αίτημα (`requireMember`). Σφάλμα σύνδεσης: ίδιο μήνυμα
«Λάθος email ή κωδικός.» για λάθος κωδικό και άγνωστο email (και το Auth έχει email enumeration protection).
Σύνδεση χωρίς claim `orgId`: μία ανανέωση, και μετά ο `AuthContext` ακούει **μόνο** το δικό του `signupRequests/{uid}` (`signupStatus`
`pending|rejected|approved`, `rejectReason`): σε `approved` ανανεώνει το token (`getIdTokenResult(true)`, με λίγες επαναλήψεις) και μπαίνει· χωρίς
αίτηση αποσυνδέεται με «Ο λογαριασμός δεν έχει πρόσβαση». Όσο δεν υπάρχει `orgId` δεν υπάρχει `currentUser` ούτε listener σε `organizations/`.
**«Να παραμείνω συνδεδεμένος»:** `login(email, password, remember = true)` και `signup(…, remember)` καλούν `setPersistence` ΠΡΙΝ τη σύνδεση
(`indexedDBLocalPersistence`, η προεπιλογή του Auth, ώστε παλιές και νέες συνεδρίες να είναι στο ίδιο σημείο, ή `browserSessionPersistence`) και αποθηκεύουν την επιλογή στο `localStorage` με κλειδί `rememberMe` (μόνο
`true`/`false`, ποτέ κωδικός). Το email της τελευταίας σύνδεσης (`stocktracer_last_name`, για την προσυμπλήρωση της
`LoginScreen`) γράφεται **μόνο** με `remember = true` (το γράφει το `login` του `AuthContext`)· με `false`, και στην αποσύνδεση ενός τέτοιου
χρήστη, σβήνεται. Με `false` το token και τα claims μένουν στο sessionStorage του Auth SDK (η εφαρμογή δεν γράφει claims
πουθενά), και στην αποσύνδεση περιμένει τις εκκρεμείς εγγραφές (3") και σβήνει την cache της Firestore (`terminate` + `clearIndexedDbPersistence` +
επαναφόρτωση)· αν οι εγγραφές δεν στάλθηκαν η cache μένει, για να μη χαθούν αναφορές.
Συσκευή με παλιά συνεδρία χωρίς claim και χωρίς δίκτυο: δεν αποσυνδέεται
(μένει μέσα χωρίς δεδομένα, `orgId: ''`, και κρίνεται μόλις επανέλθει το δίκτυο). Χωρίς δίκτυο ο οργανισμός, το όνομα και ο ρόλος
έρχονται από το token της συσκευής (`cachedClaims`). Μετά τη σύνδεση (online) το `loading` μένει true μέχρι το πρώτο snapshot
του δικού του `accessCodes/{uid}` (`ownCodePending`, fallback 10").
**Client μόνο μέσα στον οργανισμό** (βήμα 6): `dataCollection(db, orgId, …)`/`dataDoc(db, orgId, …)` στο `firestorePaths.ts`
φτιάχνουν μόνο `organizations/{orgId}/…` και πετούν σφάλμα χωρίς έγκυρο οργανισμό. Ο client δεν γράφει τίποτα στο root και διαβάζει
μόνο το δικό του `signupRequests/{uid}` (`signupRequestDoc`, χωρίς orgId): η ρητή λίστα `ROOT_ALLOWED` του `tests/paths.test.ts` είναι άδεια· το test αποτυγχάνει για κάθε
`doc(db…)`, `collection(db…)`, `collectionGroup` ή αναφορά Storage έξω από το `firestorePaths.ts`, και το `run-all` των
e2e για κάθε νέα συλλογή στο root εκτός από `organizations`.
**Rules ανά οργανισμό:** κάθε συλλογή έχει `match` **μόνο** μέσα στο `organizations/{orgId}`, με συναρτήσεις που παίρνουν
τον οργανισμό της διαδρομής (`org`): `inOrg` (claim = οργανισμός της διαδρομής και έγγραφο `accessCodes/{uid}` με το ίδιο
`orgId`), `isOrgAdmin` (ρόλος από το έγγραφο). Στο root το μόνο `match` είναι ο ίδιος ο οργανισμός· όλα τα άλλα (και τα
παλιά `orgCodes`, `loginAttempts`) απορρίπτονται (deny by default). Νέα συλλογή μπαίνει μέσα στον οργανισμό· το
`tests/paths.test.ts` και το σενάριο `org-isolation` (διαβάζει τη λίστα από τα rules, και ελέγχει 403 σε κάθε συλλογή του
root) αποτυγχάνουν αλλιώς. Storage: μόνο `organizations/{orgId}/jobPhotos/{uid}/…`, με ανάγνωση του ρόλου από τη Firestore
(cross-service).
**Functions ανά οργανισμό:** κάθε callable παίρνει `{ snap, orgId, store }` από το `requireMember`/`requireAdmin` και
διαβάζει/γράφει **μόνο** μέσω του `store` (`orgStore` στο `shared.ts`)· ποτέ `orgId` ή διαδρομή από το αίτημα, και ένα id
του αιτήματος ψάχνεται μόνο μέσα στο `store`. Το «τουλάχιστον ένας Διαχειριστής» μετρά μέσα στον οργανισμό. Τα triggers
ακούν `organizations/{orgId}/…` (`orgTriggerPath`). Το `notifyOnOutReport` αγνοεί γεγονότα που φτάνουν στη function
πάνω από 5' μετά την εγγραφή τους (`isFreshEvent`, **μόνο** με το `event.time`· ποτέ με πεδίο του εγγράφου όπως
`timestamp`, που μπορεί να είναι ώρες πίσω σε συσκευή χωρίς δίκτυο). Το `onJobSubmitted` **δεν** έχει όριο χρόνου: είναι
idempotent, γιατί όλες οι εγγραφές του (σύνολα/ανωμαλία στο `jobs`, `locationStats`, `jobCosts`) γίνονται σε ένα
transaction και το `jobCosts/{jobId}` είναι το σημάδι «ήδη μετρήθηκε». Μην γράψεις εκτός αυτού του transaction. Τα
ελέγχει το `org-functions` (με το `e2eRunJobSubmitted`, μόνο στους emulators). Η σύνοψη
τρέχει σε βρόχο στους ενεργούς οργανισμούς με `runEach`. Ο server δεν διαβάζει ούτε γράφει δεδομένα στο root
εκτός από το global `organizations`, χωρίς καμία άλλη εξαίρεση (λίστα `SERVER_ROOT_ALLOWED` άδεια). Τα παλιά triggers του root έφυγαν· το `tests/paths.test.ts` αποτυγχάνει για κάθε άλλη αναφορά στο `functions/src`
(μόνο το `shared.ts`, το `create-org.ts`, το `delete-org.ts` και το `cleanup-legacy.ts` αγγίζουν τη βάση) και για κάθε `collectionGroup`, και στα scripts. Δοκιμές: `org-isolation` (rules) και `org-functions` (callables, triggers, σύνοψη).
**Έγκριση αιτήσεων** (`npm run signup-requests --prefix functions -- <εντολή>`, λογική στο `functions/src/approve-signup.ts`, glue Admin SDK στο
`functions/scripts/signup-requests.mjs`· ίδιο μοτίβο προορισμού με το `create-organization`: emulator μόνο με `FIRESTORE_EMULATOR_HOST` **και**
`FIREBASE_AUTH_EMULATOR_HOST`, παραγωγή μόνο με ρητό `GCLOUD_PROJECT`, `--dry-run` σε ό,τι αλλάζει κάτι· ποτέ κωδικοί σε logs):
- `list [--status pending|approved|rejected|all]` (προεπιλογή `pending`): uid, εταιρεία, όνομα, email, κατάσταση, ώρα Ελλάδας, ηλικία σε μέρες, από την παλαιότερη.
- `approve <uid> [--org-name "…"]`: ελέγχει ότι η αίτηση υπάρχει και είναι `pending`, ο χρήστης Auth υπάρχει και **δεν** έχει claim `orgId`
  (αλλιώς σταματά χωρίς αλλαγές). Ο οργανισμός και ο Διαχειριστής έχουν **το ίδιο σχήμα με το `create-org.ts`** (`organizationWrites`, `newOrgId`
  εξάγονται από εκεί· μην αντιγράψεις). **Σειρά, που μετρά για τον client:** 1. `organizations/{orgId}` → 2. claims `{ ...υπάρχοντα, orgId }` →
  3. `accessCodes/{uid}` (`role: 'admin'`) → 4. **τελευταίο** η αίτηση γίνεται `{ status: 'approved', orgId, decidedAt, decidedBy: 'script' }` (transaction
  που ελέγχει ότι είναι ακόμη `pending`). Ο client ανανεώνει το token μόλις δει `approved`, άρα τότε πρέπει να υπάρχουν ήδη όλα. Αποτυχία πριν το 4:
  rollback με σειρά — σβήνεται ο Διαχειριστής (accessCodes), επανέρχονται τα αρχικά claims, και μετά σβήνεται ο οργανισμός με τη λογική του `delete-org.ts`
  (πρώτα αυτά, γιατί το delete-org σβήνει τους χρήστες Auth που ανήκουν στον οργανισμό και ο αιτών δεν πρέπει να χαθεί)· η αίτηση μένει `pending`.
  Idempotent: δεύτερο approve → «Έχει ήδη εγκριθεί (orgId …)», καμία αλλαγή. Email («Ο οργανισμός … εγκρίθηκε. Μπορείς να συνδεθείς.») μέσω Resend μόνο
  αν υπάρχει `RESEND_API_KEY` στο περιβάλλον του script (`EMAIL_FROM` προαιρετικά) και όχι στον emulator· αλλιώς προειδοποίηση. Η αποτυχία του email
  **δεν** ακυρώνει την έγκριση.
- `reject <uid> [--reason "…"]`: μόνο `pending` → `{ status: 'rejected', rejectReason, decidedAt, decidedBy: 'script' }`. **Δεν** σβήνει τον χρήστη Auth: πρέπει
  να δει την οθόνη «Η αίτηση δεν εγκρίθηκε». Δεύτερο reject: «Έχει ήδη απορριφθεί».
- `cleanup [--days 30]`: σβήνει απορριφθείσες αιτήσεις παλαιότερες από `--days` (από το `decidedAt`) **και** τον χρήστη Auth τους· τις `pending` παλαιότερες **μόνο
  τις τυπώνει**· σβήνει ορφανούς χρήστες Auth (χωρίς claim `orgId`, χωρίς `signupRequests/{uid}`, παλαιότερους της 1 ώρας) και `signupAttempts` > 24 ωρών.
  **Ποτέ** δεν αγγίζει χρήστη με claim `orgId` ή `accessCodes` σε οποιονδήποτε οργανισμό (ούτε την αίτησή του): τον τυπώνει ως «ΠΑΡΑΛΕΙΦΘΗΚΑΝ».
**Κωδικοί: ποτέ από εμάς, ποτέ ανάκτηση** (απόφαση του χρήστη, 4/11/2026, και ισχύει με το email). Τον κωδικό τον κρατά μόνο
το Firebase Auth: ούτε hash, ούτε salt, ούτε κωδικός σε έγγραφο ή σε απάντηση callable. Δεν υπάρχει «μάτι». Ξεχασμένος
κωδικός → «Ξέχασα τον κωδικό μου» στην οθόνη σύνδεσης (`sendPasswordResetEmail`, ουδέτερη απάντηση) ή «Νέος κωδικός» /
«Email επαναφοράς» από τον Διαχειριστή (`resetAccessCode` με `requireAdmin`· ακυρώνει τα refresh tokens). Ο Διαχειριστής
βλέπει το πραγματικό σφάλμα του «Email επαναφοράς», όχι το ουδέτερο.
Τα `accessCodes`, `notificationLog` και `jobCosts` τα γράφει **μόνο** ο server.
Μην προσθέσεις client writes σε αυτά. Εξαίρεση από τον κανόνα «μόνο server» είναι το
`userPrefs/{uid}` (`{ favorites: string[] }`): κάθε χρήστης διαβάζει/γράφει **μόνο το δικό του**
(rules), με `arrayUnion`/`arrayRemove`. Σβήνεται μαζί με τον κωδικό (`deleteAccessCode`).

**Blocking function `beforeUserCreated`** (`functions/src/block-signup.ts`, λογική στο `block-signup-logic.ts`): απορρίπτει ΚΑΘΕ δημιουργία χρήστη από client με `permission-denied` «Η εγγραφή γίνεται μόνο μέσω αίτησης»· ο Admin SDK (`requestSignup`, `createAccessCode`, scripts, create-org) δεν περνά από blocking functions. **Απαιτεί Identity Platform**· μετά το deploy έλεγχος στο Console (Authentication → Settings → Blocking functions) ότι είναι καταχωρημένη, και στο Sign-in method μένει ενεργό **μόνο** το Email/Password. Υποχρεωτικό export στο preflight. Ο client δεν καλεί ποτέ `createUserWithEmailAndPassword` ή `signInAnonymously` (το ελέγχει grep)· **μην τα προσθέσεις**. Ο Auth emulator δεν τρέχει τη function στο ανώνυμο signUp (σενάριο `block-signup`).

Η οθόνη εκτός σύνδεσης ανοίγει στην landing (παραγωγή) ή στη σύνδεση (emulators, `?screen=login`). **Καμία δημόσια εγγραφή οργανισμού, μόνο δημόσια ΑΙΤΗΣΗ**: η callable `requestSignup` (`functions/src/signup.ts`, χωρίς σύνδεση,
`{ orgName, name, email, password }`, όριο 5 αιτήσεις/ώρα ανά IP από την τελευταία τιμή του `X-Forwarded-For`, `signupAttempts`)
φτιάχνει λογαριασμό Auth **χωρίς claims** και `signupRequests/{uid}` σε `pending` (rollback του λογαριασμού αν αποτύχει η
εγγραφή). Οργανισμός δημιουργείται **μόνο** με έγκριση της αίτησης από το script `signup-requests approve` (βλ. παρακάτω) ή με το script
`create-organization`· η αίτηση από μόνη της δεν δίνει οργανισμό ούτε πρόσβαση. Δεν υπάρχει super-admin στην εφαρμογή. **Κανένας λογαριασμός χωρίς claim `orgId` δεν βλέπει δεδομένα οργανισμού**
(`inOrg` στα rules, `requireMember` στις functions). Οι `signupAttempts`/`signupRequests` είναι στο root και τις γράφει μόνο ο server:
το `signupRequests/{uid}` **διαβάζεται μόνο από τον ίδιο τον χρήστη** (`request.auth.uid == uid`), το `signupAttempts` από
κανέναν, και **κανένας client δεν γράφει** σε καμία (`allow write: if false`· τα ελέγχουν το `paths.test.ts` και το
σενάριο `signup`). Ο οργανισμός και ο πρώτος του Διαχειριστής
γίνονται **μόνο** με το script `npm run create-organization --prefix functions -- --org "<όνομα οργανισμού>" --name "<όνομα
Διαχειριστή>" --email <email> [--password …] [--dry-run]`. Χωρίς `--password` ο κωδικός ζητείται από το πληκτρολόγιο χωρίς echo
(προτιμήστε το: το `--password` μένει στο ιστορικό του shell)· δεν τυπώνεται ποτέ, ούτε γράφεται σε αρχείο ή log. Το `orgId`
(20 τυχαίοι χαρακτήρες, `crypto.randomInt`) τυπώνεται: είναι αυτό που παίρνουν τα `--org` των άλλων scripts. Το script αρνείται
ασαφή προορισμό: emulator μόνο με `FIRESTORE_EMULATOR_HOST` **και** `FIREBASE_AUTH_EMULATOR_HOST`, παραγωγή μόνο με ρητό
`GCLOUD_PROJECT` (όχι `demo-`), που τυπώνεται πριν γράψει. Η λογική είναι μόνο στο `functions/src/create-org.ts` (όλα ή
τίποτα· βλ. το σχόλιό του) και τη χρησιμοποιούν και τα e2e (`tests/e2e/orgs.mjs`): **μην** στήσεις οργανισμό αλλιώς. Οι
υπόλοιποι χρήστες προστίθενται από τη σελίδα «Χρήστες» (`createAccessCode`: `{ label, email, password, role }`, προεπιλογή
Εργάτης· `setAccessCodeEmail` για αλλαγή email). Ένας Διαχειριστής δεν υποβαθμίζει ούτε διαγράφει τον εαυτό του. Η οθόνη
σύνδεσης έχει το checkbox «Να παραμείνω συνδεδεμένος» (ΟΝ από προεπιλογή, μετά η τελευταία επιλογή· σενάριο `remember-me`), το μήνυμα «Δεν
έχεις λογαριασμό; Ζήτησε από τον Διαχειριστή να σε προσθέσει.» (για χρήστες υπάρχοντος οργανισμού) και τον σύνδεσμο «Νέος οργανισμός;
Δημιουργία λογαριασμού» προς τη `SignupScreen` (όνομα εταιρείας, ονοματεπώνυμο, email, κωδικός + επιβεβαίωση· χωρίς όρους, γιατί δεν
υπάρχει σελίδα όρων· χωρίς router, η επιλογή είναι state του `MainContent`). Σειρά ελέγχων στο `MainContent`: συνδεδεμένος χωρίς
οργανισμό (`signupStatus`) → `PendingApprovalScreen` («εξετάζεται» / «δεν εγκρίθηκε» + λόγος, κουμπί «Αποσύνδεση»)· όχι σύνδεση →
σύνδεση/αίτηση· αλλιώς η εφαρμογή. Το `loading` μένει true μέχρι την πρώτη απάντηση για την αίτηση (σενάρια `org-login`, `create-org`).
Παλιοί χρήστες χωρίς email: `migrate-emails` (κρατά το ίδιο uid, άρα όλα τα δεδομένα· βλ. `docs/USER_REGISTRATION.md`).
Οι functions έχουν δικό τους `package.json` (TypeScript 5, Node 22) και region `europe-west1`,
που πρέπει να ταιριάζει με το `FUNCTIONS_REGION` στο `lib/firebase.ts`.

Δεν υπάρχει router. Η πλοήγηση γίνεται με `activeTab` state στο `MainContent.tsx`
(`stock | jobs | orders | faults | movements | jobsAdmin | projects | usage | codes | settings`,
όλα και με `/?tab=`). Καρτέλες Διαχειριστή: Απόθεμα, Εργασίες, Παραγγελία, Βλάβες, Ιστορικό· οι
Εργασίες (ανάθεση), τα Έργα, η Κατανάλωση, οι Κωδικοί και οι Ειδοποιήσεις ανοίγουν από το μενού
χρήστη. Καρτέλες Εργάτη: Απόθεμα, Εργασίες. Δεν υπάρχει state library — μόνο React Context.

**Ρόλοι: Εργάτης και Διαχειριστής** (απόφαση του χρήστη, 3/11/2026 — αντικατέστησε το
προηγούμενο «χωρίς ρόλους»). Πεδίο `role: 'admin' | 'worker'` στο `accessCodes/{id}`·
κενό/άγνωστο = `worker` (`parseRole` σε `lib/roles.ts` και στις functions).
- **Εργάτης — μόνο αυτά, και το επιβάλλει ο server:** αναφορά («Λίγο έμεινε»/«Τελείωσε»,
  «Αναφορά βλάβης» σε μηχάνημα), αναίρεση της **δικής του** αναφοράς μέσα στο όριο χρόνου,
  τα δικά του «Συχνά» (`userPrefs/{uid}`), και τις **δικές του εργασίες** (κανόνας 6γ). Βλέπει
  Απόθεμα, Εργασίες και την μπάρα «x είδη σε έλλειψη»
  **χωρίς** σύνδεσμο «Λίστα παραγγελίας». Δεν βλέπει Παραγγελία, Βλάβες, Ιστορικό, Κωδικούς,
  Εισαγωγή / Νέο είδος / Επιλογή, Επεξεργασία / Διαγραφή / «Ακύρωση αναφοράς» / ιστορικό είδους.
- **Διαχειριστής:** τα πάντα — επεξεργασία/διαγραφή ειδών, κωδικοί (δημιουργία, διαγραφή,
  **αλλαγή ρόλου** από τη λίστα κωδικών — `setAccessCodeRole`), «Ακύρωση αναφοράς»
  οποιουδήποτε (`cancelReport`: το είδος → «καμία», σβήνει και εκκρεμή παραγγελία, κίνηση
  `ακύρωση` με note «Αναφορά από X»). Πάντα μένει τουλάχιστον ένας Διαχειριστής (ούτε
  διαγραφή ούτε υποβιβασμός του τελευταίου).
- **ΚΑΝΟΝΑΣ: κάθε ενέργεια Διαχειριστή — τώρα και σε κάθε μελλοντική αλλαγή — ελέγχεται στον
  server** (`firestore.rules` ή `requireAdmin` σε callable), όχι μόνο με απόκρυψη στο UI. Ο
  ρόλος διαβάζεται **από το έγγραφο** σε κάθε αίτημα — ο ρόλος στο token είναι μόνο αρχική
  τιμή για το UI. Κάθε νέα λειτουργία αποφασίζει ποιος ρόλος τη βλέπει **και** προστατεύεται.
- **Πώς τα rules ξεχωρίζουν αναφορά από αυθαίρετη αλλαγή:** το είδος κρατά `statusReportId`
  (id της κίνησης `αναφορά` της τρέχουσας κατάστασης) και `faultReportId` (της βλάβης). Ο
  Εργάτης αλλάζει κατάσταση μόνο:
  - με **νέα δική του αναφορά** (`isOwnReport`): ίδιο batch με νέα κίνηση `αναφορά` (id =
    `statusReportId`, `userId` = δικός του), `statusBy` = το όνομα του κωδικού του, `statusAt` =
    ώρα server. Η κίνηση κρατά `previousStatus`/`previousStatusBy`/`previousReportId` = ό,τι
    είχε το είδος πριν (`workerReportMatchesItem`)·
  - με **αναίρεση της δικής του** (`isOwnUndo`): ίδιο batch με `undone: true` στην κίνηση, και
    το είδος παίρνει ακριβώς τα `previous*` της. Όριο: 5" στο UI, **10" στον server** (περιθώριο
    δικτύου, `withinUndoWindow`).
  Ο client γράφει πάντα έτσι (`reportStatus`, `undoReport`, `reportFault`)· μην προσθέσεις
  αλλαγή κατάστασης από Εργάτη που δεν περνά από αυτά.
- **Διαγραφή χρήστη:** `deleteAccessCode` σβήνει έγγραφο, «Συχνά», ρυθμίσεις
  ειδοποιήσεων **και** τον χρήστη Auth (ακυρώνει τα refresh tokens). Κάθε αίτημα του
  διαγραμμένου απορρίπτεται αμέσως (`isMember`), και κάθε ανοιχτή συσκευή του αποσυνδέεται
  μόνη της (listener στο δικό του `accessCodes/{uid}` στο `AuthContext`).
- Καμία δημιουργία οργανισμού από την οθόνη σύνδεσης: ο πρώτος Διαχειριστής έρχεται από το `create-organization` ή από την έγκριση
  μιας αίτησης `requestSignup` (`signup-requests approve`, παρακάτω).
- Αλλαγή ρόλου και από γραμμή εντολών (π.χ. αν χαθεί κάθε Διαχειριστής):
  `npm run set-role --prefix functions -- --org "<id οργανισμού>" "<όνομα>" admin`.

**Καμία demo/seed πληροφορία.** Η εφαρμογή ξεκινά με άδεια αποθήκη και πρώτη ρύθμιση
κωδικού. Μην προσθέσεις ξανά seed δεδομένα ή προκαθορισμένους χρήστες.

## Κανόνες UI (μη τους αλλάξεις χωρίς λόγο)

### Design system — Red Noir (απόφαση του χρήστη, 28/11/2026· αντικατέστησε το Monteil Noir: cognac/χρυσό/GFS Didot)
Μαύρο καμβάς, λευκό κείμενο, **ένα** accent: κόκκινο σήματος. Tokens στο `src/index.css` (`@theme`), τα ονόματα των utilities μένουν. Μόνο εμφάνιση.

| Token | Τιμή | Χρήση |
|---|---|---|
| `bg-canvas` / `surface` / `input` / `surface-2` / `surface-3` | `#000` / `#08080a` / `#0b0b0d` / `#111114` / `#1b1b1f` | φόντο / πίνακες / πεδία / hover / ενεργό |
| `border-line` / `line-2` | `rgb(255 255 255 / .10)` / `.20` | hairlines 0,5px |
| `text-fg` / `fg-2` / `fg-3` | `#fff` / `#a3a3a3` / `#8f8f8f` | κύριο / δευτερεύον / βοηθητικό. **Ουδέτερα γκρι, χωρίς μπλε τόνο** (όχι zinc)· ≥ 4.5:1 σε canvas, surface, surface-2 και surface-3 |
| `accent` · `bg-primary` | `#ef233c` (κείμενο, δακτύλιοι) · `#e51f38` (φόντο κουμπιού, λευκό κείμενο ≥ 4.5:1· hover `#c81d32`) | μία λέξη τίτλου, κύριο CTA, ενεργές καταστάσεις, ειδοποιήσεις, focus ring |
| `accent-text` · `danger` | `#f13d53` | κόκκινο ΚΕΙΜΕΝΟ πάνω σε επιφάνεια (`text-accent-text`, `text-danger`): η πιο κοντινή απόχρωση στο `#ef233c` με ≥ 4.5:1 σε όλες τις επιφάνειες. Το `text-accent` (`#ef233c`) μένει για δακτυλίους/κουκκίδες/περιγράμματα, όχι για κείμενο |
| `warn` / `gold` | `#e5e5e5` | «Λίγο έμεινε» (κείμενο), ρόλος «Διαχειριστής», avatar: ουδέτερα |

Ακτίνες: **12px** κάρτες/πεδία/κουμπιά (`rounded-xl`), **pill** για navbar, badges και `btn-primary`. Χωρίς σκιές· μόνο η λάμψη της κουκκίδας «Τελείωσε» (`dot-glow`) και η landing.
**Γραμματοσειρές** (self-hosted, `src/fonts.css`, ποτέ Google Fonts): Inter (σώμα) και **Manrope** 600–800 (`--font-serif`, `@fontsource-variable/manrope`, latin + greek): λογότυπο, τίτλοι, μεγάλοι αριθμοί (`.font-title`, `.num-serif`, tracking −0.03/−0.04em). Eyebrows/`.th`: 10px, 700, κεφαλαία (στα ελληνικά το CSS βγάζει τόνους, `lang="el"`).
**Καταστάσεις** (`StatusPill`, σχήμα + ένταση + ετικέτα): Τελείωσε γεμάτη κόκκινη κουκκίδα με λάμψη + κόκκινο κείμενο· Λίγο έμεινε κόκκινος δακτύλιος + ανοιχτό κείμενο· Σε παραγγελία διακεκομμένος γκρι δακτύλιος· Επαρκεί γεμάτη γκρι κουκκίδα. Η κλάση `.diamond` είναι πλέον κύκλος 8px.
**Logo:** `LogoMark` = κόκκινος ρόμβος· `Wordmark` «MonteilDepot» Manrope 700.
**Landing** (`LandingScreen.tsx`): πριν τη σύνδεση, στην παραγωγή. Navbar pill, hero, «Πώς δουλεύει», bento με ενδεικτικό πίνακα, κόκκινη μπάντα, «Πώς ξεκινάτε», τελικό CTA, footer με outline «MONTEILDEPOT». «Ζητήστε πρόσβαση» → `SignupScreen`, «Σύνδεση» → login. `?screen=landing|login|signup` την παρακάμπτει· **στους emulators ανοίγει η σύνδεση** (τοπική χρήση, e2e). Χωρίς ψεύτικες κριτικές, λογότυπα πελατών ή μετρικές. `prefers-reduced-motion` κλείνει αστέρια, ping, conic, reveal.
**Φωνή:** πληθυντικός ευγενείας, χωρίς θαυμαστικά και emoji. Κενές καταστάσεις (`.toile`): αχνό κόκκινο radial glow.

### Κανόνες
- **Θέμα Σκούρο/Ανοιχτό** (απόφαση του χρήστη, 6/12/2026· αντικατέστησε το «Dark-only»): διακόπτης ☀️/🌙 στο μενού χρήστη, για όλους. Τα χρώματα είναι μόνο tokens: `@theme` στο `src/index.css` = Σκούρο, `html[data-theme="light"]` = Ανοιχτό (ίδια ονόματα). **Μην βάζεις hardcoded χρώμα** (`bg-black`, `text-white`, hex) σε component· χρησιμοποίησε token (`bg-scrim`, `text-on-primary`, `--color-shadow`…). Επιλογή στο `localStorage` `stocktracer_theme_v1` (`light`/`dark`), αλλιώς `prefers-color-scheme`· `lib/theme.ts` και το `public/theme-init.js` (εξωτερικό, πριν το paint· ΟΧΙ inline, λόγω CSP hash). Νέο token = τιμή και στα δύο θέματα, με ≥ 4.5:1 για κείμενο.
- **Πυκνό και ήσυχο:** λίστες σε ένα `.panel` με `divide-y`, όχι μία κάρτα ανά γραμμή.
  Radii 2px παντού. Χωρίς gradients.
- **Χωρίς glow και σκιές**, εκτός από το dropdown λογαριασμού.
- **Κατάσταση = σχήμα ΚΑΙ ένταση** (`StatusPill`): βλ. «Καταστάσεις» παραπάνω.
- **Ένα accent (κόκκινο):** κανένα κίτρινο, μπλε, πράσινο ή μωβ. Το κόκκινο είναι σπάνιο και σημαντικό (CTA, ενεργό, ειδοποίηση). Κατάσταση = σχήμα + ένταση + ετικέτα, βλ. «Καταστάσεις».
- **Ένα primary κουμπί ανά οθόνη**, κόκκινο (`btn-primary`). Τα υπόλοιπα `btn-outline`/`btn-ghost`. Το χρυσό ΜΟΝΟ όπως στον πίνακα παραπάνω.
- **Τυπογραφία:** 13–14px βάση για περιεχόμενο, 11–12px για meta, 10px uppercase tracking 0.22em για
  table headers (`.th`). Τίτλοι σελίδων σε GFS Didot (`.font-title`) με eyebrow πάνω (`.eyebrow`). Ποτέ `font-black`. Αριθμοί πάντα με `.num` ή `.num-serif`.
- **Touch targets:** `.btn` και `.input` έχουν ελάχιστο ύψος 44px· κουμπιά αναφοράς **48px** (`h-12`)· ≥44px για τα υπόλοιπα κύρια χειριστήρια
  («Αναίρεση», αστέρι, login, καρτέλες στο κινητό). Τα εικονίδια σε κουμπιά είναι 14–16px.
- **Κινητό πρώτα (360px):** καμία οριζόντια κύλιση σελίδας. Τα κουμπιά αναφοράς μπαίνουν κάτω
  από το όνομα (όλο το πλάτος) και δίπλα του μόνο από `sm`. Η αναζήτηση + κατηγορίες είναι
  sticky κάτω από το header (`top-(--app-header-h)` — το ύψος του header το γράφει το Navbar
  με ResizeObserver). Οι καρτέλες στο κινητό δεν έχουν εικονίδια. Οι 5 του Διαχειριστή δεν
  χωράνε στα 360px: κυλούν οριζόντια και η ενεργή φαίνεται πάντα ολόκληρη.
  Οι κατηγορίες είναι σε `HorizontalScroller`: δική μας λεπτή μπάρα κύλισης **κάτω** από τη
  σειρά (στη ροή, όχι από πάνω), μόνο όταν δεν χωράνε· σύρσιμο λαβής (ποντίκι/δάχτυλο), πάτημα
  στη ράγα, κάθετος τροχός → οριζόντια (στις άκρες κυλά η σελίδα), και η επιλεγμένη
  (`data-active`) κυλά ώστε να φαίνεται ολόκληρη. Η native μπάρα δεν φαίνεται σε iOS/Android.
  Το header σέβεται το `safe-area-inset-top` (iPhone, `black-translucent`). Κάθε αλλαγή UI
  ελέγχεται σε 360px.
- Κείμενα, μηνύματα, toasts και labels **στα ελληνικά** (με σωστούς τόνους).
- Mobile-first: 1 στήλη, `max-w-5xl`, `safe-bottom` padding. Πίνακες κρύβουν τις δευτερεύουσες
  στήλες κάτω από `sm`.

## Κανόνες συμπεριφοράς δεδομένων (κρίσιμοι)

0. **Αναφορά κατάστασης (κύρια ενέργεια της λίστας):** κάθε είδος έχει δύο κουμπιά,
   «Λίγο έμεινε» (`low`, κίτρινο/`warn` όταν ενεργό) και «Τελείωσε» (`out`, κόκκινο/`danger`).
   Το `reportStatus` αλλάζει την οθόνη αμέσως, γράφει κατάσταση + κίνηση `αναφορά` στο
   Ιστορικό σε **ένα** batch (χωρίς να περιμένει τον server) και δείχνει toast με
   «Αναίρεση» για 5 δευτερόλεπτα (`UNDO_DURATION_MS`). Η αναίρεση επαναφέρει την
   προηγούμενη κατάσταση και σημειώνει την κίνηση `undone: true` — **δεν τη διαγράφει**
   (τα rules απαγορεύουν διαγραφή κινήσεων). Δεν αναιρεί αν η κατάσταση άλλαξε στο μεταξύ.
   Κάθε αναφορά είναι ξεχωριστή κίνηση (χωρίς το debounce των 10").
   - **Ποιος / πότε:** το είδος κρατά `statusBy` (όνομα κωδικού) και `statusAt` (ώρα server)
     της τρέχουσας αναφοράς, και η λίστα δείχνει «Το δήλωσε: Μαρία, σήμερα 10:30»
     (`describeReport`· χωρίς άρθρο, γιατί δεν ξέρουμε το φύλο· ώρα 24ωρη). Γράφονται μόνο
     από αναφορές — όχι από επεξεργασία είδους. Η αναίρεση επαναφέρει τα προηγούμενα.
   - **Καμία διπλή αναφορά:** ίδιο κουμπί σε είδος που έχει ήδη αυτή την κατάσταση → μόνο
     toast «Έχει ήδη δηλωθεί», χωρίς εγγραφή. Το επιβάλλουν και τα rules (`isNewReport`:
     πριν το batch το είδος δεν έχει την κατάσταση, μετά την έχει) για όλους τους ρόλους,
     ώστε και δύο ταυτόχρονα πατήματα να γράφουν μία εγγραφή. Ο client ερμηνεύει το
     `permission-denied` μιας αναφοράς ως «Έχει ήδη δηλωθεί».
   - Οι αλλαγές άλλων χρηστών έρχονται ζωντανά (onSnapshot)· η **σειρά** της λίστας αλλάζει
     μόνο με το κουμπί ανανέωσης (κανόνας 3).
   - **Καμία ψεύτικη επιτυχία χωρίς σύνδεση:** το toast «επιτυχίας» (✓ + «Αναίρεση») εμφανίζεται
     μόνο όταν ο server επιβεβαιώσει την εγγραφή (`trackSave`). Χωρίς σύνδεση, ή αν ο server
     δεν απαντήσει σε `SAVE_TIMEOUT_MS` (4"), εμφανίζεται «θα αποθηκευτεί όταν επανέλθει η
     σύνδεση» (tone `pending`), και μετά «Αποθηκεύτηκε: …». Τα είδη έχουν `pending`
     (= Firestore `hasPendingWrites`, listener με `includeMetadataChanges`) και δείχνουν
     «Δεν έχει αποθηκευτεί ακόμη» + διακεκομμένο ενεργό κουμπί. Toasts: `tone` ok / pending /
     info / error — **μόνο το `ok` έχει ✓**. Το header δείχνει «Χωρίς σύνδεση» (`useOnlineStatus`).
0α. **Πορεία έλλειψης: Δηλώθηκε → Παραγγέλθηκε → Παρελήφθη.**
   - Δηλώθηκε = αναφορά (`status` low/out). Παραγγέλθηκε = `orderedAt` + `orderedBy` στο είδος·
     το `status` **μένει**, ώστε το είδος να μένει στη λίστα και στα counts (`isOrdered`).
     Παρελήφθη = `status: 'none'` και σβήνονται `statusBy/statusAt/orderedBy/orderedAt`· αν
     δοθούν κλειστές συσκευασίες, γίνονται το `quantity`.
   - Μόνο ο Διαχειριστής (λίστα παραγγελίας): «Παραγγέλθηκε» ανά είδος ή μαζικά
     (`markOrdered`), «Παρελήφθη» με προαιρετικό πεδίο συσκευασιών (`markReceived`).
     Η λίστα έχει δύο ομάδες: «Προς παραγγελία» και «Αναμένεται παραλαβή»· αντιγραφή/CSV
     μόνο για τα προς παραγγελία.
   - Όσο εκκρεμεί παραγγελία: «Παραγγέλθηκε — αναμένεται παραλαβή» στο είδος, κουμπιά
     αναφοράς ανενεργά για όλους, καμία αναίρεση αναφοράς. Τα rules απορρίπτουν αλλαγή
     κατάστασης από Εργάτη όταν υπάρχει `orderedAt`, και τα `ordered*` τα γράφει μόνο ο
     Διαχειριστής.
   - Κάθε βήμα είναι κίνηση: `αναφορά`, `παραγγελία` (amount = ποσότητα παραγγελίας),
     `παραλαβή` (note με τις συσκευασίες), `ακύρωση` (ο Διαχειριστής ακύρωσε την αναφορά —
     «Ακυρώθηκε», φίλτρο «Αναφορές»). Εμφάνιση με `describeStep` (Ιστορικό, καρτέλα είδους).
   - «Ακύρωση αναφοράς»: κουμπί στην καρτέλα είδους (μόνο Διαχειριστής, με επιβεβαίωση).
  - **Διακόπτης στα κουμπιά αναφοράς** (`toggleReport`, `lib/reportToggle.ts`): ξαναπάτημα της ίδιας κατάστασης ακυρώνει (`cancelReport`)· ο Διαχειριστής ακυρώνει κάθε αναφορά, ο Εργάτης **μόνο τη δική του** και μόνο χωρίς `orderedAt` (rules `isCancelByWorker`/`isCancelMovementByWorker`: «δική του» = `userId` της κίνησης `αναφορά` της τρέχουσας κατάστασης = `request.auth.uid`· το `userId` μπαίνει στη δημιουργία της κίνησης και δεν αλλάζει, ενώ το `statusBy` είναι όνομα και όχι μοναδικό· η κίνηση `ακύρωση` έχει id `<statusReportId>_c`, `userId` δικό του, `previousStatus/previousStatusBy/previousReportId` = η αναφορά που ακυρώθηκε, και γράφεται στο ίδιο batch). Σε αναφορά άλλου το UI του Εργάτη δεν στέλνει τίποτα, μόνο toast «Το δήλωσε X· ακύρωση μόνο από τον Διαχειριστή» (`not-owner`)· τα rules απορρίπτουν ό,τι περάσει. Όταν ο **Διαχειριστής** ακυρώνει αναφορά ΑΛΛΟΥ, το είδος κρατά `cancelledBy`/`cancelledAt` (ο Εργάτης δεν διαβάζει το Ιστορικό και **δεν** γράφει αυτά τα πεδία) για τη γραμμή «Ακυρώθηκε από»· σβήνουν με την επόμενη αναφορά. Με `orderedAt` τα κουμπιά είναι ανενεργά για τον Εργάτη (γραμμή «Παραγγέλθηκε: …») και μόνο ο Διαχειριστής ακυρώνει και σβήνει τα `ordered*`. Σενάριο `report-cancel`.
   - **«Αφαίρεση» από τη λίστα «Προς παραγγελία»** (`removeFromOrder`, μόνο Διαχειριστής): ανά
     είδος (ghost κουμπί με κάδο, αριστερά του «Παραγγέλθηκε») ή «Αφαίρεση επιλεγμένων» στη
     μαζική μπάρα. Χωρίς επιβεβαίωση: κατάσταση → «καμία» (σβήνει `statusBy/At/ReportId`), το
     είδος **δεν** διαγράφεται. Κίνηση `αφαίρεση` ανά είδος (previous* = η αναφορά, amount =
     ποσότητα παραγγελίας, note «Ήταν: Τελείωσε — Μαρία», «Αφαιρέθηκε», φίλτρο «Παραγγελίες»).
     Toast «Αφαιρέθηκε από την παραγγελία» + «Αναίρεση» 5" (`undoRemoveFromOrder`): επαναφέρει
     **όλα** τα είδη της ενέργειας με κατάσταση, «Το δήλωσε» και ώρα· η κίνηση σημειώνεται
     `undone` («Αναιρέθηκε»). Είδος που δηλώθηκε ξανά στο μεταξύ δεν πειράζεται. Οι ποσότητες
     παραγγελίας ζουν στο context (`orderQuantities`), ώστε να μένουν μετά από αλλαγή καρτέλας
     και αναίρεση. **Όχι** για «Αναμένεται παραλαβή». Server: ο Εργάτης δεν μπορεί να βάλει
     «καμία» χωρίς δική του αναίρεση (`isOwnUndo`), ούτε να γράψει κίνηση `αφαίρεση`.
0β. **Μηχανήματα και βλάβες.** Κάθε είδος έχει `kind: 'consumable' | 'machine'` (Αναλώσιμο,
   προεπιλογή / Μηχάνημα). Το `kind` γράφεται **πάντα**: η φόρμα είδους έχει πεδίο «Τύπος» και η
   κατηγορία «Μηχανήματα» το κάνει «Μηχάνημα» (`inferKind` στο `lib/stockStatus.ts`), και η εισαγωγή
   αρχείου βάζει `kind` από την κατηγορία. Στην ανάγνωση μετρά μόνο το ρητό `kind` — χωρίς αυτό το είδος
   είναι αναλώσιμο — ίδια σε client (`parseKind`), rules (`isMachine`) και functions (`isMachineItem`).
   Μην ξαναβάλεις εναλλακτική «από την κατηγορία» στην ανάγνωση.
   - Τα μηχανήματα **δεν έχουν έλλειψη**: `isShortage`/`isLowStock`/`isOutOfStock`/`isOrdered`/
     `statusRank` τα αγνοούν (ακόμη κι αν έχουν παλιό `status`), οπότε δεν μπαίνουν στα φίλτρα,
     στα counts, στη λίστα παραγγελίας ούτε στη σύνοψη ειδοποιήσεων.
   - Στη λίστα: αντί για «Λίγο έμεινε»/«Τελείωσε», ένα κουμπί «Αναφορά βλάβης» (48px, όλο το
     πλάτος) που ανοίγει φόρμα με **υποχρεωτική** περιγραφή (3–200 χαρακτήρες,
     `FAULT_DESCRIPTION_MIN/MAX`, ίδια όρια στα rules). `reportFault` γράφει
     `faultDescription`/`faultBy`/`faultAt` + κίνηση `βλάβη` (note = περιγραφή) σε ένα batch,
     με `trackSave`. Όσο υπάρχει ανοιχτή βλάβη: «Βλάβη: … — Το δήλωσε: X, σήμερα 10:30» και
     ανενεργό «Βλάβη δηλώθηκε». Μία βλάβη τη φορά (rules: `isNewFault`, όπως το `isNewReport`).
   - Καρτέλα «Βλάβες» (μόνο Διαχειριστής, `FaultsView`, αριθμός ανοιχτών στην καρτέλα): οι πιο
     παλιές πρώτα, «Επισκευάστηκε» (`markRepaired`) σβήνει τα `fault*` και γράφει κίνηση
     `επισκευή` (note = η περιγραφή). Τη βλάβη την κλείνει μόνο ο Διαχειριστής (rules).
   - Ιστορικό: φίλτρο «Βλάβες» (`βλάβη` + `επισκευή`), περιγραφή σε δική της γραμμή.
     Δεν υπάρχει αναίρεση βλάβης — λάθος δήλωση κλείνει με «Επισκευάστηκε».
   - Αλλαγή τύπου δεν σβήνει τίποτα: τα πεδία του άλλου τύπου απλώς αγνοούνται.
1. **Optimistic UI ποσότητας:** το `adjustQuantity` ενημερώνει το state αμέσως (0ms) και γράφει στη
   Firestore με debounce **600ms** ανά item (`pendingItemWrites`). Η λίστα δεν έχει πια +/−
   (τα αντικατέστησαν τα κουμπιά αναφοράς)· η λογική μένει για μελλοντική χρήση.
2. **Movement debounce 10 δευτερολέπτων:** διαδοχικά πατήματα ίδιου χρήστη στο ίδιο είδος
   συγχωνεύονται σε **μία** κίνηση (`pendingDebounces`, key `${userId}_${itemId}`).
   Μην αφαιρέσεις αυτή τη λογική — είναι βασικό product requirement.
3. **Frozen sort order:** η σειρά της λίστας υπολογίζεται μόνο σε αλλαγή φίλτρου, refresh ή
   initial load. Δεν reshuffλάρει όταν αλλάζει ποσότητα. Νέα είδη προστίθενται στο τέλος.
4. **Κατάσταση είδους = πεδίο `status`** (`'none' | 'low' | 'out'`), που δηλώνει ο χρήστης.
   **Δεν υπολογίζεται από την ποσότητα ή το `minQuantity`** — αυτά κρατιούνται ως πληροφορία.
   Όλος ο έλεγχος περνά από το `lib/stockStatus.ts` (`isOutOfStock`, `isLowStock`,
   `isShortage`, `statusRank`, `parseStockStatus`)· μην ξαναγράψεις συγκρίσεις ποσότητας στα
   components. Νέα είδη (χειροκίνητα ή εισαγωγή) ξεκινούν με `none` (το `NewStockItem` δεν
   έχει `status`· το βάζει το context). Άγνωστη/κενή τιμή → `none`.
   Ετικέτες: `out` → «Εξαντλήθηκε», `low` → «Έλλειψη», `none` → καμία ένδειξη.
5. **Ταξινόμηση:** πρώτα εξαντλημένα, μετά σε έλλειψη, μετά τα υπόλοιπα (`statusRank`) —
   αλφαβητικά (`localeCompare(..., 'el')`) μέσα σε κάθε ομάδα.
   **Φίλτρα:** «Όλα» / «Λίγο έμεινε» (`isLowStock`) / «Τελείωσε» (`isOutOfStock`) — δεν
   επικαλύπτονται, κάθε είδος μετράει σε ένα. Η μπάρα «x είδη σε έλλειψη», ο αριθμός στην
   καρτέλα Παραγγελία και η λίστα παραγγελίας (`orderListItems`) μετρούν **και τα δύο**
   (`isShortage`), οπότε `Λίγο έμεινε + Τελείωσε = έλλειψη`.
6. **Δεν υπάρχει local mode** (απόφαση του χρήστη, 10/11/2026). Η εφαρμογή χρειάζεται πάντα Firebase, και τοπικά τρέχει με
   τους emulators (`Εκκίνηση Monteil Depot.cmd`). Χωρίς ρυθμίσεις δείχνει μόνο μήνυμα (`firebaseReady`, `App.tsx`). Στη συσκευή
   μένουν **μόνο προτιμήσεις και πρόχειρα**: `stocktracer_last_name`, `stocktracer_pwa_banner_seen`, `stocktracer_push_token_v1`,
   `stocktracer_job_draft_v2_*`, `stocktracer_job_project_v1_*`, `stocktracer_job_checkin_v2_*`, `stocktracer_job_sizes_v1`, το
   `rememberMe` (true/false, «Να παραμείνω συνδεδεμένος») και το IndexedDB `stocktracer_job_photos`. Νέο κλειδί μπαίνει ρητά στη λίστα του `tests/paths.test.ts`, ποτέ για δεδομένα.
6α. **Αναζήτηση και «Συχνά»** (`lib/search.ts`): η αναζήτηση («Αναζήτηση είδους») ψάχνει
   **μόνο στο όνομα** — όχι στην τοποθεσία (απόφαση του χρήστη, 4/11/2026) — και αγνοεί
   τόνους, πεζά/κεφαλαία και ς/σ (`normalizeSearch`, `matchesSearch`)· μη γράψεις ξανά
   `toLowerCase().includes()` στα components. Κάθε χρήστης βάζει αστέρι σε είδη· το φίλτρο
   «Συχνά» είναι η ειδική τιμή `FAVORITES_CATEGORY` του `filters.category` και είναι το
   πρώτο chip. Σε κάθε σύνδεση τα φίλτρα μηδενίζονται και το Απόθεμα ανοίγει στα «Συχνά» αν ο
   χρήστης έχει (υπαρκτά) συχνά είδη, αλλιώς στα «Όλα» — μία φορά, αφού φορτώσουν είδη και
   «Συχνά». Το αστέρι **δεν** ξαναϋπολογίζει τη σειρά (κανόνας 3: `favoritesRef`).
6β. **Τοποθεσία** (απόφαση του χρήστη, 4/11/2026): το πεδίο `location` μένει στη βάση και στα
   δεδομένα, αλλά **δεν εμφανίζεται ποτέ στη λίστα του Αποθέματος**. Κάτω από το όνομα: μόνο
   η ένδειξη («Εξαντλήθηκε»/«Έλλειψη»/«Βλάβη», χωρίς «·») και η γραμμή «Το δήλωσε»· είδος χωρίς
   αναφορά δείχνει μόνο το όνομα (καμία κενή γραμμή). Στις φόρμες (πεδίο «Τοποθεσία»), στο CSV
   παραγγελίας, στο πρότυπο εισαγωγής και στη λίστα «Βλάβες» η τοποθεσία εμφανίζεται **μόνο**
   όταν τα είδη έχουν πάνω από μία (`showLocations` στο `StockContext`, παράγωγο των ειδών)·
   αλλιώς τα νέα είδη παίρνουν την προεπιλογή «Κεντρική αποθήκη» (φόρμα και εισαγωγή). Η
   καρτέλα είδους κρατά τη γραμμή «Τοποθεσία».
6γ. **Εργασίες και κατανάλωση αναλώσιμων** (`context/JobsContext.tsx`, `lib/consumption.ts`,
   `lib/jobDrafts.ts`, `components/JobsView|JobEntryPage|JobCheckinStep|JobCheckoutStep|JobSummaryStep|JobParts|JobsAdminView|JobPhoto`,
   `functions/src/jobs.ts`, `jobs-logic.ts`).
   Χωρίς AI: ο εργάτης δηλώνει τι έχει και πόσο έμεινε, η φωτογραφία είναι προαιρετική απόδειξη
   (`requireCheckoutPhoto: false`, απόφαση του χρήστη). Ο Διαχειριστής βλέπει ουδέτερα «Χωρίς
   φωτογραφία» στις λεπτομέρειες, υπολογισμένο από την εργασία και όχι από το `missingPhoto`.
   - **Στο UI «Έργο», στη βάση `location*`** (απόφαση του χρήστη, 7/11/2026): η μετονομασία είναι
     μόνο στις ετικέτες — **μη μετονομάσεις** τα πεδία χωρίς να ρωτήσεις. Το «Τοποθεσία» της
     φόρμας είδους, της καρτέλας είδους και του CSV παραγγελίας είναι θέση στην αποθήκη, όχι έργο.
   - **Τρία βήματα** (`JobEntryPage`), κάτω από το πεδίο «Έργο» (πεδίο + κάρτες-radio: προτείνει υπάρχοντα
     χωρίς τόνους, ή «Νέο έργο «…»»). Χωρίς έργο τα βήματα είναι ανενεργά.
     **Το βήμα προκύπτει από την κατάσταση της εργασίας** (`jobStep`, απόφαση του χρήστη,
     7/11/2026): χωρίς εργασία ή ανατεθειμένη → 1, `in_progress` → 2. Το «πίσω στο 1» και το
     βήμα 3 είναι κατάσταση οθόνης, που χάνεται σε reload (η εργασία ξανανοίγει στο 2).
     - **Λίστα του βήματος 1** (απόφαση του χρήστη, 7/11/2026): **όλα** τα αναλώσιμα, χωρίς
       προετοιμασία από τον Διαχειριστή (`groupCheckinProducts`). Διαλέγονται από combobox
       (`JobProductPicker`): πλαίσιο κάτω από το πεδίο, ίδιο πλάτος, έως 320px και 50% της οθόνης, με
       ομάδες «Χρησιμοποιήθηκαν στο έργο» (`locationHistory`), «Ενεργά», «Υπόλοιπα», βελάκια + Enter και
       ύψος που ακολουθεί το πληκτρολόγιο (`visualViewport`). Από κάτω μένουν **μόνο τα επιλεγμένα**, με
       −/+. Είδος με `packageSizeMl`: ένα πάτημα. Χωρίς:
       `JobSizeSheet` (500/750/1000/4000 ml ή «Άλλο», ακέραιο με `Math.round`, 50–20000,
       `parsePackageSize`). **Το μέγεθος γράφεται μόνο στο `packageSizeSnapshot`, ποτέ στο είδος**, και
       το τελευταίο ανά είδος μένει στο `stocktracer_job_sizes_v1`. Η συσκευασία του είδους, αν
       υπάρχει, υπερισχύει πάντα του προχείρου. Τη γράφει μόνο ο Διαχειριστής: από τη φόρμα είδους ή
       από τα «Μεγέθη από εργάτες» στην Κατανάλωση (`workerSizeSuggestions`). Ίδια όρια στα rules
       (`isValidBottleSize`, το ελέγχει το test).
     - **Απόρριψη μπουκαλιού από τα rules:** ο listener των μπουκαλιών (`includeMetadataChanges`)
       δείχνει toast λάθους όταν ένα μη επιβεβαιωμένο μπουκάλι χαθεί χωρίς `removeBottle`
       (`rejectedBottlesMessage`). Όχι στο promise της εγγραφής: μετά από επανεκκίνηση χωρίς σύνδεση
       δεν υπάρχει πια. Οι επιλογές δεν επανέρχονται στο πρόχειρο, ο εργάτης τις ξαναπροσθέτει.
     - **1. Check-in** (`JobCheckinStep`): οι επιλογές είναι πρόχειρο στη συσκευή
       (`stocktracer_job_checkin_v2_<userId>_<projectId>`), **χωρίς εγγραφή στη βάση**. Το «Έναρξη
       εργασίας · N τεμ.» (`startJob`) φτιάχνει εργασία ή ξεκινά την ανατεθειμένη, ορίζει το
       `checkinAt` και γράφει τα μπουκάλια, με έως 10 διαφορετικά προϊόντα ανά batch (`START_BATCH_PRODUCTS`,
       όριο αναγνώσεων των rules) και έως 20 τεμάχια ανά προϊόν. Μετά την έναρξη, το «πίσω» διορθώνει
       απευθείας τα μπουκάλια (`addBottle`, `removeBottle`) και το κουμπί γίνεται «Συνέχεια».
     - **2. Check-out** (`JobCheckoutStep`): Γεμάτο/¾/½/¼/Άδειο ανά μπουκάλι (`setRemaining`) και
       προαιρετική φωτογραφία. Κάθε πάτημα αποθηκεύεται. Το «Ολοκλήρωση · k από n έτοιμα» (`isCheckoutReady`)
       ανοίγει το βήμα 3 και **δεν υποβάλλει**.
     - **3. Σύνοψη** (`JobSummaryStep`): σύνολα, διάρκεια από το `checkinAt`, προειδοποίηση, σχόλιο,
       «Υποβολή». Μετά η εργασία κλείνει και το ίδιο έργο ξεκινά από το βήμα 1 (φαίνεται η
       «Τελευταία υποβολή»: μία κάρτα, κλειστή από προεπιλογή, με έργο, ώρα, πλήθος προϊόντων και επιστροφές·
       ανοιχτή δείχνει τα είδη, ποια τελείωσαν εντελώς (`finishedLabel`) και το κουμπί «Λεπτομέρειες»).
     - **Λεπτομέρειες εργασίας** (`JobDetailsSheet`): μόνο για ανάγνωση, **ένα component για τους δύο
       ρόλους**, από την «Τελευταία υποβολή», τις «Ολοκληρωμένες» και τις λίστες του Διαχειριστή. Η
       κάρτα μπουκαλιού είναι κοινή με το βήμα 2 (`BottleCard`: χωρίς `onRemaining` είναι ανενεργή).
       Χωρίς σύνδεση δουλεύει από την cache της Firestore· φωτογραφία που δεν φορτώνει δείχνει
       μήνυμα αντί για σπασμένη εικόνα (`fallback` του `JobPhoto`).
     Εξαιρέσεις στους κανόνες UI, μόνο σε αυτή τη ροή (απόφαση του χρήστη): μία κάρτα ανά προϊόν/μπουκάλι
     αντί για `divide-y`, και `accent` στο περίγραμμα της επιλεγμένης κάρτας και στο γέμισμα του
     επιλεγμένου κουμπιού. Τα κολλημένα κουμπιά μένουν `.btn-primary`.
   - **Δεδομένα:** τα προϊόντα είναι τα αναλώσιμα `items` — όχι δεύτερο μοντέλο (`packageSizeMl` +
     `usageActive` από τη φόρμα είδους, προαιρετικά). `locations/{id}` (έργα· το id νέου έργου βγαίνει από το όνομα,
     ώστε να μη γίνεται διπλό)· `jobs/{id}` (`assigned` → `in_progress` →
     `submitted`, με αντίγραφο του έργου)· `jobConsumables/{id}` (ένα ανά μπουκάλι, με
     `packageSizeSnapshot` και `productName`, ώστε αλλαγή είδους να μη γράφει το ιστορικό)·
     `locationStats/{id}` (τελευταίες 10 καταναλώσεις ανά προϊόν, γράφει μόνο ο server). Το
     `location` του είδους είναι θέση στην αποθήκη — άσχετο με το `locations`.
   - **Προϊόντα ανάθεσης** (απόφαση του χρήστη, 6/12/2026): προαιρετικό `jobs/{id}.assignedProducts` = `[{ productId, productName, count, sizeMl? }]` (έως 20), στη μορφή του check-in: υγρό = πλήθος + μέγεθος μπουκαλιού, τεμάχιο = πλήθος. Μέγεθος: της συσκευασίας του είδους αν υπάρχει, αλλιώς το ορίζει ο Διαχειριστής στη φόρμα. Τα γράφει μόνο ο Διαχειριστής (create και, όσο η εργασία είναι `assigned`, update· `hasValidAssignedProducts` στα rules ελέγχει μόνο λίστα ≤ 20, γιατί τα rules δεν κάνουν βρόχο· το σχήμα το διαβάζει ο `parseAssignedProducts`). **Χωρίς τιμές.** Το check-in προσυμπληρώνει το πρόχειρο μία φορά (`draftFromAssigned`, μόνο αν δεν υπάρχει ήδη πρόχειρο, χωρίς νέο κλειδί localStorage), η συσκευασία του είδους υπερισχύει, και πάνω από τη λίστα φαίνεται «Ανατέθηκαν: …». Το banner «Νέο έργο» δείχνει «· N προϊόντα». Δεν αλλάζει κόστος ή υποβολή. Push για νέα ανάθεση **δεν** υπάρχει (μόνο το banner)· είναι ξεχωριστό επόμενο βήμα. Σενάριο: `org-isolation` («Firestore: assignedProducts»).
   - **Ποιος:** όλοι έχουν την καταχώρηση στην καρτέλα «Εργασίες» και βλέπουν μόνο τις δικές τους
     εργασίες εκεί. Ο Διαχειριστής έχει επιπλέον, από το μενού χρήστη, Εργασίες (ανάθεση), Έργα και
     Κατανάλωση (αναφορά ανά προϊόν/έργο/εργάτη). **Rules:** ο Εργάτης φτιάχνει έργο μόνο με όνομα (δεν αλλάζει
     υπάρχον) και εργασία μόνο στο δικό του όνομα (`isOwnNewJob`)· μπουκάλια προσθέτει, αλλάζει και
     σβήνει μόνο στη δική του εργασία, μόνο μέχρι την υποβολή· `remainingFraction` ∈ {0, ¼, ½,
     ¾, 1}, `consumedAmount` ελέγχεται με πράξη, το μέγεθος με το `isValidBottleSize` (ίδιο με του
     είδους, ή ακέραιο 50–20000 αν το είδος δεν έχει· όχι σε μηχανήματα). Τα `anomaly*`, `incompleteBottles`, `missingPhoto`,
     `totals` τα γράφει μόνο το trigger `onJobSubmitted`.
   - **Ανωμαλία:** κατανάλωση > 1,5× ο μέσος όρος του έργου, από τις τελευταίες 10
     εργασίες **που χρησιμοποίησαν το προϊόν**, με τουλάχιστον 3. Ρυθμίσεις στο `JOB_CONFIG` —
     **ίδιο σε `lib/consumption.ts` και `functions/src/jobs-logic.ts`** (το ελέγχει το test), μαζί
     με το `requireCheckoutPhoto`. Στη σύνοψη φαίνεται από το `locationStats` (το διαβάζει κάθε
     ρόλος) και κρύβεται όταν δεν υπάρχει μέσος όρος· η οριστική ένδειξη γράφεται στον server.
   - **Offline:** οι εγγραφές μένουν στη Firestore της συσκευής, το σχόλιο στο
     `stocktracer_job_draft_v2_<jobId>`, το ανοιχτό έργο στο `stocktracer_job_project_v1_<userId>`,
     το πρόχειρο του check-in στο `stocktracer_job_checkin_v2_<userId>_<projectId>`, η φωτογραφία στο IndexedDB
     (`lib/jobPhotos.ts`, συμπιεσμένη) μέχρι να ανέβει (`photoPending`). Ανεβαίνει μόνη της με το
     άνοιγμα της εφαρμογής και με το `online`, και μετά την υποβολή.
     Μετά την υποβολή η φωτογραφία ανεβαίνει **μόνο μία φορά** και **μόνο αν περίμενε στη συσκευή** (`photoPending`): τα Storage rules δέχονται create σε submitted εργασία μόνο με `photoPending: true`, ποτέ αντικατάσταση, και τα rules της Firestore δεν αφήνουν τον Εργάτη να ξαναβάλει `photoPending: true` μετά το submitted. Το `uploadPhoto` περιμένει `waitForPendingWrites` και σε `storage/unauthorized` εγκαταλείπει τη φωτογραφία (όχι retry). Το `compressPhoto` δεν επιστρέφει ποτέ το αρχικό αρχείο (jpeg < 4,5 MB, αλλιώς toast «τράβηξε νέα»). Το `submitJob` **δεν** περιμένει το ανέβασμα.
   - **Storage:** `storage.rules` — μόνο ο ίδιος γράφει στο `organizations/{orgId}/jobPhotos/{uid}/…`, jpeg/png/webp έως 5 MB, μόνο `checkout.jpg`, μόνο σε δική του εργασία·
     διαβάζουν ο ίδιος και οι Διαχειριστές του οργανισμού. Η εργασία κρατά τη **διαδρομή** (`checkoutPhotoPath`, τα rules
     δέχονται μόνο τη δική της), **ποτέ download URL**, και η εικόνα κατεβαίνει με `getBlob` (`JobPhoto`, `jobPhotoRef`), ώστε
     κάθε λήψη να περνά από τα rules. Στην παραγωγή το `getBlob` θέλει CORS στον κάδο (βήματα deploy). Emulator: θύρα 9190.
   - **Tests:** `npm test` (`tests/consumption.test.ts`, `node --test` χωρίς dependencies).
   - **Αρχικά προϊόντα:** `npm run seed-products --prefix functions -- --org "<id οργανισμού>"`, μόνο χειροκίνητα (βλ.
     «Καμία demo/seed»)· δεν γράφει διπλά. Η κατανάλωση **δεν** μειώνει το απόθεμα (απόφαση
     του χρήστη, 7/11/2026): το απόθεμα μετρά κλειστές συσκευασίες, εδώ μετράμε ανοιχτά μπουκάλια.
6δ. **Κόστος υλικών (απόφαση του χρήστη, 9/11/2026).** Τιμές **μόνο για Διαχειριστή, πάντα χωρίς ΦΠΑ**.
   - **Πού:** `itemPrices/{itemId}` (`price`, μόνο Διαχειριστής στα rules) και **όχι** στο `items`, που το
     διαβάζουν όλοι. Το snapshot είναι στο `jobCosts/{jobId}` (`costTotal`, `uncosted`, `products`), που το
     γράφει μόνο το `onJobSubmitted` και το διαβάζει μόνο ο Διαχειριστής — **όχι** στο `jobs`, που το διαβάζει
     ο Εργάτης. Μην ξαναβάλεις τιμή ή κόστος σε έγγραφο που διαβάζει Εργάτης.
   - **Υπολογισμός** (`bottleCost`, `costOfProducts`, ίδια σε `lib/consumption.ts` και `functions/src/jobs-logic.ts`,
     το ελέγχει το test): ποσότητα × τιμή / επίσημο `packageSizeMl`. Χωρίς τιμή ή επίσημο μέγεθος: «—».
     Στρογγυλοποίηση μόνο στην εμφάνιση (`formatCost`, «1,20 €»). Το σύνολο αθροίζει όσα υπολογίζονται και
     γράφει «· χωρίς N προϊόντα». Παλιές εργασίες χωρίς snapshot: «—», ποτέ με τις σημερινές τιμές.
   - **Οθόνες, μόνο Διαχειριστής, με την ένδειξη «χωρίς ΦΠΑ»:** Σύνοψη (τρέχουσες τιμές), Λεπτομέρειες
     (snapshot), Κατανάλωση (σύνολο, ανά έργο, ανά εργάτη· Από/Έως φιλτράρει όλη την οθόνη εκτός από τα
     «Μεγέθη από εργάτες»).
6ε. **Τρόπος μέτρησης (απόφαση του χρήστη, 9/11/2026).** `items.measureMode`: `liquid` (Υγρό), `piece` (Τεμάχιο),
   `equipment` (Εξοπλισμός). Χωρίς πεδίο = Υγρό, σε client και rules (`parseMeasureMode`, `lib/measure.ts`).
   - **Αρχική τιμή:** `inferMeasureMode` (όνομα, κατηγορία, μέγεθος), ίδια σε φόρμα και εισαγωγή. Δεν
     αντικαθιστά τιμή που υπάρχει.
   - **Τεμάχιο:** έγγραφο `jobConsumables` με `measureMode: 'piece'`, `packageSizeSnapshot: 0`,
     `remainingFraction` 1 (επέστρεψε) ή 0 (τελείωσε), `consumedAmount` = 1 − remainingFraction. Τα rules το
     επιβάλλουν. Στις οθόνες «τεμ.» και «τελείωσε / επέστρεψε», ποτέ «μπουκάλι» ή ml. Το «Επιστρέφουν» μετρά
     χωριστά (`returningText`).
   - **Παλιές εργασίες:** ο τύπος κρίνεται από το έγγραφο του μπουκαλιού, όχι από το είδος. Μη διαβάσεις το
     `items.measureMode` για εργασία που έχει ξεκινήσει.
   - **Κόστος:** `productCost`, ίδιο σε `lib/consumption.ts` και `functions/src/jobs-logic.ts` (το ελέγχει το
     test): ολόκληρη η τιμή για όσα τελείωσαν, 0 αν κανένα, null αν τελείωσε χωρίς τιμή.
   - **Μόνο υγρά:** ανωμαλία, `locationStats`, «Μεγέθη από εργάτες». Ο εξοπλισμός δεν εμφανίζεται στο βήμα 1.
7. **Οι κατηγορίες είναι παράγωγο των ειδών.** Δεν υπάρχει κλειστή λίστα: το
   `categories` του `StockContext` υπολογίζεται από τα `items` (γνωστές πρώτα, μετά
   αλφαβητικά — `sortCategories`). Μην ξαναφέρεις σταθερό array κατηγοριών στα components.
8. **Εισαγωγή αρχείου (`importItems`).** CSV/JSON, χωρίς dependencies, με parser στο
   `lib/importFile.ts`. «Προσθήκη» δεν ξαναβάζει υπάρχοντα ονόματα (κανονικοποίηση: πεζά, χωρίς τόνους,
   χωρίς διπλά κενά), αλλά τους δίνει την τιμή του αρχείου, και μέγεθος μόνο αν δεν έχουν. Όνομα που
   ταιριάζει με πολλά είδη δεν ενημερώνει κανένα και μπαίνει στα ύποπτα. «Αντικατάσταση» διαγράφει τα
   υπάρχοντα είδη και τις τιμές τους **αλλά κρατά** το ιστορικό κινήσεων. Κάθε εισαχθές είδος με ποσότητα
   > 0 γράφει κίνηση «Εισαγωγή αρχείου».
   - **Τιμή** (`parsePrice`, `moneyField`): στήλες Τιμή, Τιμή μον., €, Price κ.λπ. Οι Αξία/Σύνολο δεν είναι
     τιμή. Αποθηκεύεται **πάντα χωρίς ΦΠΑ**: αν η μόνη στήλη είναι «με ΦΠΑ» ή «Τελική», δεν εισάγεται και
     εμφανίζεται προειδοποίηση.
   - **Μέγεθος** (`extractPackageSizeMl`): πρώτα από στήλη (Συσκευασία, Μέγεθος, Περιεκτικότητα), αλλιώς
     από το όνομα. Τα κιλά μετρούν ως λίτρα, με ένδειξη «από kg». Πολλά μεγέθη ή γραμμάρια: κενό, δεν
     μαντεύουμε. Δεν αλλάζει ποτέ το `usageActive`. Διορθώνεται στην προεπισκόπηση πριν την αποθήκευση.
9. **PDF:** το `importFile.ts` δέχεται εξαγωγές γραμμών (`PdfRowData[]`) από `lib/pdf.ts`
   (pdfjs-dist, dynamic import + worker). Αν δεν βρεθεί κεφαλίδα, το import αποτυγχάνει με
   σαφές μήνυμα — δεν υποθέτουμε σειρά στηλών. Το `pdfRowsToParsedImport` είναι φτιαγμένο
   για πραγματικά έγγραφα (δελτία παραγγελίας, καταλόγους με ενότητες):
   - **ενότητες:** κάθε κεφαλίδα ξεκινά πίνακα· κάθε τίτλος (γραμματοσειρά ≥1.25× του
     κειμένου, `PdfCell.size`) τον κλείνει. Τίτλος ακριβώς πάνω από κεφαλίδα = κατηγορία
     των ειδών («1. Υγρά…» → «Υγρά…»). Κείμενο εκτός πινάκων αγνοείται.
   - **κεφαλίδα:** στήλη ονόματος + μία ακόμη αναγνωρισμένη (ή ακριβές «Προϊόν» δίπλα σε
     άλλες στήλες). Φράσεις έως 4 λέξεις· κοντινές λέξεις ενώνονται («ΚΩΔΙΚΟΣ / REF ΕΙΔΟΥΣ»)
     και αρκεί μία λέξη να ταιριάζει. Κεφαλίδες σε δύο γραμμές μετράνε. Πολλές στήλες
     περιγραφής («Χρήση», «Συσκευασία») ενώνονται με « · ».
   - στήλες κωδικού/Α/Α αγνοούνται ρητά (`IGNORED_HEADER_WORDS`).
   - αρίθμηση σελίδων και κείμενο που επαναλαμβάνεται στις άκρες σελίδων (εκτός από
     κεφαλίδες πινάκων) αφαιρούνται· γραμμές συνόλων (`TOTAL_WORDS`) δεν γίνονται είδη.
   - **γραμμές (απόφαση του χρήστη, 9/11/2026):** σε πίνακα, κάθε γραμμή με κείμενο στη στήλη
     ονόματος είναι **ένα είδος**, ακόμη κι αν οι άλλες στήλες είναι κενές. Δύο είδη δεν ενώνονται
     ποτέ. Μια γραμμή με μόνο όνομα ενώνεται με το είδος από πάνω ή από κάτω μόνο αν απέχει το πολύ
     μία γραμμή κειμένου και σαφώς λιγότερο από την τυπική απόσταση του πίνακα (`close`). Αν
     θα μπορούσε να ανήκει και στα δύο: αγνοείται ως «ασαφές σε ποιο είδος ανήκει». Γραμμές που
     έχουν και οι δύο δεδομένα ενώνονται μόνο ως **συνέχεια κελιών** (`continuesCells`), αν ισχύουν
     όλα: ο ίδιος έλεγχος απόστασης, η δεύτερη χωρίς Α/Α, κωδικό ή αριθμούς, κάθε στήλη της έχει
     κείμενο και στην από πάνω, και η δεύτερη αρχίζει με πεζό ή η πρώτη αφήνει κάτι ανοιχτό
     (παρένθεση, παύλα/ενωτικό, κόμμα). Αλλιώς, αν είναι κοντά, η δεύτερη σημειώνεται ύποπτη.
   - **όρια πίνακα:** υποσημειώσεις (μακριά από τον πίνακα, μετά τα σύνολα, αριστερότερα από τα
     ονόματα) και κείμενο που περνά πάνω από ολόκληρη στήλη δεν γίνονται είδη.
   - **καμία σιωπηλή απώλεια:** κάθε ανάγνωση (PDF, CSV, JSON, Word) επιστρέφει `sections`,
     `ignored` (γραμμή και λόγος), `suspect` (μόνο τα αμφίβολα: ασαφείς γραμμές, «ίσως συνέχεια
     του…», μέγεθος και μετά κι άλλο κείμενο) και `joined` (ενώσεις που πέρασαν τον έλεγχο, απλή
     πληροφορία σε κλειστή ενότητα), και η προεπισκόπηση τα δείχνει όλα.
   Δοκιμές: `tests/pdf-import.test.ts` με το `tests/fixtures/katalogos-dokimi.pdf`. Δοκιμάστε κάθε
   αλλαγή και με πραγματικά PDF (`extractRowsFromDocument` τρέχει και σε Node με το
   `pdfjs-dist/legacy/build/pdf.mjs`). Δοκιμασμένα: κατάλογος 6 σελίδων (90 είδη), δελτίο
   παραγγελίας 1 σελίδας (15), δελτίο 2 σελίδων με σύνολα/ΦΠΑ (20).
10. **Word (.docx):** το `lib/docx.ts` διαβάζει το ZIP χωρίς dependencies (`DecompressionStream`
   + `DOMParser`) και επιστρέφει τους πίνακες του εγγράφου (ή παραγράφους με tabs αν δεν
   υπάρχει πίνακας). Το `tablesToParsedImport` ψάχνει κεφαλίδα «Όνομα» στις πρώτες 10
   γραμμές κάθε πίνακα και χρησιμοποιεί τον ίδιο `parseTable` με το CSV. Τα παλιά `.doc` δεν
   υποστηρίζονται (μήνυμα «Αποθήκευση ως .docx»).

## Ειδοποιήσεις Διαχειριστών

- Κανάλια: **Web Push** (FCM, data messages που εμφανίζει ο δικός μας service worker
  `sw/sw.ts` — vite-plugin-pwa `injectManifest`) και **email** (Resend HTTP API, χωρίς SDK).
- Server: `functions/src/notifications.ts` (triggers, αποστολή, καταγραφή στο `notificationLog`)
  + `functions/src/notify-logic.ts` (καθαρή λογική: ρυθμίσεις, `isSummaryDue`, κείμενα —
  ελέγχεται απευθείας). Κοινά (init, ρόλοι, `requireAdmin`) στο `functions/src/shared.ts`.
- Άμεσο: trigger στο `movements` για `αναφορά` + `out` — μόνο αναφορές που πέρασαν τα rules·
  όχι στον ίδιο που ανέφερε. Σύνοψη: `onSchedule` ανά 15', ώρα Ελλάδας, παράθυρο 60', μία
  φορά την ημέρα (`lastSummaryDate`, γράφεται και χωρίς ελλείψεις). Και τα δύο ελέγχουν ρόλο
  Διαχειριστή από το έγγραφο.
- Ρυθμίσεις: `notificationSettings/{uid}` — μόνο ο ίδιος Διαχειριστής (rules)· ίδιες
  προεπιλογές σε client και server (push ναι, email όχι, 08:00). `tokens` ≤ 20 συσκευές·
  άκυρα tokens καθαρίζονται από τον server. Σβήνεται με τον κωδικό.
- **Νέα ανάθεση εργασίας (απόφαση του χρήστη, 6/12/2026):** trigger `notifyOnJobAssigned` (`onDocumentCreated` στο `jobs`): **μόνο push**, μόνο στον `workerId` της εργασίας όταν `status == 'assigned'`, με «Νέο έργο: X» και «Ανατέθηκε σε εσάς · N προϊόντα» (`buildNewJob`). Δεν ειδοποιείται όποιος ανέθεσε στον εαυτό του (`assignedBy` = uid του Διαχειριστή, που ελέγχουν τα rules· `newJobRecipientUid`), ούτε όποιος έκλεισε τη ρύθμιση `newJob` (προεπιλογή ανοιχτή), ούτε διαγραμμένο μέλος· χωρίς συσκευή καταγράφεται «skipped-no-device». Ίδιο όριο φρεσκάδας `isFreshEvent` (μόνο `event.time`). Οι ρυθμίσεις του Εργάτη είναι στο ίδιο `notificationSettings/{uid}` αλλά **μόνο** `tokens` και `newJob` (rules `notificationKeys`)· τα `email`, `instantOut`, `dailySummary` και οι δοκιμές είναι του Διαχειριστή. Ο Εργάτης τις βρίσκει στο μενού χρήστη → «Ειδοποιήσεις». Η άδεια του browser ζητείται **μόνο** με πάτημα του κουμπιού (`enablePush`), ποτέ στο άνοιγμα· στο iPhone εκτός αρχικής οθόνης δεν υπάρχει κουμπί, μόνο οδηγία. Σενάρια: `org-functions`, `org-isolation`, `notify-worker`.
- Client: `lib/pushNotifications.ts` (υποστήριξη, iPhone εκτός αρχικής οθόνης, εγγραφή
  συσκευής) και `NotificationSettingsView` (από το μενού χρήστη, `activeTab = 'settings'`).
  Πάτημα ειδοποίησης → `/?tab=orders` ή μήνυμα `open-url` από τον service worker.
- Παράμετροι: `VITE_FIREBASE_VAPID_KEY` (client), secret `RESEND_API_KEY`, `EMAIL_FROM` στο
  `functions/.env` (απλή μεταβλητή — όχι `defineString`, που οι emulators δεν διαβάζουν σωστά).
  Emulators: `functions/.secret.local` / `.env.local` (gitignored).

## PWA και συνεδρία

- Εικονίδια: πηγή το `public/app-icon.svg` (κόκκινος ρόμβος `#ef233c` σε μαύρο, με αχνό εσωτερικό ρόμβο, μέσα στη ζώνη ασφαλείας 80%)·
  favicon (`favicon.svg`, `favicon-48.png`) = μόνο ο κόκκινος ρόμβος, χωρίς εσωτερικό (δεν διαβάζεται στα 48px)·
  PNG `pwa-192.png`, `pwa-512.png`, `pwa-maskable-512.png` και `apple-touch-icon.png` (180, iPhone — το iOS
  δεν δέχεται SVG). Αν αλλάξει το SVG: `node scripts/make-icons.mjs`. `theme_color`/`background_color` = `#000000`.
- Manifest στο `vite.config.ts` (όνομα «Monteil Depot», `standalone`, portrait).
  Ελεγμένο με τον έλεγχο εγκαταστασιμότητας του Chrome (κανένα σφάλμα) και άνοιγμα χωρίς δίκτυο.
- **Η συνεδρία δεν λήγει:** ο χρήστης μένει συνδεδεμένος μέχρι «Αποσύνδεση» ή διαγραφή του
  κωδικού του (Firebase Auth στο IndexedDB· local: `stocktracer_session_v2` χωρίς `expiresAt`).
  Έτσι μια αναφορά θέλει **1 πάτημα** από το άνοιγμα της εγκατεστημένης εφαρμογής.
- Ανθεκτική ανάγνωση ειδών: ελλιπή έγγραφα (χωρίς όνομα/κατηγορία/μονάδα) παίρνουν προεπιλογές
  — ένα κακό έγγραφο δεν πρέπει να ρίχνει την εφαρμογή (δεν υπάρχει ακόμη error boundary).

## Γλώσσα & στυλ κώδικα

- Function components + hooks, named exports (`export const X: React.FC`), `type` imports.
- Ποσότητες πάντα sanitized: `Math.max(0, ...)`, ακέραιοι.
- Μην προσθέτεις dependencies χωρίς λόγο.
- Μην αγγίζεις το `dist/` — είναι build artifact (gitignored).

## App Check (reCAPTCHA Enterprise)

- **Client** (`src/lib/firebase.ts`): `initializeAppCheck` με `ReCaptchaEnterpriseProvider(VITE_RECAPTCHA_SITE_KEY)` και
  `isTokenAutoRefreshEnabled`, **πριν** από Firestore/Storage/Functions. Αποτυχία = `console.warn`, ποτέ crash. Στους emulators
  ο provider είναι `CustomProvider` με ανυπόγραφο δοκιμαστικό token (debug token δεν ανταλλάσσεται χωρίς backend)· σε dev απέναντι
  σε πραγματικό project debug token μόνο με ρητό `VITE_APPCHECK_DEBUG_TOKEN`, ποτέ σε production build.
  Το `VITE_RECAPTCHA_SITE_KEY` είναι υποχρεωτικό στο production build (`vite.config.ts`) και στο `preflight`.
- **Functions:** κάθε παραγωγική callable ορίζεται με `onAppCheckedCall(name, options, handler)` (`shared.ts`), **ποτέ** με
  σκέτο `onCall` (το ελέγχει `tests/app-check.test.ts`· εξαίρεση μόνο οι `e2e*` των emulators). Το `enforceAppCheck` έρχεται από
  `APP_CHECK_ENFORCE` (`functions/.env`, προεπιλογή `false`· το SDK δέχεται μόνο boolean, όχι `defineBoolean`). Με enforce κλειστό
  γράφεται μία γραμμή `appcheck` ανά αίτημα (`{function, valid, enforced:false}`, χωρίς προσωπικά δεδομένα).
- **Μην ανοίξεις το enforce** χωρίς τη διαδικασία της `docs/DEPLOY_CHECKLIST.md`, Η3 (metrics 2–3 μέρες· πρώτα Functions, μετά
  Firestore και Storage από το Console).
- **CSP:** τα reCAPTCHA domains είναι στενά, με path (`script-src https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/`,
  `frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/`, `connect-src` στα
  `recaptchaenterprise`/`content-firebaseappcheck.googleapis.com` και `https://www.google.com/recaptcha/`). Το σενάριο `csp` τρέχει
  σε emulator mode, άρα **δεν** φορτώνει το πραγματικό reCAPTCHA: τα domains επιβεβαιώνονται στην παραγωγή (Η2/Η3).
- **e2e:** `tests/e2e/app-check.mjs` (δικό του emulator Functions στη θύρα 5301, `firebase.appcheck.json`).

## Security headers και CSP

- Ορίζονται στο `firebase.json` (`hosting.headers`, source `**`): `Content-Security-Policy` (**enforcing**), HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` (`camera=(self)`: η φωτογραφία εργασίας), COOP `same-origin-allow-popups`. **Μην αλλάξεις τα `Cache-Control`** (το ελέγχει το `tests/headers.test.ts`).
- Το CSP είναι **enforcing** (από 28/11/2026, `docs/DEPLOY_CHECKLIST.md`, Η2): το `tests/headers.test.ts` αποτυγχάνει αν ξαναβρεθεί το όνομα `Content-Security-Policy-Report-Only`. **Μην το γυρίσεις σε Report-Only.** Αλλαγή της πολιτικής μόνο μαζί με το σενάριο `csp`.
- Νέα εξωτερική πηγή (script, font, API, iframe) = αλλαγή στο CSP **και** έλεγχος με το σενάριο `csp` (`tests/e2e/csp.mjs`: build, server με τα πραγματικά headers, όλες οι οθόνες, αποτυγχάνει σε κάθε παραβίαση). Όχι `unsafe-eval`, όχι `unsafe-inline` στα scripts. Το `style-src 'unsafe-inline'` χρειάζεται (React inline styles).
- Το hosting emulator του firebase-tools **δεν εφαρμόζει headers στα Windows** (`glob-slasher`)· γι' αυτό το `csp` χρησιμοποιεί τον δικό του server (`tests/e2e/helpers/hosting.mjs`) που διαβάζει το `firebase.json`. Το build του σεναρίου είναι με `NODE_ENV=development` (το production build αγνοεί σκόπιμα τους emulators).
- Η Inter είναι self-hosted (`@fontsource-variable/inter`, μόνο latin + greek, `@font-face` στο `src/index.css`, τα `.woff2` στο precache): **μην ξαναβάλεις Google Fonts** — το `font-src` είναι `'self' data:`.

## Γνωστά θέματα (γνωστά, όχι προς «διόρθωση» χωρίς συζήτηση)

- Οι κωδικοί είναι του Firebase Auth (email + κωδικός ≥ 8 χαρακτήρες, password policy στο Console): τα όρια προσπαθειών τα
  βάζει το ίδιο το Auth (`auth/too-many-requests`). Δεν έχουμε δικό μας rate limit. App Check: υλοποιημένο χωρίς enforce (βλ. «App Check» παραπάνω).
- Ο έλεγχος `not-owner` στο UI του διακόπτη αναφοράς (`decideReportToggle`) γίνεται με το `statusBy` (όνομα), όχι με userId. Ιδανικά θα γινόταν με userId (π.χ. `statusById` στο είδος), για την περίπτωση που δύο Εργάτες έχουν το ίδιο όνομα ή κάποιος αλλάξει όνομα. Δεν επηρεάζει την ασφάλεια: την οριστική απόφαση παίρνουν τα rules με το `userId` της κίνησης αναφοράς· το χειρότερο στο UI είναι toast αντί για ακύρωση, ή `permission-denied` που εμφανίζεται ως toast.
- Ανενεργός οργανισμός: η νέα σύνδεση απορρίπτεται, αλλά οι ανοιχτές συνεδρίες συνεχίζουν. Η λύση (έλεγχος στο
  `requireMember` και script απενεργοποίησης με ακύρωση των refresh tokens) είναι στο «Σε αναμονή» του πλάνου.
- Τα unit tests (`npm test`) καλύπτουν κατανάλωση, εισαγωγή αρχείων, διαδρομές και οργανισμούς· δεν υπάρχει πλήρες test
  suite. Τα κενά των σεναρίων browser είναι στο «Κενά κάλυψης» του `docs/ORGANIZATIONS_PLAN.md`.
