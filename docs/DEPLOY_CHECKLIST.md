# Checklist: deploy στο `monteil-depot`

Η σύνδεση γίνεται με **email + κωδικό** (Firebase Auth). Για μια βάση που έχει ακόμη τα παλιά δεδομένα της σύνδεσης με
κωδικό οργανισμού + 4ψήφιο, δες την ενότητα **Ι** στο τέλος (μετάβαση και καθαρισμός).

Ένα βήμα ανά γραμμή, με τη σειρά που γίνονται. **Console** = κάνεις κλικ στον browser. **Εντολή** = τρέχεις στο
PowerShell, στον φάκελο του έργου, εκτός αν λέει αλλιώς. Μην προχωράς στο επόμενο βήμα αν ο έλεγχος δεν βγαίνει.

Λεπτομέρειες που υπάρχουν ήδη στο README δεν επαναλαμβάνονται εδώ: παραπομπές σε [README → Firebase](../README.md#firebase)
και [README → Deploy](../README.md#deploy).

Firebase Console: <https://console.firebase.google.com/project/monteil-depot>.
Google Cloud Console: <https://console.cloud.google.com/?project=monteil-depot>.

## Α. Πριν από οτιδήποτε

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 1 | Εντολή | Merge του branch στο `main` (μόνο με την έγκρισή σου), `git checkout main`, `git pull` | `git status`: «On branch main», «nothing to commit, working tree clean» |
| 2 | Εντολή | `npm install` και `npm install --prefix functions` | Τελειώνουν χωρίς `ERR!` |
| 3 | Εντολή | `npm run build`, `npm run lint`, `npm test`, `npm run build --prefix functions` | Όλα χωρίς σφάλμα· το `npm test` γράφει `fail 0` |
| 4 | Εντολή | `npm run test:e2e` στο δοκιμαστικό σετ ([README → Δοκιμές στον browser](../README.md#δοκιμές-στον-browser)) | «Όλα εντάξει (26 σενάρια).» Γνωστό: το `pdf-preview` αποτυγχάνει από πριν το redesign (βλ. baseline 23/11), υπό διερεύνηση. |
| 5 | Εντολή | `firebase login` (με τον λογαριασμό Google που έχει το project) | `firebase projects:list` δείχνει το `monteil-depot` |
| 6 | Εντολή | `firebase use monteil-depot` | `firebase use` τυπώνει `monteil-depot` |

## Β. Firebase / Google Cloud Console (μία φορά)

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 7 | Console | ⚙ → **Usage and billing** → Details & settings → **Modify plan** → **Blaze**, με λογαριασμό χρέωσης | Η ίδια σελίδα γράφει «Blaze» |
| 8 | Console | Google Cloud → **Billing** → **Budgets & alerts** → Create budget: project `monteil-depot`, ποσό π.χ. 5 €, ειδοποιήσεις 50/90/100%, email στον εαυτό σου | Το budget φαίνεται στη λίστα. Είναι **μόνο ειδοποίηση**, δεν σταματά τη χρέωση |
| 9 | Console | **Firestore Database** → Create database → Standard edition → **Location: `europe-west1` (Belgium)** → **production mode** | Η καρτέλα Data ανοίγει άδεια. Η περιοχή **δεν αλλάζει ποτέ**: διάλεξε `europe-west1`, ίδια με τις functions, όχι `eur3` (για τα triggers σε `eur3` τα έγγραφα της Google δεν συμφωνούν μεταξύ `europe-west1` και `europe-west4`) |
| 10 | Console | **Authentication** → Get started → **Sign-in method** → **Email/Password** ON (το «Email link» OFF). **Settings** → User actions → **Email enumeration protection** ON· **Password policy**: ελάχιστο 8, Require· **Authorized domains**: `monteil-depot.web.app`, `monteil-depot.firebaseapp.com` και το domain της εφαρμογής αν υπάρχει. **Templates** → Password reset → γλώσσα Ελληνικά, Sender name `Monteil Depot`, και στο Project settings → Public-facing name `Monteil Depot`. **Upgrade to Identity Platform** (Settings → «Upgrade»): απαιτείται από τη blocking function `beforeUserCreated`. Στο Sign-in method **μόνο** Email/Password ενεργό | Η καρτέλα Users ανοίγει· στο Sign-in method φαίνεται το Email/Password «Enabled» |
| 11 | Console | **Storage** → Get started → production mode → ίδια περιοχή (`europe-west1`) | Η καρτέλα Files δείχνει τον κάδο. **Γράψε το όνομά του** (`gs://monteil-depot.firebasestorage.app` ή `…appspot.com`): χρειάζεται στα βήματα 14 και 30 |
| 12 | Console | **Hosting** → Get started (απλώς Next μέχρι το τέλος· το deploy γίνεται με εντολή) | Η σελίδα Hosting δείχνει το site `monteil-depot` |
| 13 | Console | ⚙ → Project settings → **Your apps** → Web app (`</>`), όνομα π.χ. «Monteil Depot», χωρίς Hosting | Φαίνεται το `firebaseConfig` με `apiKey`, `projectId: "monteil-depot"` κ.λπ. |
| 14 | Console | Project settings → **Cloud Messaging** → Web Push certificates → **Generate key pair** | Φαίνεται ένα «Key pair» (το VAPID key) |
| 15 | Console | Google Cloud → **IAM** → στη γραμμή `<αριθμός>-compute@developer.gserviceaccount.com` → ✏ → Add role → **Service Account Token Creator** → Save ([README → Πρώτη εγκατάσταση, βήμα 7](../README.md#πρώτη-εγκατάσταση-μία-φορά)) | Η γραμμή δείχνει και τον ρόλο «Service Account Token Creator». Αν δεν υπάρχει ακόμη ο λογαριασμός `-compute@`, κάν' το μετά το βήμα 25 και πριν το 34 |
| 16 | Console | Project settings → **Service accounts** → Generate new private key | Κατεβαίνει ένα `.json`. Μετακίνησέ το **εκτός** του έργου και **εκτός OneDrive** (π.χ. `C:\keys\monteil-depot.json`). Ποτέ σε commit, email ή chat |

## Γ. Τοπικές ρυθμίσεις και μυστικά

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 17 | Εντολή | `Copy-Item .env.example .env`, και στο `.env` οι 6 τιμές `VITE_FIREBASE_*` από το βήμα 13 και το `VITE_FIREBASE_VAPID_KEY` από το βήμα 14, και το `VITE_RECAPTCHA_SITE_KEY` (βήμα α της ενότητας Η3· το build και το preflight το απαιτούν, άρα κάνε τα α–β πριν από το πρώτο deploy). Καμία γραμμή `VITE_FIREBASE_EMULATORS` | `git status` **δεν** δείχνει το `.env` (gitignored). Το ελέγχει και το preflight (βήμα 23) |
| 18 | Εντολή | Σε **νέο** τερματικό (χωρίς μεταβλητές των emulators): `firebase functions:secrets:set RESEND_API_KEY`. Αν ρωτήσει να ενεργοποιήσει το Secret Manager: ναι. Τιμή: το κλειδί του Resend· αν δεν θέλεις ακόμη email, οποιαδήποτε τιμή (π.χ. `none`) — χωρίς το secret το deploy των functions αποτυγχάνει | `firebase functions:secrets:get RESEND_API_KEY` δείχνει μία έκδοση `ENABLED` (όχι την τιμή) |
| 19 | Εντολή | **Μόνο** αν έχεις επιβεβαιωμένο domain στο Resend: `functions/.env` με μία γραμμή `EMAIL_FROM=Monteil Depot <noreply@το-domain-σου>`. Αλλιώς παράλειψέ το (προεπιλογή `onboarding@resend.dev`, μόνο για δοκιμή) | `git status` δεν δείχνει το `functions/.env` |
| 20 | Εντολή | Έλεγχος ότι δεν έχει μείνει τίποτα από τους emulators στο τερματικό: `Get-ChildItem Env: \| Where-Object Name -Match 'EMULATOR'` | Δεν τυπώνει τίποτα. Αλλιώς κλείσε το τερματικό και άνοιξε νέο |

## Δ. Preflight

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 21 | Εντολή | `npm run build` (με το `.env` του βήματος 17) | `✓ built` |
| 22 | Εντολή | `npm run build --prefix functions` | Χωρίς σφάλμα |
| 23 | Εντολή | `npm run preflight` (μόνο ανάγνωση: δεν γράφει πουθενά) | Όλες οι γραμμές `✓` και στο τέλος «Όλα εντάξει: έτοιμο για deploy». Αν κάτι είναι `✗`, διόρθωσε ό,τι λέει δίπλα και ξανά από το 21 |

## Ε. Deploy (με αυτή τη σειρά)

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 24 | Εντολή | `firebase deploy --only firestore:rules,storage`. Στο πρώτο deploy των `storage.rules` ζητά δικαίωμα για cross-service rules (τα Storage rules διαβάζουν τον ρόλο από τη Firestore): **ναι** | «Deploy complete!». Console → Firestore → Rules και Storage → Rules: ημερομηνία σήμερα |
| 25 | Εντολή | `firebase deploy --only functions`. Την πρώτη φορά ενεργοποιεί APIs (Cloud Functions, Cloud Build, Artifact Registry, Eventarc, Run, Scheduler) και κρατά λίγα λεπτά. Αν ρωτήσει για cleanup policy εικόνων: ναι, 1 ημέρα. Αν τα triggers αποτύχουν με μήνυμα για δικαιώματα/«first time using 2nd gen»: περίμενε 5 λεπτά και ξανά την ίδια εντολή | «Deploy complete!». `firebase functions:list`: 10 functions (`createAccessCode`, `dailySummary`, `deleteAccessCode`, `notifyOnOutReport`, `onJobSubmitted`, `resetAccessCode`, `sendSummaryNow`, `sendTestNotification`, `setAccessCodeEmail`, `setAccessCodeRole`), όλες `europe-west1`, **καμία** `e2e…` και **καμία** `loginWithCode`. Αν το Firebase ρωτήσει «delete the following functions?» για functions που δεν υπάρχουν πια στον κώδικα (π.χ. `loginWithCode` από παλιό deploy): ναι |
| 26 | Εντολή | `firebase deploy --only hosting` | «Hosting URL: https://monteil-depot.web.app». Η σελίδα ανοίγει στην οθόνη σύνδεσης (όχι «Λείπουν ρυθμίσεις», όχι 404). Cache (τοπικά δεν ελέγχεται: ο emulator στα Windows αγνοεί τα headers): `curl.exe -sI https://monteil-depot.web.app/sw.js` → `cache-control: no-cache`· το ίδιο για `/` και `/manifest.webmanifest`· ένα αρχείο του `assets/` (όνομα από το `dist/assets`) → `cache-control: public, max-age=31536000, immutable` |

## ΣΤ. CORS του κάδου (για τις φωτογραφίες)

Το `gcloud` δεν είναι εγκατεστημένο σε αυτόν τον υπολογιστή: το πιο απλό είναι το **Cloud Shell** (στον browser, έχει
ήδη `gcloud`). Εναλλακτικά, εγκατάσταση του Google Cloud CLI και `gcloud auth login`. Γιατί χρειάζεται: [README → Deploy, βήμα 3](../README.md#deploy).

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 27 | Console | Google Cloud Console → εικονίδιο **Activate Cloud Shell** (`>_`) πάνω δεξιά → ⋮ → **Upload** → το [`cors.json`](../cors.json) του έργου | `cat cors.json` στο Cloud Shell δείχνει τα δύο origins και μόνο `GET` |
| 28 | Εντολή (Cloud Shell) | `gcloud config set project monteil-depot` | Τυπώνει «Updated property [core/project]» |
| 29 | Εντολή (Cloud Shell) | `gcloud storage buckets update gs://<κάδος του βήματος 11> --cors-file=cors.json` | Χωρίς σφάλμα |
| 30 | Εντολή (Cloud Shell) | `gcloud storage buckets describe gs://<κάδος> --format="default(cors_config)"` | Δείχνει `origin` τα `https://monteil-depot.web.app` και `https://monteil-depot.firebaseapp.com`, `method: GET`, `maxAgeSeconds: 3600` |

## Ζ. Δοκιμαστικός οργανισμός

Σε **νέο** τερματικό, χωρίς μεταβλητές των emulators (βήμα 20). Λεπτομέρειες: [README → Deploy, βήμα 4](../README.md#deploy).

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 31 | Εντολή | `$env:GOOGLE_APPLICATION_CREDENTIALS='C:\keys\monteil-depot.json'` και `$env:GCLOUD_PROJECT='monteil-depot'` | `echo $env:GCLOUD_PROJECT` → `monteil-depot` |
| 32 | Εντολή | `npm run create-organization --prefix functions -- --org "ΔΟΚΙΜΗ – να σβηστεί" --name "Δοκιμή Διαχειριστής" --email <το email σου> --dry-run` (το `--org` εδώ είναι το **όνομα** του οργανισμού) | Πρώτη γραμμή «Προορισμός: ΠΑΡΑΓΩΓΗ, project monteil-depot», και «--dry-run: δεν γράφεται τίποτα». Δεν τυπώνει κωδικό |
| 33 | Εντολή | Η ίδια εντολή **χωρίς** `--dry-run`. Ζητά τον κωδικό του Διαχειριστή από το πληκτρολόγιο, χωρίς echo, δύο φορές (≥ 8 χαρακτήρες)· **μην** χρησιμοποιήσεις `--password` (μένει στο ιστορικό του shell) | Τυπώνει «Δημιουργήθηκε ο οργανισμός … (<id>)», το όνομα και το email του Διαχειριστή. **Σημείωσε το id** (χρειάζεται στα `--org` των άλλων scripts). Ο κωδικός δεν τυπώνεται ούτε αποθηκεύεται: βάλ' τον σε password manager. Console → Firestore: `organizations/{id}` και `organizations/{id}/accessCodes/{uid}`· Authentication: ένας χρήστης με το email |

## Η. Έλεγχοι μετά το deploy

Η πλήρης λίστα λειτουργιών: [README → Deploy, βήμα 5 «Τι ελέγχετε μετά»](../README.md#deploy). Επιπλέον, για το πρώτο deploy:

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 34 | Κινητό | Άνοιγμα `https://monteil-depot.web.app`, σύνδεση με το email και τον κωδικό του Διαχειριστή | Μπαίνει· το Απόθεμα είναι άδειο. Η οθόνη σύνδεσης δεν προσφέρει εγγραφή |
| 34α | Console | Authentication → Settings → **Blocking functions** | Η `beforeUserCreated` φαίνεται στο «Before account creation», και το Sign-in method έχει ενεργό **μόνο** το Email/Password |
| 35 | Κινητό | Αποσύνδεση και σύνδεση με λάθος κωδικό, και μετά με email που δεν υπάρχει | Και τα δύο: «Λάθος email ή κωδικός.». «Ξέχασα τον κωδικό μου» με το email του Διαχειριστή → έρχεται email επαναφοράς στα ελληνικά, από το «Monteil Depot» |
| 36 | Εντολή | `firebase functions:log --only createAccessCode` (μετά το βήμα 37) | Κανένα `PERMISSION_DENIED` ή σφάλμα Auth |
| 37 | Κινητό | Από το μενού → «Χρήστες»: ένας Εργάτης (όνομα, email, κωδικός ≥ 8). Σύνδεση ως Εργάτης σε δεύτερη συσκευή | Ο Εργάτης βλέπει μόνο Απόθεμα και Εργασίες, χωρίς τιμές ή κόστος |
| 38 | Κινητό | Ως Διαχειριστής: ένα είδος (ή εισαγωγή PDF)· ως Εργάτης: «Τελείωσε» | Η Παραγγελία του Διαχειριστή δείχνει το είδος. `firebase functions:log --only notifyOnOutReport` χωρίς σφάλμα |
| 39 | Κινητό | Ως Εργάτης: εργασία με ένα υγρό, check-out **με φωτογραφία**, υποβολή | `firebase functions:log --only onJobSubmitted` χωρίς σφάλμα. Ως Διαχειριστής: Λεπτομέρειες εργασίας → η φωτογραφία **φορτώνει** (αλλιώς: βήματα 27–30) και φαίνεται κόστος |
| 40 | Κινητό | Εγκατάσταση στην αρχική οθόνη (PWA), κλείσιμο, άνοιγμα χωρίς δίκτυο | Ανοίγει, μένει συνδεδεμένος |
| 41 | Κινητό | Ως Διαχειριστής: Ειδοποιήσεις → ενεργοποίηση push → «Δοκιμαστική ειδοποίηση» | Έρχεται ειδοποίηση στη συσκευή |

## Η2. Security headers: CSP σε Report-Only → enforcing

Το `firebase.json` στέλνει `Content-Security-Policy-Report-Only` (και HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP). Report-Only **δεν μπλοκάρει τίποτα**· μόνο γράφει στην κονσόλα του browser.

1. Μετά το deploy: `curl -sI https://monteil-depot.web.app/` → όλα τα headers, και **όχι** `Content-Security-Policy` (μόνο `-Report-Only`).
2. **1–2 μέρες κανονικής χρήσης** (σύνδεση, αναφορά, εργασία με φωτογραφία, εισαγωγή PDF/Word, ειδοποιήσεις, εγκατάσταση PWA). Άνοιγμα της εφαρμογής σε desktop Chrome με DevTools → Console, φίλτρο `Report Only`· σε κινητό: remote debugging μέσω USB.
3. Αν δεν υπάρχει **καμία** παραβίαση: στο `firebase.json` αλλαγή του ονόματος `Content-Security-Policy-Report-Only` → `Content-Security-Policy` (η ίδια τιμή), `firebase deploy --only hosting`, και επανάληψη των ελέγχων 34–41. Αν σπάσει κάτι: επαναφορά στο Report-Only και διόρθωση της πηγής.
4. Αλλιώς: κάθε παραβίαση λέει `blockedURI` και `effectiveDirective`· προστίθεται η στενότερη δυνατή πηγή (και στο `tests/e2e/csp.mjs`), και ξαναρχίζει η αναμονή.

**Πώς να βλέπεις τις παραβιάσεις (πρόταση, δεν υλοποιείται):** (α) χειροκίνητα στην κονσόλα, όπως παραπάνω· (β) `report-uri`/`report-to` στο CSP προς μια δική μας callable (`cspReport`, χωρίς σύνδεση, μόνο logging με `logger.warn`, όριο μεγέθους) και έλεγχος με `firebase functions:log --only cspReport`. Το (β) είναι νέα δημόσια επιφάνεια: θέλει rate limit όπως η `requestSignup`.

## Η3. App Check (reCAPTCHA Enterprise): ενεργοποίηση σε φάσεις

Ο κώδικας ανεβαίνει με `APP_CHECK_ENFORCE=false`: δεν απορρίπτεται τίποτα, μόνο μετριέται. Το enforcement ανοίγει αφού φανεί ότι
η εφαρμογή στέλνει έγκυρο token. Αλλιώς κλειδώνεις έξω τους πραγματικούς χρήστες.

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| α | Console | Google Cloud → **Security → reCAPTCHA Enterprise** (ενεργοποίησε το API αν ζητηθεί) → **Create key**: τύπος **Website**, domains: `monteil-depot.web.app`, `monteil-depot.firebaseapp.com` και το δικό σου, χωρίς checkbox challenge. Αντίγραψε το **key id** | Το key φαίνεται στη λίστα. Βάλ' το στο `.env` ως `VITE_RECAPTCHA_SITE_KEY=…` (το `npm run preflight` το απαιτεί) |
| β | Console | **Firebase → App Check → Apps** → η web app → **reCAPTCHA Enterprise** → το ίδιο key → Save. **Μην πατήσεις Enforce** | Η web app φαίνεται registered |
| γ | Εντολή | Στο `functions/.env`: `APP_CHECK_ENFORCE=false` (ή καμία γραμμή). `npm run preflight`, μετά `firebase deploy --only functions` και `firebase deploy --only hosting` | «Deploy complete!». Στο `curl -sI https://monteil-depot.web.app/` το CSP έχει `https://www.google.com/recaptcha/` |
| γ2 | Κινητό/PC | Άνοιξε την εφαρμογή (παλιά PWA: κλείσ' την και άνοιξέ την ξανά για να πάρει τον νέο client), σύνδεση, μία αναφορά | Στην κονσόλα (DevTools) **καμία** παραβίαση CSP για reCAPTCHA και κανένα «App Check: δεν δόθηκε token». Στο Logs Explorer: `jsonPayload.message="appcheck"` → `valid:true` |
| γ3 | Console | **2–3 μέρες κανονικής χρήσης**, μετά App Check → **APIs** → Cloud Firestore και Cloud Storage (αιτήματα με/χωρίς έγκυρο token), και στα logs των functions: `jsonPayload.message="appcheck" AND jsonPayload.valid=false` | Τα αιτήματα χωρίς token είναι ≈ 0 (μόνο παλιές PWA που δεν ανανεώθηκαν ή scripts). Αν είναι πολλά: μην προχωρήσεις· βρες την αιτία (adblocker, domain του key) |
| δ1 | Εντολή | **Πρώτα Functions:** `APP_CHECK_ENFORCE=true` στο `functions/.env`, `firebase deploy --only functions` | Σύνδεση, «Χρήστες» → προσθήκη χρήστη και «Ξέχασα τον κωδικό μου» δουλεύουν. Κλήση callable χωρίς token → `UNAUTHENTICATED` |
| δ2 | Console | **Μετά Firestore και Storage:** App Check → APIs → Cloud Firestore → **Enforce**, και Cloud Storage → **Enforce** (ισχύει σε ~15 λεπτά) | Η εφαρμογή δουλεύει (αναφορά, εργασία με φωτογραφία). Αν σπάσει: **Unenforce** στο Console |
| ε | Εντολή | **Debug token για τοπική ανάπτυξη απέναντι στο πραγματικό project** (όχι emulators): στο `.env.local` `VITE_APPCHECK_DEBUG_TOKEN=true`, `npm run dev`, άνοιξε την κονσόλα του browser → «App Check debug token: <UUID>». Console → App Check → Apps → η web app → ⋮ → **Manage debug tokens** → Add (όνομα π.χ. «dev») → Save | Μετά την καταχώρηση το `npm run dev` δουλεύει και με enforce. Σβήσε το token από το Console όταν δεν χρειάζεται. **Ποτέ commit** του UUID |

**Επαναφορά:** `APP_CHECK_ENFORCE=false` + `firebase deploy --only functions`, και «Unenforce» στο Console για Firestore/Storage.

## Θ. Διαγραφή του δοκιμαστικού οργανισμού (πριν δοθεί σε πραγματική εταιρεία)

Σβήνει **όλα** τα δεδομένα του οργανισμού, τους χρήστες Auth του και τις φωτογραφίες του. **Δεν
αναιρείται.** Τρέχει στο ίδιο τερματικό με το βήμα 31 (ίδιες μεταβλητές, χωρίς emulators). Αν ο κάδος δεν είναι
`monteil-depot.firebasestorage.app` (βήμα 11), πρόσθεσε `$env:FIREBASE_STORAGE_BUCKET='<κάδος>'`.

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 42 | Εντολή | `npm run delete-organization --prefix functions -- --org "<id οργανισμού>" --dry-run` | «Προορισμός: ΠΑΡΑΓΩΓΗ, project monteil-depot, κάδος …», το όνομα «ΔΟΚΙΜΗ – να σβηστεί», πλήθη εγγράφων/χρηστών/αρχείων, και «--dry-run: δεν σβήστηκε τίποτα». Αν βγει σφάλμα 403 στο Storage: στο IAM, ρόλος **Storage Object Admin** στον λογαριασμό του κλειδιού (βήμα 16) |
| 43 | Εντολή | Η ίδια εντολή **χωρίς** `--dry-run`· όταν ρωτήσει, πληκτρολόγησε ακριβώς `ΔΟΚΙΜΗ – να σβηστεί` | «Σβήστηκε ο οργανισμός …» με τα ίδια πλήθη. Αν κοπεί στη μέση: ξανά η ίδια εντολή, συνεχίζει |
| 44 | Κινητό | Σύνδεση με τα παλιά στοιχεία (email και κωδικός) | «Λάθος email ή κωδικός.» (ο λογαριασμός Auth σβήστηκε). Μια συσκευή που ήταν ανοιχτή αποσυνδέεται μόνη της |
| 45 | Console | Firestore → Data, Authentication → Users, Storage → Files | Κανένα `organizations/{id}` του, κανένας χρήστης του, κανένας φάκελος `organizations/{id}/` |
| 46 | Console | Project settings → Service accounts → Manage service account permissions → το κλειδί του βήματος 16 → **Delete**, και σβήσιμο του `.json` | Το κλειδί δεν φαίνεται πια. Για τον πρώτο οργανισμό της εταιρείας, νέο κλειδί και ξανά από το βήμα 31 |

## Ι. Μετάβαση από την παλιά σύνδεση (κωδικός οργανισμού + 4ψήφιο) σε email/κωδικό

Για μια βάση που σηκώθηκε πριν την αλλαγή. Η εφαρμογή (client και functions) ανεβαίνει **μία φορά, τελική**: η `loginWithCode`
δεν υπάρχει πια στον κώδικα, και ο καθαρισμός των παλιών δεδομένων γίνεται **μετά** το deploy, με το `cleanup-legacy`.
Αν η βάση έχει **πραγματικούς** χρήστες χωρίς email, πρώτα το `migrate-emails` (βλ. [USER_REGISTRATION → Μετάβαση](USER_REGISTRATION.md)):
διατηρεί το ίδιο uid, άρα όλα τα δεδομένα τους. Αν δεν έχει, το βήμα 52 αρκεί.

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 47 | Εντολή | Σημείο επαναφοράς: `git log --oneline` → το commit **πριν** από τη σύνδεση με email (στο `monteil-depot`: `ce0beab`). Γράψ' το κάπου | Το βλέπεις στη λίστα |
| 48 | Εντολή | Backup Auth, **εκτός** repo και OneDrive: `firebase auth:export C:\backups\<φάκελος>\auth.json --format=json --project monteil-depot` (έχει hashes κωδικών: μην το στείλεις πουθενά) | «Exported N account(s) successfully» |
| 49 | Cloud Shell | Backup Firestore, σε ξεχωριστό κάδο στην ίδια περιοχή: `gcloud storage buckets create gs://<όνομα> --location=europe-west1` και `gcloud firestore export gs://<όνομα>/pre-email` | `gcloud storage ls gs://<όνομα>/pre-email/` δείχνει `…overall_export_metadata` |
| 50 | Console | Βήμα 10 (Email/Password, enumeration protection, password policy, authorized domains, πρότυπο στα ελληνικά) | Όπως στο βήμα 10 |
| 51 | Εντολή | `npm run build`, `npm run lint`, `npm test`, `npm run build --prefix functions`, `npm run test:e2e` (δοκιμαστικό σετ), και `npm run preflight` (απορρίπτει export `loginWithCode`) | Όλα εντάξει· το preflight λέει «Καμία function e2e*, legacy*, registerCode ή loginWithCode» |
| 52 | Εντολή | **Μόνο αν υπάρχουν χρήστες χωρίς email που θα κρατηθούν:** `migrate-emails --export`, συμπλήρωση των email, `--dry-run --no-links`, και μετά η πραγματική εκτέλεση **αμέσως μετά το βήμα 54** (οι χρήστες δεν μπορούν να συνδεθούν με email πριν το deploy). Αλλιώς παράλειψέ το | Το `--dry-run` τελειώνει χωρίς σφάλμα |
| 53 | Εντολή | `firebase deploy --only functions` (απαντάς ναι στη διαγραφή της `loginWithCode`) | «Deploy complete!»· `firebase functions:list`: οι 10 του βήματος 25, χωρίς `loginWithCode` |
| 54 | Εντολή | `npm run build` και `firebase deploy --only hosting` | «Hosting URL: https://monteil-depot.web.app», οθόνη σύνδεσης με Email/Κωδικό |
| 55 | Εντολή | Δοκιμαστικός οργανισμός της παλιάς σύνδεσης (αν υπάρχει): βήματα 42–43 με το **id** του (`organizations/{id}` στη Firestore) | «Σβήστηκε ο οργανισμός …» |
| 56 | Εντολή | `$env:GOOGLE_APPLICATION_CREDENTIALS='C:\keys\monteil-depot.json'; $env:GCLOUD_PROJECT='monteil-depot'` και `npm run cleanup-legacy --prefix functions -- --dry-run` | «Προορισμός: ΠΑΡΑΓΩΓΗ…», πλήθη για `orgCodes`/`loginAttempts`/`nameIndex`/`code`, «--dry-run: δεν σβήστηκε τίποτα». Αν γράφει «ΠΡΟΣΟΧΗ: … χρήστες δεν έχουν email»: αυτοί δεν μπορούν να συνδεθούν (βήμα 52) |
| 57 | Εντολή | Η ίδια εντολή **χωρίς** `--dry-run`· όταν ρωτήσει, πληκτρολόγησε `monteil-depot` | «Καθαρίστηκε: N έγγραφα και M πεδία code». Ξανά με `--dry-run`: «Δεν υπάρχει τίποτα για καθαρισμό». Console → Firestore: δεν υπάρχουν `orgCodes` και `loginAttempts` |
| 58 | Εντολή | Ο πραγματικός οργανισμός: βήματα 31–33 (`create-organization` με `--org`, `--name`, `--email`, κωδικός από το πληκτρολόγιο) | «Δημιουργήθηκε ο οργανισμός …». Σημείωσε το id |
| 59 | Κινητό | Έλεγχοι: βήματα 34–41 (σύνδεση, λάθος κωδικός, επαναφορά κωδικού, νέος Εργάτης, αναφορά, εργασία με φωτογραφία, PWA, ειδοποιήσεις) | Όπως στα βήματα |

**Σειρά:** 53 → 54 χωρίς παύση ανάμεσα (αν μείνει παλιός client ανοιχτός, δεν μπορεί να συνδεθεί: η `loginWithCode` λείπει).
Το 56–57 μπορεί να γίνει οποιαδήποτε στιγμή μετά το 54 (ο καινούργιος κώδικας δεν διαβάζει τα παλιά δεδομένα).

## Ιστορικό deploy

| Ημερομηνία | Commit | Τι ανέβηκε | Σημειώσεις |
|---|---|---|---|
| 2026-11-19 | `edeee35` (main) | functions (14, με νέα την `beforeUserCreated`), `firestore:rules`, `storage`, hosting `https://monteil-depot.web.app` | Περιλαμβάνει App Check (`APP_CHECK_ENFORCE=false`, χωρίς enforce) και πολιτική κωδικού (8–128, κεφαλαίο A–Z, σύμβολο). Το Console → Authentication → Settings → Blocking functions και η ενεργή μέθοδος μόνο Email/Password επιβεβαιώνονται από το Console. |
| 2026-11-19 | `b865d5c` (main) | **μόνο hosting** `https://monteil-depot.web.app` (νέο UI: μπορντό/χρυσό, serif, νέο logo· διόρθωση λευκής οθόνης) | Το bundle άλλαξε από `index-CtRKxcf-.js` σε `index-CtqZ9ebL.js`. Οι Functions μένουν από το `edeee35`: η αλλαγή logging του `password-reset-logic.ts` (PR #14) δεν έχει ανέβει ακόμη. Rollback: Console → Hosting → Release history → προηγούμενη release (`edeee35`) → Rollback. |
| 2026-11-19 | `1d1c964` (main) | **μόνο hosting** `https://monteil-depot.web.app` (άδεια αποθήκη χωρίς φίλτρα, μηδενικά σε dim, Noto Serif Display για τα ελληνικά αντί EB Garamond) | Bundle `index-D7d3wvu4.js` (πριν `index-CtqZ9ebL.js`). Οι Functions μένουν από το `edeee35`. Rollback: Console → Hosting → Release history → προηγούμενη release (`b865d5c`) → Rollback. |
| 2026-11-28 | merge `security/csp-enforce` (main) | **μόνο hosting** `monteil-depot` (CSP enforce: `Content-Security-Policy-Report-Only` → `Content-Security-Policy`, ίδια τιμή) | 28/11/2026: hosting, CSP enforce (merge security/csp-enforce), δοκιμασμένο με header override σε incognito. Επαληθεύτηκε με `curl -sI` σε monteildepot.com και monteil-depot.web.app. Rollback: Console → Hosting → Release history → προηγούμενη release → Rollback. |
| 2026-11-28 | merge `feature/report-toggle` (`2999410`, main) | `firestore:rules` + hosting `monteil-depot` (όχι functions ή storage) | 28/11/2026: firestore:rules + hosting, διακόπτης αναφοράς (isOwnCancel). Πρώτα τα rules, μετά το hosting. CSP μετά το deploy: ακόμα enforcing (`curl -sI`, monteildepot.com και monteil-depot.web.app). Rollback rules: `git checkout f4c12d2 -- firestore.rules && firebase deploy --only firestore:rules --project monteil-depot` (f4c12d2 = τελευταία αλλαγή των rules πριν το merge). Rollback hosting: Console → Hosting → Release history → προηγούμενη release → Rollback. |
| 2026-11-28 | `30450b1` (main) | **μόνο hosting** `monteil-depot` (κείμενο toast ακύρωσης αναφοράς: «<είδος>: αφαιρέθηκε από τις ελλείψεις») | 28/11/2026: hosting, ui: κείμενο toast ακύρωσης αναφοράς. Τα rules δεν άλλαξαν. Rollback: Console → Hosting → Release history → προηγούμενη release → Rollback. |
| 2026-11-30 | `3031692` (hosting) · `596cfac` (functions) | hosting `monteil-depot` (19:04, με το `3031692`: το «πίσω» από τη σύνδεση επιστρέφει στην αρχική) και functions: `deleteLocation` (callable, `europe-west1`, v2) | Hosting: 30/11/2026 19:04, δηλωμένο από τον χρήστη· το id της έκδοσης Hosting δεν καταγράφηκε. Functions: η `deleteLocation` επιβεβαιώθηκε στην παραγωγή με `firebase functions:list --project monteil-depot` (15 functions)· η ακριβής ώρα του deploy των functions δεν είχε καταγραφεί. Από το `596cfac` δεν άλλαξε κανένα αρχείο στο `functions/src` (`git log --oneline 596cfac..HEAD -- functions/src` κενό), άρα οι functions δεν θέλουν νέο deploy. Rollback hosting: Console → Hosting → Release history → προηγούμενη release → Rollback. Rollback functions: `git checkout 596cfac~1 -- functions/src && firebase deploy --only functions --project monteil-depot` (θα ζητήσει διαγραφή της `deleteLocation`)· τα rules πρώτα, γιατί το `596cfac` αφαίρεσε το client delete των έργων. |
| 2026-12-01 | `85e91e7` (main) | `firestore:rules` + hosting `monteil-depot` (όχι functions ή storage) | 1/12/2026: Red Noir redesign και landing με κρατήσεις (CTA «Κλείστε συνάντηση»), `authHistory` (πίσω από τη σύνδεση → αρχική, αποσύνδεση → σύνδεση), και rules: ο Εργάτης ακυρώνει μόνο τη δική του αναφορά (`isCancelByWorker`, `report.userId == request.auth.uid`)· έργα: χωρίς client delete. Πρώτα τα rules, μετά το hosting. Bundle `index-BlEZUpsS.js`. `curl -sI` σε monteildepot.com και monteil-depot.web.app: 200, CSP enforcing, `Cache-Control: no-cache`. Έλεγχος 1/12/2026 με `firebase deploy --only firestore:rules --project monteil-depot`: «latest version of firestore.rules already up to date, skipping upload» και «released rules», δηλαδή τα rules της παραγωγής ήταν ήδη τα τρέχοντα του repo (δεν ανέβηκε τίποτα νέο). Hosting: έκδοση **f19d9d** (Console → Hosting, 1/12/2026 13:18 ώρα Ελλάδας), που αντιστοιχεί στο `85e91e7` (commit 13:18:00)· από το `85e91e7` δεν άλλαξε τίποτα σε `src`, `index.html`, `public`, `vite.config.ts`, `package.json`, άρα το hosting είναι ενημερωμένο. Το f19d9d είναι id έκδοσης Hosting, όχι commit: rollback από το Console στην προηγούμενη release (αυτήν του 30/11 19:04, `3031692`). Rollback rules: `git checkout 30450b1 -- firestore.rules && firebase deploy --only firestore:rules --project monteil-depot`. Rollback hosting: Console → Hosting → Release history → προηγούμενη release → Rollback. |
| 2026-12-01 | `8b98ed5` (main) | **μόνο `firestore:rules`** `monteil-depot` (όχι functions, hosting ή storage) | 1/12/2026: αφαίρεση της αχρησιμοποίητης `isValidStatus`· καμία αλλαγή συμπεριφοράς. Το deploy ανέβασε τα rules («uploading rules… released rules»), χωρίς την προειδοποίηση «Unused function». Hosting (f19d9d, `85e91e7`) και functions δεν άλλαξαν: δεν άλλαξε κώδικας του client ή των functions. Rollback rules: `git checkout 85e91e7 -- firestore.rules && firebase deploy --only firestore:rules --project monteil-depot`. |
| 2026-12-01 | `5875230` (main) | **μόνο hosting** `monteil-depot` (όχι rules ή functions) | 1/12/2026 ~14:25: ανενεργό κουμπί ακύρωσης + εξήγηση για Εργάτη (αναφορά άλλου / χωρίς αναφορά). Τα rules και οι functions δεν άλλαξαν. Bundle `index-8efc2GBH.js`. `curl -sI` σε monteil-depot.web.app και monteildepot.com: 200, `Cache-Control: no-cache`. Το id της νέας έκδοσης Hosting δεν καταγράφηκε (το CLI δεν το τυπώνει): Console → Hosting → Release history. Rollback hosting: Console → Hosting → Release history → rollback στην έκδοση f19d9d (`85e91e7`). |
| 2026-12-01 | `e4b442f` (main) | **μόνο hosting** `monteil-depot` (όχι rules ή functions) | 1/12/2026: ένδειξη νέου έργου για Εργάτη (banner + badge): badge στην καρτέλα Εργασίες, banner στο Απόθεμα, «Νέο · Ανατέθηκε» στην κάρτα έργου, «είδα» τοπικά στη συσκευή (`stocktracer_job_seen_v1_<uid>`). Τα rules και οι functions δεν άλλαξαν. Bundle `index-BVtP4dUC.js` (το ίδιο με το τοπικό `dist/` και με αυτό που σερβίρει το monteil-depot.web.app, με τον νέο κώδικα). Το id της νέας έκδοσης Hosting δεν καταγράφηκε (το CLI δεν το τυπώνει): Console → Hosting → Release history. Rollback hosting: Console → Hosting → Release history → rollback στην προηγούμενη έκδοση (`5875230`). |
| 2026-12-06 | `01a6b0b` (main) | `firestore:rules` + functions (17, νέα η `notifyOnJobAssigned`) + hosting `monteil-depot` (όχι storage) | 6/12/2026: εξαγωγή Excel στο check-out (exceljs), επιλογή Ανοιχτό/Σκούρο θέμα, προϊόντα στην ανάθεση εργασίας (`assignedProducts`, `assignedBy`) και push στον εργάτη για νέα ανάθεση (ρυθμίσεις `newJob`, μενού «Ειδοποιήσεις» και για Εργάτη). Πριν: `npm test` (334, 0 αποτυχίες), build/lint, preflight, και ολόκληρο το `test:e2e` στο δεύτερο σετ (31/31). Σειρά: rules → functions → hosting, χωρίς ερωτήσεις του CLI (καμία διαγραφή function). Bundle `index-DRFoKIe-.js` (το ίδιο με το τοπικό `dist/`). `curl -sI` σε monteil-depot.web.app και monteildepot.com: 200, CSP enforcing, `Cache-Control: no-cache`· το ίδιο για `/sw.js`. Οι functions τρέχουν με `APP_CHECK_ENFORCE=true` από το `functions/.env.monteil-depot` (αμετάβλητο από 28/11, δεν ενεργοποιήθηκε τώρα). Το id της νέας έκδοσης Hosting δεν καταγράφηκε: Console → Hosting → Release history. Rollback rules: `git checkout 8b98ed5 -- firestore.rules && firebase deploy --only firestore:rules --project monteil-depot`. Rollback hosting: Console → Hosting → Release history → προηγούμενη release (`e4b442f`) → Rollback. Rollback functions: `firebase functions:delete notifyOnJobAssigned --region europe-west1 --project monteil-depot`· ο υπόλοιπος κώδικας: `git checkout 9492461 -- functions/src` και deploy. |

## Αν κάτι πάει στραβά

Επαναφορά της προηγούμενης έκδοσης από Hosting και Firestore Rules στην Console: [README → Deploy](../README.md#deploy).
Τα logs των functions: `firebase functions:log`.

**Πλήρης επαναφορά στην παλιά σύνδεση** (μόνο πριν το βήμα 57: αργότερα έχουν σβηστεί τα `orgCodes`/`nameIndex`, εκτός αν
επαναφερθεί το Firestore export του βήματος 49): `git checkout <commit του βήματος 47>`, `npm run build`,
`firebase deploy --only functions,hosting`. Οι νέοι χρήστες με email έχουν `accessCodes/{uid}` χωρίς `nameIndex` και δεν θα
μπορούν να συνδεθούν με την παλιά οθόνη.
