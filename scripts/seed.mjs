/**
 * Standalone Seed Script for StockTracer
 * Εκτέλεση: npm run seed
 */

import { initializeApp } from 'firebase/app';
import { getFirestore, collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

let envConfig = {};
const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath)) {
  const content = readFileSync(envPath, 'utf-8');
  content.split('\n').forEach(line => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const [key, ...vals] = trimmed.split('=');
      envConfig[key.trim()] = vals.join('=').trim();
    }
  });
}

const firebaseConfig = {
  apiKey: envConfig.VITE_FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY,
  authDomain: envConfig.VITE_FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: envConfig.VITE_FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: envConfig.VITE_FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: envConfig.VITE_FIREBASE_MESSAGING_SENDER_ID || process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: envConfig.VITE_FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID,
};

const SEED_ITEMS = [
  { name: 'Απορρυπαντικό Δαπέδου 5L', description: 'Επαγγελματικό υγρό καθαρισμού για όλα τα σκληρά δάπεδα.', category: 'Υγρά', unit: 'λίτρα', quantity: 12, minQuantity: 20, location: 'Κεντρική αποθήκη', supplier: 'CleanPro Ελλάς' },
  { name: 'Χλωρίνη Ultra 4L', description: 'Παχύρρευστη ενεργή χλωρίνη απολύμανσης και λεύκανσης WC.', category: 'Υγρά', unit: 'λίτρα', quantity: 0, minQuantity: 15, location: 'Κεντρική αποθήκη', supplier: 'Χημικά Βορείου Ελλάδος' },
  { name: 'Καθαριστικό Τζαμιών 1L', description: 'Υγρό άμεσου στεγνώματος για τζάμια και λείες επιφάνειες.', category: 'Υγρά', unit: 'τεμ.', quantity: 8, minQuantity: 15, location: 'Φορτηγάκι 1', supplier: 'CleanPro Ελλάς' },
  { name: 'Απολυμαντικό Αλκοολούχο 5L', description: 'Απολυμαντικό ταχείας δράσης με 70% οινόπνευμα.', category: 'Υγρά', unit: 'λίτρα', quantity: 25, minQuantity: 10, location: 'Κεντρική αποθήκη', supplier: 'SanityCare AE' },
  { name: 'Καθαριστικό Αλάτων WC 1L', description: 'Όξινο αποσμητικό και αφαλατικό για λεκάνες και κεραμικά.', category: 'Υγρά', unit: 'τεμ.', quantity: 3, minQuantity: 10, location: 'Κεντρική αποθήκη', supplier: 'CleanPro Ελλάς' },
  { name: 'Υγρό Σαπούνι Χεριών 5L', description: 'Απαλό αντιβακτηριδιακό κρεμοσάπουνο για δοσομετρητές.', category: 'Υγρά', unit: 'λίτρα', quantity: 18, minQuantity: 10, location: 'Κεντρική αποθήκη', supplier: 'SanityCare AE' },
  { name: 'Αποσμητικό Spray 500ml', description: 'Επαγγελματικό σπρέι εξουδετέρωσης οσμών με άρωμα λεμόνι.', category: 'Υγρά', unit: 'τεμ.', quantity: 14, minQuantity: 10, location: 'Φορτηγάκι 2', supplier: 'Aroma Hygiene' },
  { name: 'Γάντια Νιτριλίου Small', description: 'Μπλε χωρίς πούδρα, κουτί 100 τεμαχίων.', category: 'Γάντια', unit: 'πακέτο', quantity: 4, minQuantity: 12, location: 'Κεντρική αποθήκη', supplier: 'MedProtect Hellas' },
  { name: 'Γάντια Νιτριλίου Medium', description: 'Μπλε χωρίς πούδρα, κουτί 100 τεμαχίων.', category: 'Γάντια', unit: 'πακέτο', quantity: 0, minQuantity: 20, location: 'Κεντρική αποθήκη', supplier: 'MedProtect Hellas' },
  { name: 'Γάντια Νιτριλίου Large', description: 'Μπλε χωρίς πούδρα, κουτί 100 τεμαχίων.', category: 'Γάντια', unit: 'πακέτο', quantity: 16, minQuantity: 15, location: 'Κεντρική αποθήκη', supplier: 'MedProtect Hellas' },
  { name: 'Γάντια Οικιακά Latex', description: 'Κίτρινα ενισχυμένα ζεύγη βαρέως τύπου για τρίψιμο.', category: 'Γάντια', unit: 'τεμ.', quantity: 5, minQuantity: 20, location: 'Φορτηγάκι 1', supplier: 'CleanPro Ελλάς' },
  { name: 'Σφουγγαρίστρα Μικροϊνών 250g', description: 'Βιδωτή ανταλλακτική κεφαλή με μικροΐνες για μέγιστη απορρόφηση.', category: 'Σκούπες & σφουγγαρίστρες', unit: 'τεμ.', quantity: 7, minQuantity: 15, location: 'Κεντρική αποθήκη', supplier: 'MopMaster Pro' },
  { name: 'Κοντάρι Αλουμινίου 140cm', description: 'Ενισχυμένο κοντάρι βαρέως τύπου με ιταλικό σπείρωμα.', category: 'Σκούπες & σφουγγαρίστρες', unit: 'τεμ.', quantity: 9, minQuantity: 8, location: 'Κεντρική αποθήκη', supplier: 'MopMaster Pro' },
  { name: 'Κουβάς 15L με Στίφτη', description: 'Επαγγελματικός κουβάς με εργονομικό στίφτη και ρόδες.', category: 'Σκούπες & σφουγγαρίστρες', unit: 'τεμ.', quantity: 4, minQuantity: 4, location: 'Φορτηγάκι 2', supplier: 'MopMaster Pro' },
  { name: 'Σκούπα Εσωτερικού Χώρου 40cm', description: 'Επαγγελματική σκούπα με μαλακή τρίχα για λεπτή σκόνη.', category: 'Σκούπες & σφουγγαρίστρες', unit: 'τεμ.', quantity: 2, minQuantity: 6, location: 'Φορτηγάκι 1', supplier: 'BrushCorp' },
  { name: 'Φαράσι Όρθιο με Κοντάρι', description: 'Αναδιπλούμενο φαράσι με λάστιχο επαφής.', category: 'Σκούπες & σφουγγαρίστρες', unit: 'τεμ.', quantity: 6, minQuantity: 5, location: 'Κεντρική αποθήκη', supplier: 'BrushCorp' },
  { name: 'Πανιά Μικροϊνών 40x40 (10 τμχ)', description: 'Σετ 10 τεμαχίων σε 4 χρώματα για αποφυγή επιμόλυνσης.', category: 'Αναλώσιμα', unit: 'πακέτο', quantity: 11, minQuantity: 25, location: 'Κεντρική αποθήκη', supplier: 'CleanPro Ελλάς' },
  { name: 'Σακούλες Βαρέως Τύπου 70x90', description: 'Μαύρες σακούλες αντοχής, ρολό 50 τεμαχίων για κάδους 70L.', category: 'Αναλώσιμα', unit: 'πακέτο', quantity: 6, minQuantity: 30, location: 'Κεντρική αποθήκη', supplier: 'PlastPack AE' },
  { name: 'Σακούλες Καλαθιών 45x50', description: 'Λευκές σακούλες για καλαθάκια γραφείων, ρολό 100 τεμαχίων.', category: 'Αναλώσιμα', unit: 'πακέτο', quantity: 35, minQuantity: 20, location: 'Κεντρική αποθήκη', supplier: 'PlastPack AE' },
  { name: 'Χαρτί Υγείας Maxi Roll (12 τμχ)', description: 'Επαγγελματικό ρολό υγείας 2φυλλο, κιβώτιο 12 ρολών των 400g.', category: 'Αναλώσιμα', unit: 'κιβώτιο', quantity: 2, minQuantity: 10, location: 'Κεντρική αποθήκη', supplier: 'PaperClean ABEE' },
  { name: 'Χειροπετσέτα Roll 800g (6 τμχ)', description: 'Επαγγελματικό ρολό κουζίνας/χεριών, κιβώτιο 6 τεμαχίων.', category: 'Αναλώσιμα', unit: 'κιβώτιο', quantity: 8, minQuantity: 8, location: 'Κεντρική αποθήκη', supplier: 'PaperClean ABEE' },
  { name: 'Ταμπλέτες Χλωρίου (300 τμχ)', description: 'Αναβράζουσες ταμπλέτες απολύμανσης κάδων και δαπέδων.', category: 'Αναλώσιμα', unit: 'πακέτο', quantity: 0, minQuantity: 5, location: 'Κεντρική αποθήκη', supplier: 'Χημικά Βορείου Ελλάδος' },
  { name: 'Σύρμα Inox (10 τμχ)', description: 'Ανοξείδωτα σφουγγαράκια σύρματος για επίμονους λεκέδες.', category: 'Αναλώσιμα', unit: 'πακέτο', quantity: 10, minQuantity: 8, location: 'Φορτηγάκι 1', supplier: 'CleanPro Ελλάς' },
  { name: 'Ηλεκτρική Σκούπα 30L', description: 'Επαγγελματική σκούπα υγρών-στερεών αναρρόφησης 1400W.', category: 'Εξοπλισμός', unit: 'τεμ.', quantity: 3, minQuantity: 2, location: 'Κεντρική αποθήκη', supplier: 'TechClean Equipment' },
  { name: 'Πινακίδα "Ολισθηρό Δάπεδο"', description: 'Κίτρινη προειδοποιητική πινακίδα διπλής όψεως.', category: 'Εξοπλισμός', unit: 'τεμ.', quantity: 11, minQuantity: 8, location: 'Κεντρική αποθήκη', supplier: 'SafetyFirst Pro' },
  { name: 'Ξύστρα Δαπέδου & Τζαμιών', description: 'Ξύστρα με 5 ανταλλακτικές ατσάλινες λεπίδες 10cm.', category: 'Εξοπλισμός', unit: 'τεμ.', quantity: 2, minQuantity: 5, location: 'Φορτηγάκι 2', supplier: 'CleanPro Ελλάς' }
];

async function runSeed() {
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
    console.log('ℹ️  Δεν βρέθηκε έγκυρο Firebase Project στο .env.');
    console.log('💡 Τα αρχικά 26 είδη φορτώνονται αυτόματα στην τοπική μνήμη (Local Demo Mode).');
    process.exit(0);
  }

  console.log('🚀 Εκκίνηση αρχικοποίησης ειδών στο Firebase Firestore...');
  const app = initializeApp(firebaseConfig);
  const db = getFirestore(app);
  const itemsCol = collection(db, 'items');

  for (const item of SEED_ITEMS) {
    await addDoc(itemsCol, {
      ...item,
      updatedAt: serverTimestamp(),
      updatedBy: 'seed-script'
    });
    console.log(`✅ Προστέθηκε: ${item.name} (${item.quantity} ${item.unit})`);
  }

  console.log(`\n🎉 Ολοκληρώθηκε επιτυχώς η εισαγωγή ${SEED_ITEMS.length} ειδών!`);
  process.exit(0);
}

runSeed().catch(err => {
  console.error('❌ Σφάλμα κατά το seed:', err);
  process.exit(1);
});
