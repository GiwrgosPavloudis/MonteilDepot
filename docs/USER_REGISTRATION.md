# Χρήστες και σύνδεση — πώς λειτουργεί

Περιγραφή του μοντέλου σύνδεσης με **email και κωδικό (Firebase Auth)**, όπως προκύπτει από τον κώδικα
(branch `main`, 13/11/2026).

**Σύνοψη:** η εφαρμογή **δεν έχει δημόσια εγγραφή**. Υπάρχουν δύο δρόμοι:

1. **Ο πρώτος Διαχειριστής** ενός οργανισμού δημιουργείται μόνο από γραμμή εντολών, με το script
   `create-organization`.
2. **Όλοι οι υπόλοιποι χρήστες** (Εργάτες ή επιπλέον Διαχειριστές) δημιουργούνται από έναν Διαχειριστή μέσα
   στην εφαρμογή, στη σελίδα «Χρήστες».

Ένας «χρήστης» είναι ένας λογαριασμός Firebase Auth (**email + κωδικός**) και ένα έγγραφο
`organizations/{orgId}/accessCodes/{uid}`.

---

## 1. Σύνδεση

Οθόνη σύνδεσης: [src/components/LoginScreen.tsx](../src/components/LoginScreen.tsx).

- **Email** και **Κωδικός** (με κουμπί εμφάνισης/απόκρυψης), κουμπί «Σύνδεση». Δεν υπάρχει πεδίο οργανισμού ή PIN.
  Η συσκευή θυμάται μόνο το email του τελευταίου χρήστη, ποτέ τον κωδικό.
- Η σύνδεση είναι `signInWithEmailAndPassword` (`login` στο [AuthContext.tsx](../src/context/AuthContext.tsx)).
  Ελέγχεται από το Firebase Auth, όχι από δικό μας κώδικα, και το rate limit το κάνει το ίδιο το Auth
  («Πολλές προσπάθειες. Δοκιμάστε ξανά αργότερα.»).
- Λάθος email, άγνωστο email ή λάθος κωδικός δίνουν το ίδιο μήνυμα: «Λάθος email ή κωδικός.» Ο κωδικός
  αδειάζει μετά από αποτυχία. Τα μηνύματα είναι στο [src/lib/authErrors.ts](../src/lib/authErrors.ts).
- **«Ξέχασα τον κωδικό μου»:** πεδίο email και `sendPasswordResetEmail`. Η οθόνη δείχνει **πάντα** το ίδιο
  μήνυμα, για υπαρκτό και άγνωστο email: «Αν υπάρχει λογαριασμός με αυτό το email, στάλθηκε σύνδεσμος
  επαναφοράς.» Έτσι δεν φαίνεται ποιος έχει λογαριασμό.
- Η συνεδρία **δεν λήγει**: μένει μέχρι «Αποσύνδεση» ή διαγραφή του χρήστη.
- Μετά τη σύνδεση (online) η εφαρμογή δεν θεωρεί τον χρήστη συνδεδεμένο μέχρι το πρώτο snapshot του δικού του
  `accessCodes/{uid}`, ώστε να μη φανεί ποτέ προσωρινά «Χρήστης»/Εργάτης. Αν το έγγραφο δεν υπάρχει ή τα rules
  το απορρίψουν, ο χρήστης αποσυνδέεται. Χωρίς δίκτυο δεν περιμένει: χρησιμοποιεί τα claims του token της
  συσκευής.

### Claims και έγγραφο χρήστη

| Πού | Τι κρατά |
|---|---|
| **Claims** του λογαριασμού Auth | μόνο `{ orgId }` |
| **`organizations/{orgId}/accessCodes/{uid}`** | `{ label, email, role, createdAt, orgId }` |

- Το `uid` του Auth είναι και το id του εγγράφου.
- Ο οργανισμός έρχεται **μόνο από το claim** (`requireMember`), ποτέ από το αίτημα. Το claim μένει στον
  λογαριασμό, άρα επιβιώνει σε κάθε ανανέωση του token.
- Το **όνομα και ο ρόλος** δεν είναι στο token: διαβάζονται από το έγγραφο, σε κάθε αίτημα (callables) και σε
  κάθε κλήση των rules. Έτσι μια αλλαγή ρόλου ισχύει αμέσως, με το ίδιο token.
- Συσκευή με token χωρίς claim: μία ανανέωση, και μετά αποσύνδεση με «Συνδέσου ξανά».

### Γιατί η διαγραφή κόβει αμέσως την πρόσβαση

Ένα token Auth ισχύει μέχρι μία ώρα, και το Firebase δεν το ακυρώνει από μόνο του. Η πρόσβαση όμως δεν
στηρίζεται στο token:

1. Τα **rules** επιτρέπουν κάθε ανάγνωση/εγγραφή μόνο αν υπάρχει το έγγραφο `accessCodes/{uid}` του χρήστη στον
   οργανισμό της διαδρομής (`isMember`/`inOrg`). Σβήνεται το έγγραφο → το επόμενο αίτημα παίρνει 403, ακόμη κι
   αν το token είναι ακόμη έγκυρο.
2. Οι **callables** κάνουν τον ίδιο έλεγχο (`requireMember`): «Ο κωδικός σας δεν είναι πλέον ενεργός.»
3. Ο λογαριασμός **Auth σβήνεται** (`deleteUser`), οπότε δεν μπορεί να συνδεθεί ξανά και τα refresh tokens
   πεθαίνουν.
4. Κάθε ανοιχτή συσκευή του έχει listener στο δικό της `accessCodes/{uid}` και **αποσυνδέεται μόνη της**.

---

## 2. Πρώτος Διαχειριστής: δημιουργία οργανισμού (script)

### Εντολή

```bash
# Emulator
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  npm run create-organization --prefix functions -- \
  --org "Καθαρότητα ΑΕ" --name "Μαρία" --email maria@example.com [--password <κωδικός>] [--dry-run]

# Παραγωγή
GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
  npm run create-organization --prefix functions -- \
  --org "Καθαρότητα ΑΕ" --name "Μαρία" --email maria@example.com [--password <κωδικός>] [--dry-run]
```

Αρχεία: [functions/scripts/create-organization.mjs](../functions/scripts/create-organization.mjs),
[functions/src/create-org.ts](../functions/src/create-org.ts), [functions/scripts/target.mjs](../functions/scripts/target.mjs).

| Όρισμα | Τι είναι |
|---|---|
| `--org` | όνομα οργανισμού, 1–80 χαρακτήρες |
| `--name` | όνομα Διαχειριστή (`label` και `displayName`), έως 40 χαρακτήρες |
| `--email` | email του Διαχειριστή (σε πεζά, χωρίς κενά στις άκρες) |
| `--password` | κωδικός, τουλάχιστον 8 χαρακτήρες. **Αν λείπει, ζητείται από το πληκτρολόγιο χωρίς echo** (και δύο φορές). Προτιμήστε το: το `--password` μένει στο ιστορικό του shell. Χωρίς τερματικό και χωρίς `--password` το script αρνείται |
| `--dry-run` | τυπώνει τι θα γραφτεί και σταματά |

### Βήματα

1. **Επιλογή προορισμού** (`resolveTarget`). Το script αρνείται αν είναι ασαφής: emulator μόνο με **και** τα δύο
   `FIRESTORE_EMULATOR_HOST` και `FIREBASE_AUTH_EMULATOR_HOST`· παραγωγή μόνο με ρητό `GCLOUD_PROJECT` που δεν
   αρχίζει με `demo-`. Ο προορισμός τυπώνεται πριν γραφτεί οτιδήποτε.
2. **Έλεγχος στοιχείων** (`planOrganization`): όνομα οργανισμού, όνομα Διαχειριστή, έγκυρο email, κωδικός ≥ 8.
3. **`--dry-run`:** τυπώνει τις εγγραφές (με `{uid}` στη θέση του id, που το δίνει το Auth) και σταματά.
   Δεν συνδέεται σε βάση ή Auth και **δεν τυπώνει ποτέ τον κωδικό**.
4. **Λογαριασμός Auth:** `createUser({ email, password, displayName })` και claim `{ orgId }`.
5. **Ένα transaction** με `create`, που αποτυγχάνει αν υπάρχει ήδη κάποιο έγγραφο:

   | Διαδρομή | Περιεχόμενο |
   |---|---|
   | `organizations/{orgId}` | `{ name, active: true, createdAt }` |
   | `organizations/{orgId}/accessCodes/{uid}` | `{ label, email, role: 'admin', createdAt, orgId }` |

   Το `orgId` είναι 20 τυχαίοι χαρακτήρες (`crypto.randomInt`). **Δεν γράφονται** `orgCodes`, `nameIndex`, hash
   ή κωδικός οργανισμού.
6. **Όλα ή τίποτα:** αν αποτύχει το claim ή το transaction (π.χ. το email υπάρχει ήδη), ο λογαριασμός Auth σβήνεται
   και δεν μένει τίποτα. Αν η διεργασία κοπεί ανάμεσα στα βήματα 4 και 5, μένει ένας λογαριασμός Auth χωρίς
   έγγραφο, που δεν μπορεί να διαβάσει τίποτα (rules).
7. **Έξοδος:** το όνομα και το id του οργανισμού, ο Διαχειριστής και το email. **Ο κωδικός δεν τυπώνεται** ούτε
   αποθηκεύεται από εμάς· τον κρατά μόνο το Auth.

Προσοχή: στο `create-organization` το `--org` είναι το **όνομα** του οργανισμού. Στα άλλα scripts είναι το **id του οργανισμού** (το τυπώνει το `create-organization`):
`delete-organization`, `set-role`, `seed-products`.

---

## 3. Διαχείριση χρηστών (σελίδα «Χρήστες»)

Μενού χρήστη (πάνω δεξιά) → **«Χρήστες»** (`activeTab = 'codes'`, και με `/?tab=codes`). Η σελίδα
([src/components/AccessCodesView.tsx](../src/components/AccessCodesView.tsx)) εμφανίζεται μόνο όταν `isAdmin`. Ο
Εργάτης δεν τη βλέπει, και ούτως ή άλλως ο server θα απέρριπτε κάθε αίτημά του.

### Τι βλέπει ο Διαχειριστής

Κάθε χρήστης: **όνομα** (με «(εσύ)» για τον τρέχοντα), **email** (ή «Χωρίς email»), **ρόλος**, ημερομηνία
δημιουργίας. Ο κωδικός **δεν εμφανίζεται ποτέ**.

### Φόρμα «Νέος χρήστης»

| Πεδίο | Κανόνας |
|---|---|
| **Όνομα \*** | ελεύθερο κείμενο, έως 40 χαρακτήρες |
| **Email \*** | έγκυρο email, μοναδικό σε όλο το Firebase Auth |
| **Αρχικός κωδικός \*** | τουλάχιστον 8 χαρακτήρες (με κουμπί εμφάνισης) |
| **Ρόλος** | «Εργάτης» (προεπιλογή) ή «Διαχειριστής» |

Τα στοιχεία (email και αρχικός κωδικός) τα δίνει ο Διαχειριστής στον χρήστη εκτός εφαρμογής· δεν υπάρχει
πρόσκληση.

### Ενέργειες και callables

Όλες με **`requireAdmin`** στον server και μόνο μέσα στον οργανισμό του token (`functions/src/index.ts`).
`requireAdmin`: συνδεδεμένος χρήστης, orgId από το token, υπαρκτό `accessCodes/{uid}` του ίδιου οργανισμού και
ρόλος `admin` **από το έγγραφο**.

| Ενέργεια | UI | Callable και είσοδος | Τι κάνει |
|---|---|---|---|
| **Προσθήκη** | «Νέος χρήστης» | `createAccessCode` `{ label, email, password, role }` | ελέγχει όνομα, email, κωδικό ≥ 8, ρόλο `admin`/`worker`· `createUser`· claim `{ orgId }`· γράφει `accessCodes/{uid}`. Αν αποτύχει το claim ή το write, σβήνει τον λογαριασμό Auth. Email που υπάρχει → «Το email χρησιμοποιείται ήδη» |
| **Αλλαγή ρόλου** | dropdown δίπλα στο όνομα | `setAccessCodeRole` `{ id, role }` | ισχύει αμέσως |
| **Ορισμός νέου κωδικού** | κουμπί κλειδί → φόρμα | `resetAccessCode` `{ uid, password }` | ελέγχει ότι ο χρήστης είναι στον οργανισμό· `updateUser` και `revokeRefreshTokens`, άρα οι συσκευές του αποσυνδέονται. Ο παλιός κωδικός δεν ανακτάται |
| **Email επαναφοράς** | κουμπί φακέλου (μόνο αν υπάρχει email) | — (απευθείας `sendPasswordResetEmail` από τον client) | στέλνει σύνδεσμο στον χρήστη. Στον Διαχειριστή δείχνει το **πραγματικό σφάλμα**, με τον κωδικό του (το ουδέτερο μήνυμα ισχύει μόνο στην οθόνη σύνδεσης) |
| **Ορισμός email** | «Ορισμός email» (για χρήστες «Χωρίς email») και αλλαγή | `setAccessCodeEmail` `{ uid, email }` | ελέγχει τον οργανισμό· `updateUser` στο Auth και ενημέρωση του εγγράφου· αν αποτύχει το έγγραφο, επαναφέρει το παλιό email |
| **Διαγραφή** | κάδος → «Διαγραφή χρήστη» (επιβεβαίωση) | `deleteAccessCode` `{ id }` | σβήνει `accessCodes`, `userPrefs`, `notificationSettings` και τον λογαριασμό Auth (βλ. §1) |

### Κανόνες ασφαλείας

- **Ο εαυτός σου:** δεν μπορείς να **υποβαθμίσεις** (`setAccessCodeRole`) ούτε να **διαγράψεις**
  (`deleteAccessCode`) τον εαυτό σου. Ο server απαντά `failed-precondition`, και το UI έχει απενεργοποιημένα τα
  αντίστοιχα χειριστήρια.
- **Ο τελευταίος Διαχειριστής:** μέσα στον οργανισμό μένει πάντα τουλάχιστον ένας Διαχειριστής· δεν
  υποβαθμίζεται και δεν διαγράφεται.
- **Ο οργανισμός έρχεται πάντα από το token:** ένας Διαχειριστής δεν μπορεί να προσθέσει, να αλλάξει ή να σβήσει
  χρήστη άλλου οργανισμού. Ένα `orgId` μέσα στο αίτημα αγνοείται, και ένα id ψάχνεται μόνο μέσα στον
  οργανισμό του (αλλιώς `not-found`).
- **Καμία εγγραφή από τον client** στο `accessCodes`: τα rules τα επιτρέπουν μόνο στον server.
- **Ο κωδικός δεν αποθηκεύεται ποτέ από εμάς**: δεν υπάρχει hash, salt ή κωδικός σε έγγραφο ή απάντηση callable.
- Αν χαθεί κάθε Διαχειριστής, ο ρόλος αλλάζει από γραμμή εντολών:
  `npm run set-role --prefix functions -- --org "<id οργανισμού>" "<όνομα>" admin`.
- Παλιοί χρήστες (πριν το migration) δεν έχουν email: εμφανίζονται με «Χωρίς email» και ο Διαχειριστής τους
  ορίζει email και κωδικό ώστε να συνδεθούν.

---

## 4. Μετάβαση από την παλιά σύνδεση

Πριν από αυτό το μοντέλο η σύνδεση γινόταν με **κωδικό οργανισμού + όνομα + 4ψήφιο κωδικό**, μέσω της callable
`loginWithCode` και custom token. Αυτά **έχουν αφαιρεθεί από τον κώδικα**: η `loginWithCode`, το rate limit και το hash
(`functions/src/codes.ts`), η επιλογή οργανισμού με κωδικό (`--org <κωδικός>` στα scripts, τώρα μόνο το id). Τα rules δεν
έχουν match για τα παλιά `orgCodes`, `loginAttempts`, `nameIndex`.

Σε μια βάση που τα είχε, μένουν **παλιά δεδομένα**, που δεν τα διαβάζει κανείς:

| Παλιό δεδομένο | Πού | Τι το σβήνει |
|---|---|---|
| `orgCodes/{κωδικός}`, `loginAttempts/{key}` | root | `cleanup-legacy` |
| `organizations/{id}/nameIndex/{hash}` (hash και salt των 4ψήφιων) | κάθε οργανισμός | `cleanup-legacy` (ή `delete-organization`, αν σβήνεται ο οργανισμός) |
| πεδίο `code` στο `organizations/{id}` | κάθε παλιός οργανισμός | `cleanup-legacy` |

```bash
# Μόνο ανάγνωση: τι υπάρχει και ποιοι χρήστες δεν έχουν email
npm run cleanup-legacy --prefix functions -- --dry-run
# Σβήσιμο (στην παραγωγή ζητά να πληκτρολογηθεί το id του project)
npm run cleanup-legacy --prefix functions
```

Προορισμός όπως στα άλλα scripts (emulator με `FIRESTORE_EMULATOR_HOST` **και** `FIREBASE_AUTH_EMULATOR_HOST`, παραγωγή με
`GOOGLE_APPLICATION_CREDENTIALS` και `GCLOUD_PROJECT`). Δεν αγγίζει χρήστες Auth ούτε δεδομένα οργανισμών, και είναι
idempotent. Αν υπάρχουν χρήστες χωρίς email στο `accessCodes` (δεν μπορούν να συνδεθούν), τους τυπώνει ως προειδοποίηση·
αυτούς τους περνά στο email το `migrate-emails` (κρατά το ίδιο uid, άρα όλα τους τα δεδομένα):

```bash
npm run migrate-emails --prefix functions -- --export                  # χρήστες χωρίς email → CSV (orgId,uid,email,label,role)
npm run migrate-emails --prefix functions -- --file migration.csv --dry-run --no-links
npm run migrate-emails --prefix functions -- --file migration.csv      # εκτέλεση· βγάζει reset-links.csv (λήγουν σε ~1 ώρα)
```

Η σειρά για την παραγωγή (backup, deploy, καθαρισμός) είναι στην ενότητα Ι του [DEPLOY_CHECKLIST](DEPLOY_CHECKLIST.md).
