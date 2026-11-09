import type { MeasureMode } from '../types';
import { normalizeSearch } from './search.ts';

/**
 * Τρόπος μέτρησης είδους στις εργασίες. Υγρό: ml και ¾ ½ ¼ Άδειο. Τεμάχιο: «Τελείωσε;» Ναι/Όχι.
 * Εξοπλισμός: δεν εμφανίζεται στην καταχώρηση. Είδος χωρίς το πεδίο λογίζεται Υγρό, όπως και στα
 * firestore.rules. Το `inferMeasureMode` δίνει μόνο την αρχική τιμή, και τη διορθώνει ο Διαχειριστής.
 */
export const MEASURE_LABEL: Record<MeasureMode, string> = { liquid: 'Υγρό', piece: 'Τεμάχιο', equipment: 'Εξοπλισμός' };

export const parseMeasureMode = (value: unknown): MeasureMode =>
  value === 'piece' || value === 'equipment' ? value : 'liquid';

// Αρχές λέξεων, χωρίς τόνους: μετρούν μόνο στην αρχή κάθε λέξης, ώστε το «κάδων» ή το «παπουτσιών» να μην πιάνονται.
const EQUIPMENT_WORDS = [
  'καδο', 'κουβα', 'σκουπ', 'σφουγγαριστρ', 'κονταρι', 'σκαλα', 'καροτσι', 'βουρτσ', 'φιαλ', 'θηκ',
  'παπουτσια', 'γυαλια', 'στολη', 'ποδια', 'βρεχτη', 'μακτρο', 'ξυστρα', 'τηλεσκοπικ', 'δοσομετρητ',
  'μπαλαντεζα', 'πατακι', 'πινακιδα', 'φαρμακειο', 'ξεσκονιστηρι', 'πανι', 'λαβιδα', 'λαστιχ', 'φαρασι',
];
// Προηγούνται του υγρού: το μέγεθος ή η κατηγορία τους μπορεί να μοιάζει με υγρό.
const PIECE_WORDS = ['μαντηλ', 'ρολο', 'ρολα', 'ρολοι', 'αποσμητικ'];
const LIQUID_CATEGORY = ['υγρα', 'απορρυπαντ', 'απολυμαντ', 'καθαριστικ'];
const LIQUID_NAME = [
  'υγρο', 'υγρα', 'καθαριστικ', 'απολυμαντ', 'απορρυπαντ', 'χλωριν', 'αντισηπτικ', 'γυαλιστικ', 'αμμωνια',
  'οινοπνευμα', 'ξιδι', 'σαπουν', 'σαμπουαν', 'αρωματικ', 'ζελε', 'gel', 'κερι', 'αλατοκαθαρ', 'απολιπαντ',
  'αφαλατ', 'μαλακτικ', 'λιπαντικ', 'σπρει', 'spray',
];

const startsWithAny = (text: string, stems: string[]) =>
  text.split(/[^\p{L}\p{N}]+/u).some((word) => stems.some((stem) => word.startsWith(stem)));
const containsAny = (text: string, stems: string[]) => stems.some((stem) => text.includes(stem));

/** Ίδιος κανόνας για νέο είδος, εισαγωγή αρχείου και το εφάπαξ `set-measure-modes`. */
export const inferMeasureMode = (item: { name?: string; category?: string; packageSizeMl?: number }): MeasureMode => {
  const name = normalizeSearch(item.name ?? '');
  const category = normalizeSearch(item.category ?? '');
  if (startsWithAny(name, EQUIPMENT_WORDS)) return 'equipment';
  if (startsWithAny(name, PIECE_WORDS)) return 'piece';
  if ((item.packageSizeMl ?? 0) > 0 || containsAny(category, LIQUID_CATEGORY) || containsAny(name, LIQUID_NAME)) return 'liquid';
  return 'piece';
};
