# security-status.md — Έλεγχος ασφάλειας (18/11/2026)

**Ενημέρωση:** οι §7, §8, §9 (emulators) και §12 (κωδικοί) είναι **κλειστές** με αλλαγές κώδικα· βλ. τις σημειώσεις «ΚΛΕΙΣΤΟ» παρακάτω. Τα υπόλοιπα ευρήματα (§1–§6, §10–§11) παραμένουν όπως καταγράφηκαν στον αρχικό έλεγχο. Έλεγχοι: `npm run build`, build functions, `npm test` (252), και όλα τα e2e (23 σενάρια, 0 αποτυχίες).

(Αρχικός έλεγχος, μόνο ανάγνωση:) Κανένας κώδικας δεν άλλαξε. Σύμβολα: ✓ ικανοποιείται · ✗ δεν ικανοποιείται / κενό · ? Άγνωστο.
Branch `main`, commit `8f59a97`. Τα `αρχείο:γραμμή` είναι ενδεικτικά (από την ώρα του ελέγχου).

## Σύνοψη κινδύνων (κατά προτεραιότητα)

1. ✓ **Storage:** **ΚΛΕΙΣΤΟ** (`security: storage rules — κλείδωμα φωτογραφίας μετά την υποβολή, τύπος και μέγεθος`): μετά το `submitted` μόνο πρώτη δημιουργία με `photoPending`, `image/(jpeg|png|webp)`, < 5 MB, μόνο `checkout.jpg` σε δική του εργασία (§5).
2. ✓ **Firestore movements/jobs/jobConsumables:** **ΚΛΕΙΣΤΟ** (SEC4, `security: firestore rules — σχήμα και όρια στις κινήσεις Εργάτη`): `hasOnly`, `userDisplayName == myLabel`, `note ≤ 200`, αριθμητικά πεδία, `timestamp == request.time`, όρια κειμένου σε jobs/jobConsumables (§4).
3. ◐ **App Check:** υλοποιημένο **χωρίς enforce** (`security: App Check (reCAPTCHA Enterprise), χωρίς enforce στην αρχή`)· μένουν τα βήματα του Console και το enforce μετά από 2–3 μέρες metrics (§3, Η3). Blocking function: ✓ (§2). Η `requestSignup` προστατεύεται προς το παρόν μόνο με rate limit ανά IP.
4. ✓ **Hosting security headers:** **ΚΛΕΙΣΤΟ με επιφύλαξη** (`security: security headers στο hosting (CSP σε report-only)`): όλα τα headers, CSP σε Report-Only με μηδέν παραβιάσεις στο σενάριο `csp` (η Inter είναι πλέον self-hosted). Μένει: 1–2 μέρες Report-Only στην παραγωγή και μετά enforcing (§6).
5. ✗ **SW `notificationclick`:** το `url` δεν ελέγχεται ότι είναι ίδιου origin (§7).
6. ✗ **npm audit root:** 15 high (4 στο prod: firebase / @firebase/firestore / @grpc/grpc-js) (§11).
7. ? Τα prompts A–H του πλάνου Firebase Auth δεν βρέθηκαν στο repo (§1).

---

## 1. Παλιά σύνδεση με κωδικό οργανισμού

| Στοιχείο | Κατάσταση | Που |
|---|---|---|
| `loginWithCode` | ✓ δεν υπάρχει (μόνο σχόλιο ιστορικού) | `functions/scripts/migrate-emails.mjs:22` |
| `codes.ts` | ✓ δεν υπάρχει | `src/lib/`, `functions/src/` |
| `nameIndex` | ✓ μόνο ως `LEGACY_*` για καθαρισμό | `functions/src/paths.ts:38`, `cleanup-legacy.ts` |
| `orgCodes`, `loginAttempts` | ✓ μόνο ως `LEGACY_*`· καμία πρόσβαση στα rules (deny by default) | `functions/src/paths.ts:37`, `firestore.rules:483-497` |
| Σύνδεση με email+κωδικό | ✓ `signInWithEmailAndPassword` | `src/context/AuthContext.tsx:8`, `:468` |

Το `cleanup-legacy` υπάρχει, αλλά **? Άγνωστο** αν έτρεξε στην παραγωγή (δεν φαίνεται από το repo).

**Prompts A–H του πλάνου Firebase Auth: ? Άγνωστο.** Στα `docs/*.md` και στη ρίζα δεν υπάρχει κείμενο με τέτοια αρίθμηση
(`docs/` έχει μόνο `DEPLOY_CHECKLIST.md`, `ORGANIZATIONS_PLAN.md`, `USER_REGISTRATION.md`). Μπορώ να πω μόνο τι **φαίνεται** υλοποιημένο:
σύνδεση με email (✓), κανένα hash/κωδικός σε έγγραφο (✓), αίτηση εγγραφής `requestSignup` + έγκριση με script (✓ `functions/src/signup.ts`),
επαναφορά κωδικού με δική μας σελίδα (✓ `functions/src/password-reset.ts`, commits `66371cd`, `df870cb`), οργανισμοί με claim `orgId` (✓).
Δώσε το κείμενο του πλάνου για αντιστοίχιση ανά γράμμα.

## 2. Blocking functions

✓ `beforeUserCreated` (`functions/src/block-signup.ts`, εξάγεται από το `index.ts`): απορρίπτει κάθε δημιουργία χρήστη από client με `permission-denied` «Η εγγραφή γίνεται μόνο μέσω αίτησης». Υποχρεωτικό export στο `scripts/preflight.mjs`. Ο client δεν καλεί `createUserWithEmailAndPassword` ούτε `signInAnonymously` (grep στο `src`: κανένα αποτέλεσμα).
Έλεγχοι: unit `tests/block-signup.test.ts`, e2e `block-signup` (email signUp → `BLOCKING_FUNCTION_ERROR_RESPONSE`· `requestSignup` και `createAccessCode` δουλεύουν). **Περιορισμός emulator:** το ανώνυμο `accounts:signUp` δεν περνά από τη blocking function στον emulator (στην παραγωγή περνά)· καταγράφεται ως σημείωση.
`beforeUserSignedIn`: δεν υπάρχει (δεν ζητήθηκε).
**Εκκρεμεί (Console, δεν φαίνεται από το repo):** upgrade σε Identity Platform πριν το deploy· μετά, έλεγχος ότι η function είναι καταχωρημένη (Authentication → Settings → Blocking functions) και ότι στο Sign-in method είναι ενεργό **μόνο** το Email/Password.

## 3. App Check

**ΥΛΟΠΟΙΗΜΕΝΟ, ΧΩΡΙΣ ENFORCE ΑΚΟΜΗ** (`security: App Check (reCAPTCHA Enterprise), χωρίς enforce στην αρχή`).

- Client: ✓ `initializeAppCheck` με `ReCaptchaEnterpriseProvider(VITE_RECAPTCHA_SITE_KEY)`, `isTokenAutoRefreshEnabled`, πριν από Firestore/Storage/Functions (`src/lib/firebase.ts`). Αποτυχία → `console.warn`, όχι crash. Το `VITE_RECAPTCHA_SITE_KEY` είναι υποχρεωτικό στο production build (`vite.config.ts`) και στο `preflight`.
- Callables: ✓ οι 9 παραγωγικές (`createAccessCode`, `resetAccessCode`, `setAccessCodeRole`, `setAccessCodeEmail`, `deleteAccessCode`, `requestSignup`, `requestPasswordReset`, `sendSummaryNow`, `sendTestNotification`) ορίζονται με `onAppCheckedCall` (`functions/src/shared.ts`), που βάζει `enforceAppCheck: APP_CHECK_ENFORCE` (env, προεπιλογή `false`). Οι δύο `e2e*` (μόνο emulator) μένουν με σκέτο `onCall`. Το `tests/app-check.test.ts` αποτυγχάνει για παραγωγική callable με σκέτο `onCall`.
- Παρακολούθηση: ✓ με enforce κλειστό, μία γραμμή ανά αίτημα `{"message":"appcheck","function":…,"valid":bool,"enforced":false}` (χωρίς uid/email/IP/δεδομένα).
- CSP: ✓ στενά reCAPTCHA domains με path (script/frame/connect), `csp` e2e στο μηδέν. **Δεν** έχει δοκιμαστεί με το πραγματικό reCAPTCHA (τα e2e τρέχουν σε emulator mode): επιβεβαίωση στην παραγωγή, `docs/DEPLOY_CHECKLIST.md` Η3.
- e2e: ✓ `app-check` (δικό του emulator Functions): με enforce ανοιχτό και χωρίς token → `UNAUTHENTICATED`, με token περνά, με enforce κλειστό περνά και γράφεται η γραμμή. Περιορισμός: ο emulator δεν επαληθεύει υπογραφή token (λειτουργία `skipTokenVerification`) και δεν δέχεται ανώνυμο «άκυρο» token.
- ✗ **Μένουν (χειροκίνητα, Console):** κλειδί reCAPTCHA Enterprise, καταχώρηση στο App Check, deploy, 2–3 μέρες metrics, και μετά enforce: πρώτα Functions, μετά Firestore και Storage (Η3).
- Ειδικά ανοιχτές χωρίς σύνδεση: `requestSignup`, `requestPasswordReset` — προστατεύονται και με rate limit ανά IP/email· το App Check τις καλύπτει μόνο μετά το enforce.

## 4. firestore.rules — εγγραφές Εργάτη

Κεντρικός βοηθός: `changesOnly(keys)` = `diff().affectedKeys().hasOnly(keys)` (`firestore.rules:57-58`).

| Συλλογή / ενέργεια | `hasOnly` | userId == auth.uid | Όνομα | Μεγέθη |
|---|---|---|---|---|
| `items` update (Εργάτης) | ✓ `changesOnly` (`:162`, `:171`) | ✓ μέσω κίνησης `m.userId` (`:119`, `:131`, `:153`) | ✓ `statusBy == myLabel` (`:115`), `faultBy == myLabel` (`:148`) | ✓ `faultDescription` 3–200 (`:83`) |
| `movements` create (Εργάτης) | ✓ `keys().hasOnly` ανά τύπο (`αναφορά`: 13 πεδία, `βλάβη`: 10 με `note`) — `canCreateMovement` | ✓ `userId == auth.uid` | ✓ `userDisplayName == myLabel` (`isWorkerMovementShape`) | ✓ `note` string ≤ 200 για **όλους** τους ρόλους/τύπους (`isValidMovementNote`)· `amount == 0`, `quantityBefore/After` number 0..1e6, `timestamp == request.time` |
| `movements` update (Εργάτης) | ✓ `changesOnly(['undone'])` (`:219`) | ✓ `resource.data.userId == auth.uid` (`:217`) | — | — |
| `jobs` create (Εργάτης/Διαχειριστής) | ✓ `keys().hasOnly` (`isOwnNewJob`) | ✓ `workerId == auth.uid` | ✓ `workerName == myLabel` | ✓ `locationName` string ≤ 80, `locationAddress` string ≤ 200 (`hasValidJobLocationText`) |
| `jobs` update (Εργάτης) | ✓ `changesOnly` (`isJobCheckin/PhotoUpdate/Submit`, `:262-285`) | ✓ `resource.data.workerId == auth.uid` (`:301`) | — | ✓ `workerNote` ≤1000 (`:283`) |
| `jobConsumables` create | ✓ `keys().hasOnly` | ✓ `workerId == auth.uid` | ✓ `productName is string` | ✓ `productName.size() <= 120` |
| `jobConsumables` update | ✓ `changesOnly` | ✓ (`:337`) | — | ✓ τιμές από σύνολο |
| `locations` create (Εργάτης) | ✓ `keys().hasOnly` (`:229`) | ✓ `createdBy == auth.uid` | — | ✓ `name` 1–80 |
| `userPrefs` | ✓ `keys().hasOnly(['favorites'])` (`:371`) | ✓ `uid` | — | ✓ `favorites.size() <= 500` (`:373`)· ✗ δεν ελέγχεται ότι τα στοιχεία είναι strings ούτε το μήκος τους |
| `notificationSettings` (Διαχειριστής) | ✓ (`:389`, `:396`) | ✓ | — | ✓ `tokens.size() <= 20`, `email ≤ 200` (`:380-381`)· ✗ τα tokens δεν ελέγχονται ως strings/μήκος |
| `itemPrices` (Διαχειριστής) | ✓ (`:360`) | — | — | ✓ `0 < price < 1e6` |
| `items` create/update (Διαχειριστής) | ✗ χωρίς σχήμα/όρια (`:415`, `:416` → `isOrgAdmin`) | — | — | ✗ κανένα `size()` σε name/category κ.λπ. (εμπιστευόμενος ρόλος) |

Λοιπά: ✓ `movements`/`accessCodes`/`jobCosts`/`locationStats` δεν γράφονται από client· ✓ deny by default στο root (`:493-497`).
**ΚΛΕΙΣΤΟ (SEC4):** οι κινήσεις Εργάτη (`αναφορά`, `βλάβη` — οι μόνες που δημιουργεί· η αναίρεση είναι `update` μόνο του `undone`, ήδη `changesOnly`) έχουν πλέον σχήμα και όρια. Αποφάσεις:
- Τα επιτρεπόμενα πεδία είναι ακριβώς όσα γράφουν `reportStatus`/`reportFault` στο `StockContext` (αναφορά: `itemId, itemName, type, amount, quantityBefore, quantityAfter, status, previousStatus, previousStatusBy, previousReportId, userId, userDisplayName, timestamp`· βλάβη: τα ίδια χωρίς τα `status/previous*`, με `note`). Η αναφορά **δεν** δέχεται `note`.
- `amount == 0` (ο client το γράφει πάντα 0 σε αυτούς τους τύπους). Τα `quantityBefore/After` ελέγχονται **μόνο** ως αριθμοί 0..1e6, **όχι** ίσα με την ποσότητα του είδους: μια συσκευή εκτός δικτύου έχει παλιά ποσότητα (ο Διαχειριστής μπορεί να την άλλαξε στο μεταξύ) και η αναφορά θα απορριπτόταν ως «Έχει ήδη δηλωθεί». Το είδος δεν αλλάζει ποσότητα από Εργάτη (`changesOnly`), άρα δεν υπάρχει κέρδος για επιτιθέμενο.
- `timestamp == request.time`: ο client γράφει `serverTimestamp()`, που η Firestore λύνει στην άφιξη — και μετά από offline. Ώρα συσκευής → 403. Το e2e `org-functions` που έστελνε ώρα συσκευής από Εργάτη άλλαξε: τώρα ελέγχει 403 για ώρα συσκευής, 200 για serverTimestamp μετά από «offline», και ότι το trigger ειδοποιεί σε κίνηση με παλιό `timestamp` (γραμμένη από owner, ώστε να μένει καλυμμένο το `isFreshEvent`).
- Το όριο `note ≤ 200` ισχύει και για τον Διαχειριστή (όλοι οι τύποι)· το `hasOnly`/`timestamp` μόνο για τον Εργάτη (ο Διαχειριστής γράφει κι άλλους τύπους με άλλα πεδία — ανοιχτό για μελλοντικό σφίξιμο).
- Δοκιμές: `roles-api` (extra πεδίο, πλαστό `userDisplayName`, note 5000, amount string/≠0, quantity string/εκτός εύρους, ώρα συσκευής — για αναφορά και βλάβη → 403· κανονική αναφορά, αναίρεση, βλάβη → 200), `org-functions` (offline→online), `org-isolation` (locationName 81, locationAddress 201, productName 121 / όχι string → 403).

## 5. storage.rules

**ΚΛΕΙΣΤΟ** (commit «security: storage rules — κλείδωμα φωτογραφίας μετά την υποβολή, τύπος και μέγεθος»).

- ✓ Διαδρομή με orgId: `organizations/{orgId}/jobPhotos/{uid}/{jobId}/{file}`. Μέλος + ρόλος από τη Firestore, όχι από το token. Ανάγνωση: ο ίδιος ή Διαχειριστής (όπως πριν).
- ✓ Εγγραφή: `request.auth.uid == uid`, `file == 'checkout.jpg'`, `size < 5 MB`, `contentType` `image/(jpeg|png|webp)` (όχι svg/heic/gif), και `firestore.get` της εργασίας: υπάρχει και `workerId == auth.uid`.
- ✓ Κατάσταση εργασίας: `status != 'submitted'` → create και update (ξανατράβηγμα πριν την υποβολή). `status == 'submitted'` → **μόνο create** (`resource == null`) **και** `photoPending == true`· update/αντικατάσταση → 403.
- ✓ Firestore (`isJobPhotoUpdate`): σε submitted εργασία ο Εργάτης αλλάζει μόνο `photoPending` true → false (με τη διαδρομή). Δεν ξαναβάζει `true` ούτε από false ούτε χωρίς πεδίο.
- ✓ Delete: δεν υπάρχει `allow delete` ⇒ απορρίπτεται.
- ✓ Client: `compressPhoto` δεν πέφτει ποτέ πίσω στο αρχικό αρχείο — jpeg < 4,5 MB (δεύτερο πέρασμα 1200px/0,7), αλλιώς toast «Η φωτογραφία δεν μπορεί να χρησιμοποιηθεί, τράβηξε νέα». Το `contentType` είναι πάντα `image/jpeg`. Το `uploadPhoto` περιμένει `waitForPendingWrites` (ώστε τα rules να βλέπουν την εργασία στον server) και σε `storage/unauthorized` σταματά: σβήνει το τοπικό αντίγραφο και το `photoPending` (αν το αρχείο υπάρχει ήδη, κρατά και τη διαδρομή). Το `submitJob` δεν περιμένει το ανέβασμα (υποβολή χωρίς σύνδεση).
- ✓ Έλεγχος: `org-isolation` («Storage: φωτογραφία εργασίας»: 403 σε αντικατάσταση σε submitted, create με photoPending false, ξένο jobId/uid, svg, heic, gif, άλλο όνομα, 6 MB· OK σε κανονική ροή και σε ροή offline· 403 στη Firestore για photoPending true) και `jobs-steps` (offline στον browser).
- Σημείωση emulator: αξιολογεί και την αντικατάσταση ως `create`, γι' αυτό το `resource == null` είναι μέσα στον κλάδο του submitted.
- Client: ✓ `getBlob(jobPhotoRef(...))` (`src/components/JobPhoto.tsx:18`)· ✓ ούτε `getDownloadURL` πουθενά στο `src`.

## 6. firebase.json — headers στο hosting

**ΚΛΕΙΣΤΟ (CSP σε Report-Only)** — `firebase.json`, `hosting.headers`, source `**` (τα `Cache-Control` αμετάβλητα: `/assets/**` → `public, max-age=31536000, immutable`, `/`, `index.html`, `sw.js`, `registerSW.js`, `manifest.webmanifest` και `**/!(*.*)` → `no-cache`):

- ✓ `Content-Security-Policy-Report-Only`: `default-src 'self'`, `script-src 'self'` + gstatic/google/apis.google.com, `connect-src` Firebase (`*.googleapis.com`, `*.cloudfunctions.net`, `*.run.app`, Storage, FCM, Installations, `www.google.com`), `img-src 'self' data: blob:`, `style-src 'self' 'unsafe-inline'`, `font-src 'self' data:`, `worker-src 'self' blob:`, `frame-src` google + `*.firebaseapp.com`, `manifest-src 'self'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `object-src 'none'`.
- ✓ `Strict-Transport-Security: max-age=31536000; includeSubDomains` (χωρίς `preload`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), geolocation=(), microphone=()`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`.
- ✓ **Το pdfjs δεν φορτώνει τίποτα από CDN**: ο worker είναι `new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url)` (ίδιο origin, `worker-src 'self'`) και `disableFontFace: true` (§8), άρα δεν χρειάστηκε επιπλέον πηγή.

**Δοκιμή** (`tests/e2e/csp.mjs`, στο `npm run test:e2e`): build, server με τα πραγματικά headers, και browser σε σύνδεση, εγγραφή, αναμονή, «Ξέχασα τον κωδικό», `AuthActionScreen` (πραγματικός oobCode), Απόθεμα, αναφορά, εισαγωγή PDF και Word, ειδοποιήσεις (ενεργοποίηση push με ψεύτικο VAPID key), εργασία με φωτογραφία και προβολή της από τον Διαχειριστή. Συλλέγει κάθε `securitypolicyviolation` και κάθε μήνυμα CSP της κονσόλας (σελίδα και service worker) και **αποτυγχάνει σε οποιαδήποτε**. Αποτέλεσμα: **μηδέν παραβιάσεις**.

- ✓ **Inter self-hosted** (`@fontsource-variable/inter`, μόνο subsets latin και greek, `@font-face` στο `src/index.css` με `font-family: "Inter"`)· αφαιρέθηκαν από το `index.html` τα `<link>` προς Google Fonts και τα preconnect. Τα δύο `.woff2` (19 + 48 kB) είναι στο precache του service worker (`globPatterns` με `woff2`), άρα δουλεύουν offline. CSP: καμία νέα πηγή, `font-src 'self' data:` όπως ήταν. Το `csp` δεν έχει πια εξαιρέσεις και ελέγχει ότι η greek όψη της Inter φορτώθηκε (`document.fonts`), με screenshots σε σύνδεση και Απόθεμα.
- Όρια της δοκιμής: οι emulators μιλούν σε `127.0.0.1:<θύρα>`, που προστίθεται **μόνο** στο `connect-src` του server της δοκιμής. Τα πραγματικά endpoints παραγωγής (`identitytoolkit`, `securetoken`, `firestore`, `*.cloudfunctions.net`, FCM/Installations, `firebasestorage`) καλύπτονται από τα wildcards αλλά δεν εκτελούνται· το ίδιο και η εγγραφή push μέχρι τέλους (το δίκτυο προς Google είναι αποκλεισμένο· το CSP κρίνεται πριν το δίκτυο). Γι' αυτό τα 1–2 μέρες Report-Only στην παραγωγή είναι υποχρεωτικά.
- Το hosting emulator του firebase-tools 15.36 **δεν εφαρμόζει headers στα Windows** (`glob-slasher` γυρίζει τα `/` σε `\`, κανένα source δεν ταιριάζει, ούτε τα Cache-Control)· το σενάριο χρησιμοποιεί δικό του server (`helpers/hosting.mjs`) με το `path.posix.matchesGlob` του Node πάνω στο πραγματικό `firebase.json`. Το build της δοκιμής είναι `NODE_ENV=development` (το production build αγνοεί τους emulators σκόπιμα, `lib/firebase.ts`).
- PWA: manifest (`application/manifest+json`, `no-cache`) και `sw.js` (`javascript`, `no-cache`) σερβίρονται με τα νέα headers· ο service worker εγκαθίσταται και ενεργοποιείται, χωρίς παραβίαση.

**Επόμενο βήμα:** `docs/DEPLOY_CHECKLIST.md` Η2 — 1–2 μέρες Report-Only στην παραγωγή και μετά μετονομασία σε `Content-Security-Policy`. Πρόταση για τις παραβιάσεις: χειροκίνητα στην κονσόλα, ή (αργότερα) `report-to` σε callable `cspReport` με rate limit.

---

## 7. sw/sw.ts — notificationclick / open-url

**ΚΛΕΙΣΤΟ:** `sw/sw.ts` δέχεται μόνο URL του ίδιου origin (αλλιώς `/`). Στο `MainContent.tsx` το `tabFromUrl` απορρίπτει URL άλλου origin και το μήνυμα `open-url` γίνεται δεκτό μόνο αν `event.source instanceof ServiceWorker` με `scriptURL` ίδιου origin (όχι `navigator.serviceWorker.controller`, που είναι null στην πρώτη φόρτωση και αλλάζει μετά από ενημέρωση). Δεν δοκίμασα χειροκίνητα πάτημα ειδοποίησης με ανοιχτή εφαρμογή σε πραγματικό browser· το e2e `notify-devices` πέρασε.

_Αρχικό εύρημα:_

- ✗ `sw/sw.ts:60`: `new URL(data.url || '/', self.location.origin).href` — αν το `data.url` είναι **απόλυτο URL άλλου origin**, το `new URL` το κρατά ως έχει και το `openWindow(url)` (`:70`) το ανοίγει· κανένας έλεγχος ότι `url.origin === self.location.origin`.
- ✓ Για το υπάρχον παράθυρο ελέγχεται το origin των clients (`:64`), αλλά αυτό δεν καλύπτει το `url`.
- Ελαφρυντικό: το `url` έρχεται από push που στέλνει μόνο ο server (`functions/src/notifications.ts:97-98`, σήμερα πάντα σχετικό `/?tab=…`/`/`).
- Δεύτερο άκρο: `MainContent.tsx:210-212` δέχεται `message` event και περνά το `url` στο `tabFromUrl` (μόνο επιλογή καρτέλας, όχι πλοήγηση) ✓ χαμηλός κίνδυνος· δεν ελέγχεται όμως `event.source`/origin του μηνύματος.

## 8. pdfjs

**ΚΛΕΙΣΤΟ:** `disableFontFace: true` στο `getDocument`· το `isEvalSupported` δεν υπάρχει στο pdfjs 6.4.299 (χωρίς eval). Όριο 10 MB σε PDF/Word/CSV/JSON (`ImportModal.tsx`) και όριο 20 MB αποσυμπιεσμένου `document.xml` στο `docx.ts` (zip bomb).

_Αρχικό εύρημα:_

- Έκδοση: ✓ `pdfjs-dist` **6.4.299** (`package.json`, εγκατεστημένη ίδια).
- ✗ `isEvalSupported: false` **δεν** ορίζεται: `src/lib/pdf.ts:86` → `pdfjs.getDocument({ data, useSystemFonts: true })`. (Στις νέες εκδόσεις το CVE-2024-4367 είναι διορθωμένο και η προεπιλογή `isEvalSupported` είναι true· η ρητή απενεργοποίηση είναι defense in depth.)

## 9. Production build χωρίς Firebase

**ΚΛΕΙΣΤΟ:** (α) `useEmulators = VITE_FIREBASE_EMULATORS === 'true' && !import.meta.env.PROD` (`src/lib/firebase.ts`)· τα e2e τρέχουν με `vite --mode emulator` (dev), άρα δεν χρειάστηκε `VITE_ALLOW_EMULATORS_IN_PROD`. (β) Το production build αποτυγχάνει αν λείπει κάποιο `VITE_FIREBASE_*` (`vite.config.ts`). (γ) `ErrorBoundary` γύρω από το `MainContent`. Το `VITE_RECAPTCHA_SITE_KEY` απαιτείται πλέον κι αυτό (§3).

_Αρχικό εύρημα:_

- ✓ Δεν υπάρχει local mode. Χωρίς ρυθμίσεις: `isFirebaseConfigured` (`src/lib/firebase.ts:29`) → `firebaseReady = false` → `App.tsx:25` δείχνει `FirebaseMissing` (μήνυμα, όχι εφαρμογή). Το ίδιο και στο `AuthActionScreen.tsx:91`.
- ⚠ Αποτυχία του `initializeApp` δεν είναι «σιωπηλή» αλλά **μόνο `console.warn`** (`firebase.ts:93-95`) και πάλι `firebaseReady = false` ⇒ ο χρήστης βλέπει το μήνυμα (όχι εφαρμογή). ✓ αποδεκτό.
- ⚠ `useEmulators = VITE_FIREBASE_EMULATORS === 'true'` (`:39`) δεν εξαρτάται από `import.meta.env.PROD`: ένα production build με αυτό το env θα έδειχνε στο localhost. Το `.env.emulator` είναι tracked αλλά φορτώνεται μόνο με `--mode emulator`. ✓ χαμηλός κίνδυνος.

## 10. .gitignore και ιστορικό git

`.gitignore` καλύπτει:
- ✓ `.env*` (με εξαιρέσεις `.env.example`, `.env.emulator`), `functions/.env*` (εξαίρεση `functions/.env.example`)
- ✓ `functions/.secret.local`, `*.local` (άρα και `functions/.env.local`)
- ✓ `*.log`, `firebase-debug.log`, `firestore-debug.log`, `ui-debug.log`, `debug.png`
- ✓ **ΚΛΕΙΣΤΟ (18/11/2026):** προστέθηκαν `service-account*.json`, `serviceAccount*.json`, `*-adminsdk-*.json`, `*.pem`, `*.p12`.

Tracked αρχεία με ευαίσθητο όνομα: μόνο `.env.emulator`, `.env.example`, `functions/.env.example` (πρότυπα/ψεύτικες τιμές emulator· δεν διάβασα το περιεχόμενό τους εδώ).
- ✓ Δεν υπάρχει `debug.png`, `firestore-debug.log` ή άλλο `*.log` στο git (ούτε στο ιστορικό: `git log --all --name-only` δεν δείχνει τέτοια).
- ✓ `git log --all -S "private_key"` → κανένα commit.
- ✓ `git log --all -S "re_"` (εκτός lockfiles) → κανένα commit με κλειδί Resend.
- ✓ **ΚΛΕΙΣΤΟ:** το `functions/functions/.env` είχε μόνο `OWNER_NOTIFY_EMAIL`, `EMAIL_FROM`, `APP_URL`· και οι τρεις υπάρχουν στο `functions/.env` και στο `functions/.env.example` (κενές τιμές). Διαβάζονται στα `params.ts`/`signup-notify.ts`, `password-reset.ts` και `email.ts`· αν λείπουν: καμία ειδοποίηση νέας αίτησης (warn), κανένα email επαναφοράς με δικό μας link (warn), και αποστολέας `onboarding@resend.dev`. Το αρχείο σβήστηκε.

## 11. npm audit

**Ενημέρωση 18/11/2026** (χωρίς `--force`): `firebase` 13.4.0, `vite` 8.3.8, `@vitejs/plugin-react` 6.3.0, functions `npm update` + `audit fix`, και στο root `"overrides": { "@grpc/grpc-js": "^1.14.7" }` (`npm ls`: μόνο 1.14.7, κάτω από `@firebase/firestore`).

| | high | moderate | low | σύνολο |
|---|---|---|---|---|
| root (όλα) — αρχικά | 15 | 2 | 0 | 17 |
| root (όλα) — **μετά** | 11 | 2 | 0 | 13 |
| root `--omit=dev` — αρχικά | 4 | 0 | 0 | 4 |
| root `--omit=dev` — **μετά** | 0 | 0 | 0 | **0** |
| functions — αρχικά | 0 | 8 | 1 | 9 |
| functions — μετά | 0 | 8 | 0 | 8 |

**Αποδεκτό:** τα υπόλοιπα 13 του root είναι μόνο build-time/dev (`picomatch` — advisory ReDoS σε όλες τις εκδόσεις, χωρίς διόρθωση — και ό,τι εξαρτάται: `fdir`, `tinyglobby`, `vite`, `@vitejs/plugin-react`, `@rollup/*`, `workbox-build`, `vite-plugin-pwa`, `glob`, `minimatch`). Δεν μπαίνουν στο bundle· το `--omit=dev` είναι 0. Το `audit fix --force` προτείνει υποβαθμίσεις, δεν εφαρμόζεται.

**Αργότερα, ξεχωριστό βήμα:** functions — 8 moderate που θέλουν major `firebase-admin` 14 / `firebase-functions` 7 (πιθανά σπασίματα σε API/engines, δοκιμή όλων των callables/triggers).

**Dependabot:** `.github/dependabot.yml` (root + `functions/`, εβδομαδιαία, ομάδα `firebase*`).

**Έλεγχοι:** lint, build app και functions, `npm test` 252/252, e2e: βλ. τελική αναφορά.

---

## 12. Callables — validation εισόδου

**ΚΛΕΙΣΤΟ (κωδικοί):** μέγιστο 128 χαρακτήρες μέσω `passwordLengthProblem` (`functions/src/org-logic.ts`) σε `createAccessCode`, `resetAccessCode`, `requestSignup` και στο script `create-org`· `maxLength` και έλεγχος και στον client (`AccessCodesView`, `SignupScreen`, `AuthActionScreen`, `AuthContext`). Η επαναφορά κωδικού μέσω email γίνεται στο Firebase Auth (`AuthActionScreen`: `maxLength` 128 στα πεδία). Unit tests: `tests/org.test.ts`, `tests/signup.test.ts`. Οι ✗ στη στήλη «Σχόλιο» για τον κωδικό παραπάνω δεν ισχύουν πια.

_Αρχικός πίνακας:_

| Callable | Τύποι | Μήκη | Σχόλιο |
|---|---|---|---|
| `createAccessCode` (`index.ts:60`) | ✓ `label` string, `role` ∈ {admin, worker} | ✓ label ≤40 (`cleanLabel`), email ≤254 + regex | ✗ `password` έχει **μόνο ελάχιστο** (8), όχι μέγιστο (`index.ts:45-50`) |
| `resetAccessCode` (`:103`) | ✓ `uid` string | ✓ ≤128, χωρίς `/` | ✗ ίδιο, κωδικός χωρίς μέγιστο |
| `setAccessCodeRole` (`:129`) | ✓ | ✓ id ≤128 | ✓ |
| `setAccessCodeEmail` (`:155`) | ✓ | ✓ email ≤254 + regex | ✓ |
| `deleteAccessCode` (`:184`) | ✓ | ✓ id ≤128 | ✓ |
| `requestSignup` (`signup.ts:19`) | ✓ `processSignup` ελέγχει τύπους | ✓ εταιρεία 2–80, όνομα ≤60, email normalized | ✗ κωδικός: μόνο ελάχιστο (`signup-logic.ts:50`)· χωρίς σύνδεση· App Check χωρίς enforce ακόμη (§3) |
| `requestPasswordReset` (`password-reset.ts:39`) | ✓ `processPasswordReset` | ✓ (μέσω `normalizeEmail`) | ✓ rate limit ανά IP και email |
| `sendSummaryNow` (`notifications.ts:262`) | — δεν δέχεται input | — | ✓ μόνο Διαχειριστής |
| `sendTestNotification` (`:269`) | — δεν δέχεται input | — | ✓ μόνο Διαχειριστής |
| `e2eRunJobSubmitted`, `e2eRunDailySummaries` | ✓ βασικός έλεγχος | — | ✓ εξάγονται μόνο στους emulators (`IN_EMULATOR`) |

Όλες οι callables με δεδομένα οργανισμού περνούν από `requireAdmin`/`requireMember` και ο οργανισμός έρχεται μόνο από το token ✓.
Δεν ελέγχθηκε εμπειρικά (κανένα deploy/τρέξιμο)· όλα τα παραπάνω είναι από ανάγνωση κώδικα.
