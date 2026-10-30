# AGENTS.md — StockTracer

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
npm run preview   # preview του build
```

Πριν παραδώσεις αλλαγή: `npm run build` και `npm run lint` καθαρά.

## Δομή

```
src/
  App.tsx                    # AuthProvider > StockProvider > MainContent
  main.tsx
  types/index.ts             # StockItem, StockMovement, AccessCode, SessionUser, FilterState
  lib/firebase.ts            # init + isFirebaseConfigured flag
  lib/categories.ts          # DEFAULT_CATEGORIES/DEFAULT_UNITS + sortCategories
  lib/importFile.ts          # parser CSV/JSON, aliases, IMPORT_TEMPLATE_CSV
  context/AuthContext.tsx    # κωδικοί πρόσβασης, συνεδρία 30 ημερών, first-run setup
  context/StockContext.tsx   # items/movements/categories state, debounce, optimistic UI
  components/                # MainContent + παρουσιακά components
firestore.rules              # security rules
```

Δεν υπάρχει router. Η πλοήγηση γίνεται με `activeTab` state στο `MainContent.tsx`
(`stock | orders | movements | codes`). Δεν υπάρχει state library — μόνο React Context.

**Δεν υπάρχουν ρόλοι.** Όποιος συνδεθεί με κωδικό έχει πλήρη πρόσβαση. Ο διαχωρισμός
admin/staff αφαιρέθηκε σκόπιμα: πρόσθετε πολυπλοκότητα χωρίς πραγματικό όφελος σε ομάδα
μίας αποθήκης. Μην τον επαναφέρεις χωρίς απόφαση του χρήστη.

**Καμία demo/seed πληροφορία.** Η εφαρμογή ξεκινά με άδεια αποθήκη και πρώτη ρύθμιση
κωδικού. Μην προσθέσεις ξανά seed δεδομένα ή προκαθορισμένους χρήστες.

## Κανόνες UI (μη τους αλλάξεις χωρίς λόγο)

### Design system
Όλα τα tokens είναι στο `src/index.css` (`@theme`). Μην χρησιμοποιείς `slate-*` / `sky-*` — έχουν
αντικατασταθεί.

| Token | Χρήση |
|---|---|
| `bg-canvas` `#08090b` | φόντο σελίδας |
| `bg-surface` / `surface-2` / `surface-3` | επίπεδα επιφάνειας (panel → κελί → hover) |
| `border-line` / `line-2` | hairline περιγράμματα |
| `text-fg` / `fg-2` / `fg-3` | πρωτεύον / δευτερεύον / muted κείμενο |
| `accent` / `accent-2` | ένα accent, μόνο για focus/πληροφορία |
| `danger` / `warn` / `ok` | σήματα κατάστασης |

Έτοιμες κλάσεις: `.panel`, `.btn` + `.btn-primary|outline|ghost|danger`, `.input`, `.label`,
`.num` (tabular numerals), `.touch-btn`, `.animate-fade`, `.animate-sheet`.

### Κανόνες
- **Dark-only.** Καμία light mode, κανένα theme switcher.
- **Πυκνό και ήσυχο:** λίστες σε ένα `.panel` με `divide-y`, όχι μία κάρτα ανά γραμμή.
  Radii 6–8px (`rounded-md` / `rounded-lg`). **Ποτέ `rounded-2xl`/`3xl` σε κάρτες ή κουμπιά.**
- **Χωρίς glow.** Σκιές μόνο σε overlays/dropdowns (`shadow-lg shadow-black/40`).
- **Χρώμα μόνο ως σήμα:** μια κουκκίδα, ένα νούμερο ή ένα badge — ποτέ γεμάτο κόκκινο/πορτοκαλί
  φόντο σε ολόκληρη γραμμή. Κόκκινο όταν `quantity === 0`, πορτοκαλί όταν `quantity <= minQuantity`.
- **Ένα primary κουμπί ανά οθόνη**, σε `bg-fg text-canvas` (όχι μπλε). Τα υπόλοιπα `btn-outline`/`btn-ghost`.
- **Τυπογραφία:** 13px βάση για περιεχόμενο, 11–12px για meta, 10.5px uppercase tracking για
  table headers. Ποτέ `font-black`. Αριθμοί πάντα με `.num`.
- **Touch targets:** ≥44px για τα κύρια χειριστήρια (stepper, numpad, login). Τα εικονίδια σε
  κουμπιά είναι 14–16px.
- Κείμενα, μηνύματα, toasts και labels **στα ελληνικά** (με σωστούς τόνους).
- Mobile-first: 1 στήλη, `max-w-5xl`, `safe-bottom` padding. Πίνακες κρύβουν τις δευτερεύουσες
  στήλες κάτω από `sm`.

## Κανόνες συμπεριφοράς δεδομένων (κρίσιμοι)

1. **Optimistic UI:** το `adjustQuantity` ενημερώνει το state αμέσως (0ms) και γράφει στη
   Firestore με debounce **600ms** ανά item (`pendingItemWrites`).
2. **Movement debounce 10 δευτερολέπτων:** διαδοχικά πατήματα ίδιου χρήστη στο ίδιο είδος
   συγχωνεύονται σε **μία** κίνηση (`pendingDebounces`, key `${userId}_${itemId}`).
   Μην αφαιρέσεις αυτή τη λογική — είναι βασικό product requirement.
3. **Frozen sort order:** η σειρά της λίστας υπολογίζεται μόνο σε αλλαγή φίλτρου, refresh ή
   initial load. Δεν reshuffλάρει όταν αλλάζει ποσότητα. Νέα είδη προστίθενται στο τέλος.
4. **Ταξινόμηση:** πρώτα εξαντλημένα (`0`), μετά σε έλλειψη (`<= min`), μετά τα υπόλοιπα —
   αλφαβητικά (`localeCompare(..., 'el')`) μέσα σε κάθε ομάδα.
5. **Το «Έλλειψη» περιλαμβάνει τα εξαντλημένα** (υποσύνολό της), ώστε τα counts να συμφωνούν.
6. Χωρίς Firebase config, η εφαρμογή δουλεύει σε **local mode** με `localStorage`
   + `BroadcastChannel` για multi-tab sync. Κράτα αυτό το fallback λειτουργικό.
   Κλειδιά: `stocktracer_access_codes_v1`, `stocktracer_session_v2`,
   `stocktracer_items_v3`, `stocktracer_movements_v3`. Άλλαξέ τα (v+1) αν αλλάξει το σχήμα
   ή αν χρειάζεται να καθαρίσουν παλιά δεδομένα από τις συσκευές.
7. **Οι κατηγορίες είναι παράγωγο των ειδών.** Δεν υπάρχει κλειστή λίστα: το
   `categories` του `StockContext` υπολογίζεται από τα `items` (γνωστές πρώτα, μετά
   αλφαβητικά — `sortCategories`). Μην ξαναφέρεις σταθερό array κατηγοριών στα components.
8. **Εισαγωγή αρχείου (`importItems`).** CSV/JSON, χωρίς dependencies, με parser στο
   `lib/importFile.ts`. «Προσθήκη» παραλείπει υπάρχοντα ονόματα (case-insensitive),
   «Αντικατάσταση» διαγράφει τα υπάρχοντα είδη **αλλά κρατά** το ιστορικό κινήσεων.
   Κάθε εισαχθές είδος με ποσότητα > 0 γράφει κίνηση «Εισαγωγή αρχείου».
9. **PDF:** το `importFile.ts` δέχεται εξαγωγές γραμμών (`PdfRowData[]`) από `lib/pdf.ts`
   (pdfjs-dist, dynamic import + worker). Αν δεν βρεθεί κεφαλίδα, το import αποτυγχάνει με
   σαφές μήνυμα — δεν υποθέτουμε σειρά στηλών.

## Γλώσσα & στυλ κώδικα

- Function components + hooks, named exports (`export const X: React.FC`), `type` imports.
- Ποσότητες πάντα sanitized: `Math.max(0, ...)`, ακέραιοι.
- Μην προσθέτεις dependencies χωρίς λόγο.
- Μην αγγίζεις το `dist/` — είναι build artifact (gitignored).

## Γνωστά θέματα (γνωστά, όχι προς «διόρθωση» χωρίς συζήτηση)

- **Firebase Auth vs κωδικοί:** το `firestore.rules` απαιτεί `request.auth != null`, αλλά το
  app κάνει custom login με κωδικό και δεν καλεί ποτέ Firebase Auth. Με ρυθμισμένο Firebase,
  τα `onSnapshot` αποτυγχάνουν και η εφαρμογή πέφτει σιωπηλά σε localStorage.
- Οι κωδικοί αποθηκεύονται plaintext (`accessCodes.code` / `localStorage`). Είναι κωδικοί
  εισόδου για εσωτερικό εργαλείο, όχι passwords χρηστών.
- Η διαγραφή κωδικού από μία συσκευή δεν ειδοποιεί τις άλλες (δεν υπάρχει realtime sync
  κωδικών στο local mode).
- Δεν υπάρχει test suite.
