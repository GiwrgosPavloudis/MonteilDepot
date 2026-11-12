# Checklist: πρώτο deploy στο `stocktracer-cleaning` (δοκιμαστικό)

Ένα βήμα ανά γραμμή, με τη σειρά που γίνονται. **Console** = κάνεις κλικ στον browser. **Εντολή** = τρέχεις στο
PowerShell, στον φάκελο του έργου, εκτός αν λέει αλλιώς. Μην προχωράς στο επόμενο βήμα αν ο έλεγχος δεν βγαίνει.

Λεπτομέρειες που υπάρχουν ήδη στο README δεν επαναλαμβάνονται εδώ: παραπομπές σε [README → Firebase](../README.md#firebase)
και [README → Deploy](../README.md#deploy).

Firebase Console: <https://console.firebase.google.com/project/stocktracer-cleaning>.
Google Cloud Console: <https://console.cloud.google.com/?project=stocktracer-cleaning>.

## Α. Πριν από οτιδήποτε

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 1 | Εντολή | Merge του branch στο `main` (μόνο με την έγκρισή σου), `git checkout main`, `git pull` | `git status`: «On branch main», «nothing to commit, working tree clean» |
| 2 | Εντολή | `npm install` και `npm install --prefix functions` | Τελειώνουν χωρίς `ERR!` |
| 3 | Εντολή | `npm run build`, `npm run lint`, `npm test`, `npm run build --prefix functions` | Όλα χωρίς σφάλμα· το `npm test` γράφει `fail 0` |
| 4 | Εντολή | `npm run test:e2e` στο δοκιμαστικό σετ ([README → Δοκιμές στον browser](../README.md#δοκιμές-στον-browser)) | «Όλα εντάξει (17 σενάρια).» |
| 5 | Εντολή | `firebase login` (με τον λογαριασμό Google που έχει το project) | `firebase projects:list` δείχνει το `stocktracer-cleaning` |
| 6 | Εντολή | `firebase use stocktracer-cleaning` | `firebase use` τυπώνει `stocktracer-cleaning` |

## Β. Firebase / Google Cloud Console (μία φορά)

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 7 | Console | ⚙ → **Usage and billing** → Details & settings → **Modify plan** → **Blaze**, με λογαριασμό χρέωσης | Η ίδια σελίδα γράφει «Blaze» |
| 8 | Console | Google Cloud → **Billing** → **Budgets & alerts** → Create budget: project `stocktracer-cleaning`, ποσό π.χ. 5 €, ειδοποιήσεις 50/90/100%, email στον εαυτό σου | Το budget φαίνεται στη λίστα. Είναι **μόνο ειδοποίηση**, δεν σταματά τη χρέωση |
| 9 | Console | **Firestore Database** → Create database → Standard edition → **Location: `europe-west1` (Belgium)** → **production mode** | Η καρτέλα Data ανοίγει άδεια. Η περιοχή **δεν αλλάζει ποτέ**: διάλεξε `europe-west1`, ίδια με τις functions, όχι `eur3` (για τα triggers σε `eur3` τα έγγραφα της Google δεν συμφωνούν μεταξύ `europe-west1` και `europe-west4`) |
| 10 | Console | **Authentication** → Get started. Κανένας provider (τα custom tokens δεν χρειάζονται) | Η καρτέλα Users ανοίγει άδεια |
| 11 | Console | **Storage** → Get started → production mode → ίδια περιοχή (`europe-west1`) | Η καρτέλα Files δείχνει τον κάδο. **Γράψε το όνομά του** (`gs://stocktracer-cleaning.firebasestorage.app` ή `…appspot.com`): χρειάζεται στα βήματα 14 και 30 |
| 12 | Console | **Hosting** → Get started (απλώς Next μέχρι το τέλος· το deploy γίνεται με εντολή) | Η σελίδα Hosting δείχνει το site `stocktracer-cleaning` |
| 13 | Console | ⚙ → Project settings → **Your apps** → Web app (`</>`), όνομα π.χ. «StockTracer», χωρίς Hosting | Φαίνεται το `firebaseConfig` με `apiKey`, `projectId: "stocktracer-cleaning"` κ.λπ. |
| 14 | Console | Project settings → **Cloud Messaging** → Web Push certificates → **Generate key pair** | Φαίνεται ένα «Key pair» (το VAPID key) |
| 15 | Console | Google Cloud → **IAM** → στη γραμμή `<αριθμός>-compute@developer.gserviceaccount.com` → ✏ → Add role → **Service Account Token Creator** → Save ([README → Πρώτη εγκατάσταση, βήμα 7](../README.md#πρώτη-εγκατάσταση-μία-φορά)) | Η γραμμή δείχνει και τον ρόλο «Service Account Token Creator». Αν δεν υπάρχει ακόμη ο λογαριασμός `-compute@`, κάν' το μετά το βήμα 25 και πριν το 34 |
| 16 | Console | Project settings → **Service accounts** → Generate new private key | Κατεβαίνει ένα `.json`. Μετακίνησέ το **εκτός** του έργου και **εκτός OneDrive** (π.χ. `C:\keys\stocktracer-cleaning.json`). Ποτέ σε commit, email ή chat |

## Γ. Τοπικές ρυθμίσεις και μυστικά

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 17 | Εντολή | `Copy-Item .env.example .env`, και στο `.env` οι 6 τιμές `VITE_FIREBASE_*` από το βήμα 13 και το `VITE_FIREBASE_VAPID_KEY` από το βήμα 14. Καμία γραμμή `VITE_FIREBASE_EMULATORS` | `git status` **δεν** δείχνει το `.env` (gitignored). Το ελέγχει και το preflight (βήμα 23) |
| 18 | Εντολή | Σε **νέο** τερματικό (χωρίς μεταβλητές των emulators): `firebase functions:secrets:set RESEND_API_KEY`. Αν ρωτήσει να ενεργοποιήσει το Secret Manager: ναι. Τιμή: το κλειδί του Resend· αν δεν θέλεις ακόμη email, οποιαδήποτε τιμή (π.χ. `none`) — χωρίς το secret το deploy των functions αποτυγχάνει | `firebase functions:secrets:get RESEND_API_KEY` δείχνει μία έκδοση `ENABLED` (όχι την τιμή) |
| 19 | Εντολή | **Μόνο** αν έχεις επιβεβαιωμένο domain στο Resend: `functions/.env` με μία γραμμή `EMAIL_FROM=StockTracer <noreply@το-domain-σου>`. Αλλιώς παράλειψέ το (προεπιλογή `onboarding@resend.dev`, μόνο για δοκιμή) | `git status` δεν δείχνει το `functions/.env` |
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
| 25 | Εντολή | `firebase deploy --only functions`. Την πρώτη φορά ενεργοποιεί APIs (Cloud Functions, Cloud Build, Artifact Registry, Eventarc, Run, Scheduler) και κρατά λίγα λεπτά. Αν ρωτήσει για cleanup policy εικόνων: ναι, 1 ημέρα. Αν τα triggers αποτύχουν με μήνυμα για δικαιώματα/«first time using 2nd gen»: περίμενε 5 λεπτά και ξανά την ίδια εντολή | «Deploy complete!». `firebase functions:list`: 10 functions (`createAccessCode`, `dailySummary`, `deleteAccessCode`, `loginWithCode`, `notifyOnOutReport`, `onJobSubmitted`, `resetAccessCode`, `sendSummaryNow`, `sendTestNotification`, `setAccessCodeRole`), όλες `europe-west1`, **καμία** `e2e…` |
| 26 | Εντολή | `firebase deploy --only hosting` | «Hosting URL: https://stocktracer-cleaning.web.app». Η σελίδα ανοίγει στην οθόνη σύνδεσης (όχι «Λείπουν ρυθμίσεις», όχι 404). Cache (τοπικά δεν ελέγχεται: ο emulator στα Windows αγνοεί τα headers): `curl.exe -sI https://stocktracer-cleaning.web.app/sw.js` → `cache-control: no-cache`· το ίδιο για `/` και `/manifest.webmanifest`· ένα αρχείο του `assets/` (όνομα από το `dist/assets`) → `cache-control: public, max-age=31536000, immutable` |

## ΣΤ. CORS του κάδου (για τις φωτογραφίες)

Το `gcloud` δεν είναι εγκατεστημένο σε αυτόν τον υπολογιστή: το πιο απλό είναι το **Cloud Shell** (στον browser, έχει
ήδη `gcloud`). Εναλλακτικά, εγκατάσταση του Google Cloud CLI και `gcloud auth login`. Γιατί χρειάζεται: [README → Deploy, βήμα 3](../README.md#deploy).

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 27 | Console | Google Cloud Console → εικονίδιο **Activate Cloud Shell** (`>_`) πάνω δεξιά → ⋮ → **Upload** → το [`cors.json`](../cors.json) του έργου | `cat cors.json` στο Cloud Shell δείχνει τα δύο origins και μόνο `GET` |
| 28 | Εντολή (Cloud Shell) | `gcloud config set project stocktracer-cleaning` | Τυπώνει «Updated property [core/project]» |
| 29 | Εντολή (Cloud Shell) | `gcloud storage buckets update gs://<κάδος του βήματος 11> --cors-file=cors.json` | Χωρίς σφάλμα |
| 30 | Εντολή (Cloud Shell) | `gcloud storage buckets describe gs://<κάδος> --format="default(cors_config)"` | Δείχνει `origin` τα `https://stocktracer-cleaning.web.app` και `https://stocktracer-cleaning.firebaseapp.com`, `method: GET`, `maxAgeSeconds: 3600` |

## Ζ. Δοκιμαστικός οργανισμός

Σε **νέο** τερματικό, χωρίς μεταβλητές των emulators (βήμα 20). Λεπτομέρειες: [README → Deploy, βήμα 4](../README.md#deploy).

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 31 | Εντολή | `$env:GOOGLE_APPLICATION_CREDENTIALS='C:\keys\stocktracer-cleaning.json'` και `$env:GCLOUD_PROJECT='stocktracer-cleaning'` | `echo $env:GCLOUD_PROJECT` → `stocktracer-cleaning` |
| 32 | Εντολή | `npm run create-organization --prefix functions -- "ΔΟΚΙΜΗ – να σβηστεί" "Δοκιμή Διαχειριστής" --dry-run` | Πρώτη γραμμή «Προορισμός: ΠΑΡΑΓΩΓΗ, project stocktracer-cleaning», και «--dry-run: δεν γράφεται τίποτα» |
| 33 | Εντολή | Η ίδια εντολή **χωρίς** `--dry-run` | Τυπώνει μία φορά κωδικό οργανισμού και 4ψήφιο. Βάλ' τα **μόνο** σε password manager (όχι σε αρχείο του έργου). Console → Firestore: `organizations/{id}` και `orgCodes/{κωδικός}` υπάρχουν· Authentication: ένας χρήστης |

## Η. Έλεγχοι μετά το deploy

Η πλήρης λίστα λειτουργιών: [README → Deploy, βήμα 5 «Τι ελέγχετε μετά»](../README.md#deploy). Επιπλέον, για το πρώτο deploy:

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 34 | Κινητό | Άνοιγμα `https://stocktracer-cleaning.web.app`, σύνδεση με κωδικό οργανισμού, «Δοκιμή Διαχειριστής» και 4ψήφιο | Μπαίνει· το Απόθεμα είναι άδειο. Η οθόνη σύνδεσης δεν προσφέρει εγγραφή |
| 35 | Κινητό | Αποσύνδεση και σύνδεση με λάθος 4ψήφιο, και μετά με λάθος κωδικό οργανισμού | Και τα δύο: «Λάθος στοιχεία. Δοκιμάστε ξανά.» |
| 36 | Εντολή | `firebase functions:log --only loginWithCode` | Κανένα `iam.serviceAccounts.signBlob` ή `PERMISSION_DENIED` (αλλιώς: βήμα 15) |
| 37 | Κινητό | Από τους Κωδικούς: ένας Εργάτης. Σύνδεση ως Εργάτης σε δεύτερη συσκευή | Ο Εργάτης βλέπει μόνο Απόθεμα και Εργασίες, χωρίς τιμές ή κόστος |
| 38 | Κινητό | Ως Διαχειριστής: ένα είδος (ή εισαγωγή PDF)· ως Εργάτης: «Τελείωσε» | Η Παραγγελία του Διαχειριστή δείχνει το είδος. `firebase functions:log --only notifyOnOutReport` χωρίς σφάλμα |
| 39 | Κινητό | Ως Εργάτης: εργασία με ένα υγρό, check-out **με φωτογραφία**, υποβολή | `firebase functions:log --only onJobSubmitted` χωρίς σφάλμα. Ως Διαχειριστής: Λεπτομέρειες εργασίας → η φωτογραφία **φορτώνει** (αλλιώς: βήματα 27–30) και φαίνεται κόστος |
| 40 | Κινητό | Εγκατάσταση στην αρχική οθόνη (PWA), κλείσιμο, άνοιγμα χωρίς δίκτυο | Ανοίγει, μένει συνδεδεμένος |
| 41 | Κινητό | Ως Διαχειριστής: Ειδοποιήσεις → ενεργοποίηση push → «Δοκιμαστική ειδοποίηση» | Έρχεται ειδοποίηση στη συσκευή |

## Θ. Διαγραφή του δοκιμαστικού οργανισμού (πριν δοθεί σε πραγματική εταιρεία)

Σβήνει **όλα** τα δεδομένα του οργανισμού, τον κωδικό του, τους χρήστες Auth του και τις φωτογραφίες του. **Δεν
αναιρείται.** Τρέχει στο ίδιο τερματικό με το βήμα 31 (ίδιες μεταβλητές, χωρίς emulators). Αν ο κάδος δεν είναι
`stocktracer-cleaning.firebasestorage.app` (βήμα 11), πρόσθεσε `$env:FIREBASE_STORAGE_BUCKET='<κάδος>'`.

| # | Ποιος | Τι | Έλεγχος |
|---|---|---|---|
| 42 | Εντολή | `npm run delete-organization --prefix functions -- --org "<κωδικός οργανισμού>" --dry-run` | «Προορισμός: ΠΑΡΑΓΩΓΗ, project stocktracer-cleaning, κάδος …», το όνομα «ΔΟΚΙΜΗ – να σβηστεί», πλήθη εγγράφων/χρηστών/αρχείων, και «--dry-run: δεν σβήστηκε τίποτα». Αν βγει σφάλμα 403 στο Storage: στο IAM, ρόλος **Storage Object Admin** στον λογαριασμό του κλειδιού (βήμα 16) |
| 43 | Εντολή | Η ίδια εντολή **χωρίς** `--dry-run`· όταν ρωτήσει, πληκτρολόγησε ακριβώς `ΔΟΚΙΜΗ – να σβηστεί` | «Σβήστηκε ο οργανισμός …» με τα ίδια πλήθη. Αν κοπεί στη μέση: ξανά η ίδια εντολή, συνεχίζει |
| 44 | Κινητό | Σύνδεση με τον παλιό κωδικό οργανισμού και τα σωστά στοιχεία | «Λάθος στοιχεία. Δοκιμάστε ξανά.». Μια συσκευή που ήταν ανοιχτή αποσυνδέεται μόνη της |
| 45 | Console | Firestore → Data, Authentication → Users, Storage → Files | Κανένα `organizations/{id}` και `orgCodes/{κωδικός}` του, κανένας χρήστης του, κανένας φάκελος `organizations/{id}/` |
| 46 | Console | Project settings → Service accounts → Manage service account permissions → το κλειδί του βήματος 16 → **Delete**, και σβήσιμο του `.json` | Το κλειδί δεν φαίνεται πια. Για τον πρώτο οργανισμό της εταιρείας, νέο κλειδί και ξανά από το βήμα 31 |

## Αν κάτι πάει στραβά

Επαναφορά της προηγούμενης έκδοσης από Hosting και Firestore Rules στην Console: [README → Deploy](../README.md#deploy).
Τα logs των functions: `firebase functions:log`.
