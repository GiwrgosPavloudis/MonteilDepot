import type { NewStockItem } from '../types';
import type { PdfCell, PdfRowData } from './pdf';
import { inferMeasureMode } from './measure.ts';
import { normalizeSearch } from './search.ts';
import { inferKind } from './stockStatus.ts';

/** Είδος του αρχείου, με τιμή (χωρίς ΦΠΑ) που δεν γράφεται ποτέ στο έγγραφο του είδους. */
export interface ImportDraft extends NewStockItem {
  price?: number;
  /** Το μέγεθος βγήκε από κιλά, που μετρούν ως λίτρα. */
  sizeFromKg?: boolean;
}

/** Υπάρχον είδος με το ίδιο όνομα, που παίρνει την τιμή ή το μέγεθος του αρχείου. */
export interface ImportUpdate {
  key: string;
  name: string;
  price?: number;
  packageSizeMl?: number;
  sizeFromKg?: boolean;
}

/** Γραμμή του αρχείου που δεν έγινε είδος, και γιατί. */
export interface IgnoredRow {
  where: string;
  text: string;
  reason: string;
}

/** Είδος που εισάγεται, αλλά αξίζει να το δει ο χρήστης. */
export interface SuspectName {
  name: string;
  reason: string;
}

export interface ImportSection {
  title: string;
  items: number;
}

export interface ParsedImport {
  error: string | null;
  items: ImportDraft[];
  updates: ImportUpdate[];
  rows: number;
  skipped: number;
  warnings: string[];
  notes: string[];
  /** Πλήθος ειδών ανά ενότητα (κατηγορία), με τη σειρά του αρχείου. */
  sections: ImportSection[];
  ignored: IgnoredRow[];
  suspect: SuspectName[];
  /** Ονόματα που ενώθηκαν από πολλές γραμμές, αφού πέρασαν τον αυστηρό έλεγχο. Μόνο πληροφορία. */
  joined: JoinedName[];
}

export interface JoinedName {
  name: string;
  lines: number;
}

type Field =
  | 'name'
  | 'description'
  | 'category'
  | 'unit'
  | 'quantity'
  | 'minQuantity'
  | 'location'
  | 'supplier'
  | 'price'
  | 'vatPrice'
  | 'packageSize'
  | 'packaging';

const FIELD_ALIASES: Record<Field, string[]> = {
  name: ['ονομα', 'ονομασια', 'ειδος', 'προιον', 'υλικο', 'name', 'product', 'item', 'itemname', 'title', 'περιγραφη', 'προϊον', 'ειδος'],
  description: ['περιγραφη', 'σχολια', 'σημειωσεις', 'χρηση', 'description', 'notes', 'note', 'details', 'usage'],
  category: ['κατηγορια', 'ομαδα', 'category', 'group'],
  unit: ['μοναδα', 'μοναδαμετρησης', 'μετρηση', 'unit', 'uom', 'units'],
  quantity: ['ποσοτητα', 'αποθεμα', 'τεμαχια', 'quantity', 'qty', 'stock', 'onhand', 'τρεχον', 'στοκ', 'ποσότητα'],
  minQuantity: [
    'ελαχιστο',
    'ελαχιστοοριο',
    'οριο',
    'min',
    'minimum',
    'minquantity',
    'minqty',
    'reorder',
    'reorderpoint',
  ],
  location: ['τοποθεσια', 'θεση', 'αποθηκη', 'location', 'place', 'storage'],
  supplier: ['προμηθευτης', 'προμηθεια', 'supplier', 'vendor'],
  // Οι στήλες τιμής αναγνωρίζονται από το `moneyField`.
  price: [],
  vatPrice: [],
  packageSize: ['μεγεθος', 'περιεκτικοτητα', 'ογκος', 'size', 'volume', 'capacity'],
  packaging: ['συσκευασια', 'packaging', 'package'],
};

const EMPTY: ParsedImport = {
  error: null,
  items: [],
  updates: [],
  rows: 0,
  skipped: 0,
  warnings: [],
  notes: [],
  sections: [],
  ignored: [],
  suspect: [],
  joined: [],
};

const REASON = {
  noName: 'χωρίς όνομα',
  duplicate: 'υπάρχει ήδη',
  totals: 'γραμμή συνόλων',
  outside: 'εκτός πίνακα',
  spans: 'κείμενο εκτός στηλών',
  ambiguous: 'ασαφές σε ποιο είδος ανήκει',
};

// Μέγεθος συσκευασίας και μετά κι άλλο κείμενο: συχνά σημάδι ότι δύο είδη ενώθηκαν σε ένα όνομα.
const SIZE_THEN_TEXT = /\d(?:[.,]\d+)?\s*(?:ml|lt|l|kg|gr|g|λιτρα|λιτρο|κιλα|κιλο)(?![\p{L}\d]).*\p{L}/iu;

const looksJoined = (name: string) =>
  SIZE_THEN_TEXT.test(name.normalize('NFD').replace(/\p{M}/gu, ''));

/** Συμπληρώνει τα παράγωγα κάθε επιτυχούς ανάγνωσης: ενότητες και ύποπτα ονόματα. */
const withSummary = (result: ParsedImport): ParsedImport => {
  const counts = new Map<string, number>();
  result.items.forEach((item) => counts.set(item.category, (counts.get(item.category) ?? 0) + 1));
  const known = new Set(result.suspect.map((entry) => entry.name));
  return {
    ...result,
    sections: Array.from(counts, ([title, items]) => ({ title, items })),
    suspect: [
      ...result.suspect,
      ...result.items
        .filter((item) => !known.has(item.name) && looksJoined(item.name))
        .map((item) => ({ name: item.name, reason: 'μοιάζει με δύο ενωμένα είδη' })),
    ],
  };
};

export const IMPORT_TEMPLATE_HEADERS = [
  'Όνομα',
  'Κατηγορία',
  'Ποσότητα',
  'Ελάχιστο',
  'Μονάδα',
  'Τοποθεσία',
  'Προμηθευτής',
  'Περιγραφή',
  'Μέγεθος',
  'Τιμή (€)',
];

export const IMPORT_TEMPLATE_CSV = `\uFEFF${IMPORT_TEMPLATE_HEADERS.join(';')}\r\n`;

/**
 * \u03A0\u03C1\u03CC\u03C4\u03C5\u03C0\u03BF CSV\u00B7 \u03C7\u03C9\u03C1\u03AF\u03C2 \u03C3\u03C4\u03AE\u03BB\u03B7 \u00AB\u03A4\u03BF\u03C0\u03BF\u03B8\u03B5\u03C3\u03AF\u03B1\u00BB \u03CC\u03C3\u03BF \u03C5\u03C0\u03AC\u03C1\u03C7\u03B5\u03B9 \u03BC\u03AF\u03B1 \u03BC\u03CC\u03BD\u03BF \u03C4\u03BF\u03C0\u03BF\u03B8\u03B5\u03C3\u03AF\u03B1 (\u03C4\u03B1 \u03B5\u03AF\u03B4\u03B7 \u03C0\u03B1\u03AF\u03C1\u03BD\u03BF\u03C5\u03BD \u03C4\u03B7\u03BD
 * \u03C0\u03C1\u03BF\u03B5\u03C0\u03B9\u03BB\u03BF\u03B3\u03AE \u00AB\u039A\u03B5\u03BD\u03C4\u03C1\u03B9\u03BA\u03AE \u03B1\u03C0\u03BF\u03B8\u03AE\u03BA\u03B7\u00BB). \u0391\u03BD \u03C4\u03BF \u03B1\u03C1\u03C7\u03B5\u03AF\u03BF \u03AD\u03C7\u03B5\u03B9 \u03C3\u03C4\u03AE\u03BB\u03B7 \u03C4\u03BF\u03C0\u03BF\u03B8\u03B5\u03C3\u03AF\u03B1\u03C2, \u03B4\u03B9\u03B1\u03B2\u03AC\u03B6\u03B5\u03C4\u03B1\u03B9 \u03BA\u03B1\u03BD\u03BF\u03BD\u03B9\u03BA\u03AC.
 */
export const buildImportTemplateCsv = (includeLocation: boolean) =>
  `\uFEFF${IMPORT_TEMPLATE_HEADERS.filter((h) => includeLocation || h !== '\u03A4\u03BF\u03C0\u03BF\u03B8\u03B5\u03C3\u03AF\u03B1').join(';')}\r\n`;

const normalizeKey = (value: string): string =>
  value
    .replace(/\(.*?\)/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ς/g, 'σ')
    .replace(/[^a-z0-9α-ω]/g, '');

const normalizeWords = (value: string): string[] =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ς/g, 'σ')
    .split(/[^a-z0-9α-ω]+/)
    .filter(Boolean);

// Στήλες που δεν είναι πεδίο είδους, π.χ. «Κωδικός είδους» ή «Α/Α». Ελέγχονται πρώτες,
// ώστε το «είδους» να μη τις κάνει στήλη ονόματος.
const IGNORED_HEADER_WORDS = ['κωδικοσ', 'κωδ', 'code', 'sku', 'ref', 'barcode', 'ean', 'αα', 'aa'];

const isIgnoredHeader = (header: string): boolean =>
  IGNORED_HEADER_WORDS.includes(normalizeKey(header)) ||
  normalizeWords(header).some((word) => IGNORED_HEADER_WORDS.includes(word));

const PRICE_WORDS = ['τιμη', 'τιμεσ', 'τελικη', 'price', 'ευρω', 'euro', 'eur'];
// Αξία γραμμής ή σύνολο, όχι τιμή του είδους.
const NOT_PRICE_WORDS = ['αξια', 'συνολο', 'συνολικη', 'συνολικο', 'ποσο', 'εκπτωση', 'total', 'amount', 'discount'];
const VAT_WORDS = ['φπα', 'vat', 'τελικη', 'gross'];
const WITHOUT_VAT_WORDS = ['χωρισ', 'προ', 'εκτοσ', 'καθαρη', 'net', 'excl', 'without'];

/**
 * Στήλη χρημάτων: `price` (χωρίς ΦΠΑ), `vatPrice` (με ΦΠΑ, δεν αποθηκεύεται), null για αξία ή
 * σύνολο, undefined αν δεν είναι στήλη χρημάτων. Ελέγχεται πρώτη, γιατί η «Τιμή μονάδας» θα
 * έμοιαζε με τη στήλη «Μονάδα». Ψηφία σημαίνουν δεδομένα («2,40 €»), όχι κεφαλίδα.
 */
const moneyField = (header: string): 'price' | 'vatPrice' | null | undefined => {
  const words = normalizeWords(header);
  if (/\d/.test(header) || !(words.some((word) => PRICE_WORDS.includes(word)) || header.includes('€'))) return undefined;
  if (words.some((word) => NOT_PRICE_WORDS.includes(word))) return null;
  const withVat = words.some((word) => VAT_WORDS.includes(word)) && !words.some((word) => WITHOUT_VAT_WORDS.includes(word));
  return withVat ? 'vatPrice' : 'price';
};

const VAT_ONLY_WARNING =
  'Η μόνη στήλη τιμής φαίνεται να είναι με ΦΠΑ και δεν εισήχθη. Οι τιμές αποθηκεύονται πάντα χωρίς ΦΠΑ: χρησιμοποιήστε αρχείο με τιμή χωρίς ΦΠΑ.';

/**
 * Τιμή σε €: 2,40 / 2,40 € / 1.234,50 / 1,234.50 / 2.40. Το «1.200» είναι 1200, ενώ κόμμα μόνο του
 * είναι πάντα υποδιαστολή. Κενό ή μηδέν: χωρίς τιμή. Κείμενο («κατόπιν ζήτησης»): invalid.
 */
export const parsePrice = (raw: string): { value: number | undefined; invalid: boolean } => {
  const text = raw.replace(/\s|€|eur|ευρώ|ευρω/gi, '');
  if (!text) return { value: undefined, invalid: false };
  if (!/^\d[\d.,]*$/.test(text)) return { value: undefined, invalid: true };
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  let plain: string;
  if (comma >= 0 && dot >= 0) {
    plain = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (comma >= 0) {
    plain = text.replace(',', '.');
  } else {
    plain = /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, '') : text;
  }
  const value = Number(plain);
  if (!Number.isFinite(value) || value >= 1000000) return { value: undefined, invalid: true };
  return { value: value > 0 ? value : undefined, invalid: false };
};

const SIZE_TOKEN = /(?:(\d+)\s*[xχ×*]\s*)?(\d+(?:[.,]\d+)?)\s*(ml|lt|ltr|lit|l|λιτρα|λιτρο|λιτ|kg|kgr|κιλα|κιλο|gr|g|γρ)(?![\p{L}\d])/giu;
const KG_UNITS = ['kg', 'kgr', 'κιλα', 'κιλο'];
const LITER_UNITS = ['lt', 'ltr', 'lit', 'l', 'λιτρα', 'λιτρο', 'λιτ'];

const decimal = (value: string) => Number(/^\d{1,3}\.\d{3}$/.test(value) ? value.replace('.', '') : value.replace(',', '.'));

/**
 * Μέγεθος συσκευασίας σε ml μέσα σε κείμενο. Τα κιλά μετρούν ως λίτρα. Κενό αν δεν είναι σαφές:
 * πολλά διαφορετικά μεγέθη («1 L, 5 L») ή γραμμάρια. `mentioned`: υπήρχε ένδειξη μεγέθους.
 */
const sizeInText = (raw: string): { ml: number | undefined; fromKg: boolean; mentioned: boolean } => {
  const tokens = Array.from(raw.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().matchAll(SIZE_TOKEN));
  if (tokens.length === 0) return { ml: undefined, fromKg: false, mentioned: false };
  const sizes = tokens.map(([, packs, amount, unit]) => {
    if (!KG_UNITS.includes(unit) && !LITER_UNITS.includes(unit) && unit !== 'ml') return null;
    const ml = decimal(amount) * (unit === 'ml' ? 1 : 1000) * (packs ? Number(packs) : 1);
    return { ml: Math.round(ml), fromKg: KG_UNITS.includes(unit) };
  });
  const distinct = new Set(sizes.map((size) => size?.ml ?? null));
  const [first] = sizes;
  if (distinct.size !== 1 || !first || first.ml <= 0) return { ml: undefined, fromKg: false, mentioned: true };
  return { ml: first.ml, fromKg: first.fromKg, mentioned: true };
};

/** Πρώτα από τη στήλη και μετά από το όνομα. Στήλη με ασαφές μέγεθος: μένει κενό, δεν μαντεύουμε. */
export const extractPackageSizeMl = (column: string, name: string): { ml: number | undefined; fromKg: boolean } => {
  const fromColumn = sizeInText(column);
  if (fromColumn.mentioned) return fromColumn;
  return sizeInText(name);
};

const detectField = (header: string): Field | null => {
  const key = normalizeKey(header);
  if (!header.trim() || isIgnoredHeader(header)) return null;
  const money = moneyField(header);
  if (money !== undefined) return money;
  if (!key) return null;

  // 1. Exact match (case-insensitive via normalization)
  for (const field of Object.keys(FIELD_ALIASES) as Field[]) {
    const aliases = FIELD_ALIASES[field] as string[];
    if (aliases.includes(key)) return field;
  }

  // 2. Substring match: check if any normalized alias is a substring of the normalized key
  for (const field of Object.keys(FIELD_ALIASES) as Field[]) {
    const aliases = FIELD_ALIASES[field] as string[];
    for (const alias of aliases) {
      const normalizedAlias = normalizeKey(alias);
      if (normalizedAlias && key.includes(normalizedAlias)) return field;
    }
  }

  // 3. Word match: check if any single-word alias matches any word in the normalized key
  // (Normalization removes spaces, but we split on common separators just in case)
  const words = key.split(/(?:\s+|_+|-+)/);
  for (const word of words) {
    if (word.length === 0) continue;
    for (const field of Object.keys(FIELD_ALIASES) as Field[]) {
      const aliases = FIELD_ALIASES[field] as string[];
      if (aliases.includes(word)) return field;
    }
  }

  return null;
};

const detectDelimiter = (line: string): string => {
  const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
  let inQuotes = false;

  for (const char of line) {
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes && char in counts) {
      counts[char] += 1;
    }
  }

  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
};

const parseDelimited = (text: string, delimiter: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') {
      cell += char;
    }
  }

  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((value) => value.trim() !== ''));
};

const parseNumber = (raw: string): { value: number; invalid: boolean } => {
  const trimmed = raw.trim();
  if (!trimmed) return { value: 0, invalid: false };

  const cleaned = trimmed.replace(/[^\d.,-]/g, '');
  if (!cleaned) return { value: 0, invalid: true };

  let normalized = cleaned;
  if (/^-?\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(cleaned)) {
    // «1.200» (ελληνικά) ή «1,200» (αγγλικά): διαχωριστικό χιλιάδων, όχι δεκαδικά.
    normalized = cleaned.replace(/[.,]/g, '');
  } else if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized =
      cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
  } else {
    normalized = cleaned.replace(',', '.');
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return { value: 0, invalid: true };

  return { value: Math.max(0, Math.round(parsed)), invalid: false };
};

const buildItem = (
  get: (field: Field) => string,
  existing: ExistingNames,
  warn: (message: string) => void,
  skip: (text: string, reason: string) => void
): ImportDraft | null => {
  const name = get('name').trim();
  if (!name) {
    skip('', REASON.noName);
    return null;
  }

  const key = normalizeSearch(name);
  if (existing.seen.has(key)) {
    skip(name, REASON.duplicate);
    return null;
  }
  existing.seen.add(key);

  const category = get('category').trim() || 'Άλλο';
  const kind = inferKind(category);
  const price = parsePrice(get('price'));
  if (price.invalid) warn(`μη έγκυρη τιμή «${get('price').trim()}» — χωρίς τιμή`);
  const size = kind === 'consumable'
    ? extractPackageSizeMl([get('packageSize'), get('packaging')].join(' '), name)
    : { ml: undefined, fromKg: false };

  const matches = existing.counts.get(key) ?? 0;
  if (matches > 0) {
    const brings = price.value !== undefined || size.ml !== undefined;
    if (matches > 1 && brings) {
      existing.suspect.push({ name, reason: 'ταιριάζει με πολλά υπάρχοντα είδη — δεν πήρε τιμή' });
      skip(name, 'ταιριάζει με πολλά είδη');
    } else if (brings) {
      existing.updates.push({ key, name, price: price.value, packageSizeMl: size.ml, sizeFromKg: size.fromKg });
    } else {
      skip(name, REASON.duplicate);
    }
    return null;
  }

  const quantity = parseNumber(get('quantity'));
  if (quantity.invalid) warn(`μη έγκυρη ποσότητα «${get('quantity')}» — μπήκε 0`);

  const minQuantity = parseNumber(get('minQuantity'));
  if (minQuantity.invalid) warn(`μη έγκυρο ελάχιστο «${get('minQuantity')}» — μπήκε 0`);

  return {
    name,
    description: [get('description'), get('packaging')].map((text) => text.trim()).filter(Boolean).join(' · ') || undefined,
    category,
    // Η κατηγορία «Μηχανήματα» (π.χ. από τίτλο ενότητας PDF) κάνει το είδος μηχάνημα.
    kind,
    unit: get('unit').trim() || 'τεμ.',
    quantity: quantity.value,
    minQuantity: minQuantity.value,
    location: get('location').trim() || 'Κεντρική αποθήκη',
    supplier: get('supplier').trim() || undefined,
    packageSizeMl: size.ml,
    measureMode: kind === 'consumable' ? inferMeasureMode({ name, category, packageSizeMl: size.ml }) : undefined,
    price: price.value,
    sizeFromKg: size.ml !== undefined && size.fromKg ? true : undefined,
  };
};

const mapHeader = (header: string[]): Map<Field, number> => {
  const mapping = new Map<Field, number>();
  header.forEach((cell, index) => {
    const field = detectField(cell);
    if (field && !mapping.has(field)) mapping.set(field, index);
  });
  return mapping;
};

/**
 * Πίνακας με κεφαλίδες στην πρώτη γραμμή (CSV ή πίνακας Word) → είδη.
 * `rowLabel` δίνει το «Γραμμή 5» των προειδοποιήσεων για τη γραμμή δεδομένων `index`.
 */
const parseTable = (
  table: string[][],
  existing: ExistingNames,
  rowLabel: (index: number) => string
): ParsedImport => {
  if (table.length === 0) {
    return { ...EMPTY, error: 'Το αρχείο δεν έχει δεδομένα.' };
  }

  const mapping = mapHeader(table[0]);

  if (!mapping.has('name')) {
    return {
      ...EMPTY,
      error:
        'Δεν βρέθηκε στήλη με το όνομα του είδους. Η πρώτη γραμμή πρέπει να έχει κεφαλίδες, π.χ. «Όνομα;Κατηγορία;Ποσότητα».',
    };
  }

  const rows = table.slice(1);
  if (rows.length === 0) {
    return { ...EMPTY, error: 'Το αρχείο έχει μόνο κεφαλίδες, χωρίς είδη.' };
  }

  const items: ImportDraft[] = [];
  const warnings: string[] = mapping.has('vatPrice') && !mapping.has('price') ? [VAT_ONLY_WARNING] : [];
  const ignored: IgnoredRow[] = [];
  const notes = missingColumnNotes(mapping);

  rows.forEach((row, index) => {
    const get = (field: Field) => {
      const column = mapping.get(field);
      return column === undefined ? '' : (row[column] ?? '');
    };

    const item = buildItem(
      get,
      existing,
      (message) => {
        if (warnings.length < 40) warnings.push(`${rowLabel(index)}: ${message}`);
      },
      (text, reason) => ignored.push({ where: rowLabel(index), text: text || row.join(' ').trim(), reason })
    );

    if (item) items.push(item);
  });

  return withSummary({
    ...EMPTY,
    items,
    rows: rows.length,
    skipped: ignored.length,
    warnings,
    notes,
    ignored,
  });
};

const parseCsv = (text: string, existing: ExistingNames): ParsedImport => {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim() !== '') || '';
  const table = parseDelimited(text, detectDelimiter(firstLine));
  return parseTable(table, existing, (index) => `Γραμμή ${index + 2}`);
};

/** Τα είδη της αποθήκης (κανονικοποιημένα ονόματα) και ό,τι μαζεύεται καθώς διαβάζεται το αρχείο. */
interface ExistingNames {
  counts: Map<string, number>;
  seen: Set<string>;
  updates: ImportUpdate[];
  suspect: SuspectName[];
}

const toExisting = (names: Iterable<string>): ExistingNames => {
  const counts = new Map<string, number>();
  for (const name of names) {
    const key = normalizeSearch(name);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return { counts, seen: new Set(), updates: [], suspect: [] };
};

// Ο τίτλος του εγγράφου μπορεί να είναι μέσα στον πίνακα, πάνω από τις κεφαλίδες.
const HEADER_SEARCH_ROWS = 10;

/**
 * Πίνακες εγγράφου Word → είδη. Κάθε πίνακας με κεφαλίδα «Όνομα» (σε μία από τις
 * πρώτες γραμμές του) εισάγεται· οι υπόλοιποι αγνοούνται. Δεν υποθέτουμε σειρά στηλών.
 */
export const tablesToParsedImport = (
  tables: string[][][],
  existingNames: Iterable<string> = []
): ParsedImport => {
  if (tables.length === 0) {
    return { ...EMPTY, error: 'Δεν βρέθηκε κείμενο στο έγγραφο Word.' };
  }

  const existing = toExisting(existingNames);
  const results: ParsedImport[] = [];

  tables.forEach((table, tableIndex) => {
    const headerIndex = table
      .slice(0, HEADER_SEARCH_ROWS)
      .findIndex((row) => mapHeader(row).has('name'));
    if (headerIndex < 0) return;

    const prefix = tables.length > 1 ? `Πίνακας ${tableIndex + 1}, γραμμή` : 'Γραμμή';
    results.push(
      parseTable(table.slice(headerIndex), existing, (index) => `${prefix} ${headerIndex + index + 2}`)
    );
  });

  const usable = results.filter((result) => !result.error);
  if (usable.length === 0) {
    return {
      ...EMPTY,
      error:
        results[0]?.error ??
        'Δεν βρέθηκε πίνακας με κεφαλίδες στο έγγραφο Word (Όνομα, Κατηγορία, Ποσότητα…).',
    };
  }

  return withSummary({
    ...EMPTY,
    items: usable.flatMap((result) => result.items),
    updates: existing.updates,
    suspect: existing.suspect,
    rows: usable.reduce((sum, result) => sum + result.rows, 0),
    skipped: usable.reduce((sum, result) => sum + result.skipped, 0),
    warnings: usable.flatMap((result) => result.warnings).slice(0, 40),
    notes: Array.from(new Set(usable.flatMap((result) => result.notes))),
    ignored: usable.flatMap((result) => result.ignored),
  });
};

const parseJson = (text: string, existing: ExistingNames): ParsedImport => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ...EMPTY, error: 'Το αρχείο JSON δεν είναι έγκυρο.' };
  }

  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)
      ? (data as { items: unknown[] }).items
      : null;

  if (!list) {
    return { ...EMPTY, error: 'Το JSON πρέπει να είναι λίστα ειδών.' };
  }

  const items: ImportDraft[] = [];
  const warnings: string[] = [];
  const ignored: IgnoredRow[] = [];
  const found = new Set<Field>();

  list.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      ignored.push({ where: `Εγγραφή ${index + 1}`, text: String(entry), reason: 'μη έγκυρη εγγραφή' });
      return;
    }

    const values = new Map<Field, string>();
    Object.entries(entry as Record<string, unknown>).forEach(([key, value]) => {
      const field = detectField(key);
      if (field && !values.has(field) && value !== null && value !== undefined) {
        found.add(field);
        // Αριθμός JSON: η τελεία είναι πάντα υποδιαστολή, όχι χιλιάδες.
        values.set(field, field === 'price' && typeof value === 'number' ? String(value).replace('.', ',') : String(value));
      }
    });

    const get = (field: Field) => values.get(field) ?? '';
    const item = buildItem(
      get,
      existing,
      (message) => {
        if (warnings.length < 40) warnings.push(`Εγγραφή ${index + 1}: ${message}`);
      },
      (text, reason) => ignored.push({ where: `Εγγραφή ${index + 1}`, text, reason })
    );

    if (item) items.push(item);
  });

  return withSummary({
    ...EMPTY,
    items,
    updates: existing.updates,
    suspect: existing.suspect,
    rows: list.length,
    skipped: ignored.length,
    warnings: found.has('vatPrice') && !found.has('price') ? [VAT_ONLY_WARNING, ...warnings] : warnings,
    ignored,
  });
};

/**
 * Διαβάζει CSV ή JSON και επιστρέφει έτοιμα είδη. Τα ονόματα που υπάρχουν ήδη
 * στο απόθεμα παραλείπονται (εκτός αν δοθεί κενή λίστα, π.χ. σε αντικατάσταση).
 */
export const parseImport = (
  raw: string,
  existingNames: Iterable<string> = []
): ParsedImport => {
  const text = raw.replace(/^\uFEFF/, '').trim();

  if (!text) {
    return { ...EMPTY, error: 'Το αρχείο είναι κενό.' };
  }

  const existing = toExisting(existingNames);

  if (text.startsWith('[') || text.startsWith('{')) {
    return parseJson(text, existing);
  }

  const parsed = parseCsv(text, existing);
  return parsed.error ? parsed : withSummary({ ...parsed, suspect: existing.suspect, updates: existing.updates });
};

// ── PDF ────────────────────────────────────────────────────────────────────────
// Το pdf.js δίνει κομμάτια κειμένου με θέση, όχι πίνακα. Το έγγραφο χωρίζεται σε
// ενότητες: κάθε γραμμή κεφαλίδων ξεκινά πίνακα, κάθε τίτλος (μεγαλύτερη γραμματοσειρά)
// τον κλείνει και δίνει την κατηγορία του επόμενου. Μέσα στον πίνακα οι στήλες ορίζονται
// από τις θέσεις της κεφαλίδας και κάθε κομμάτι κειμένου πάει στη στήλη του.

// Λέξεις της ίδιας κεφαλίδας («ΚΩΔΙΚΟΣ / REF ΕΙΔΟΥΣ») απέχουν λιγότερο από αυτό.
const HEADER_WORD_GAP = 6;
// Κεφαλίδες σε δύο γραμμές («ΤΙΜΗ ΜΟΝ. / (€)») είναι λίγο πάνω ή κάτω από την κύρια γραμμή.
const HEADER_LINE_SPREAD = 7;
// Οι κεφαλίδες είναι σύντομες· ένα κελί με πολλές λέξεις είναι δεδομένα, όχι κεφαλίδα.
const MAX_HEADER_WORDS = 4;
// Πόσο αριστερότερα από τα ονόματα του πίνακα μπορεί να αρχίζει ένα όνομα.
const NAME_ALIGN_TOLERANCE = 6;
// Τίτλος ενότητας: γραμματοσειρά τουλάχιστον τόσο μεγαλύτερη από το κείμενο των πινάκων.
const HEADING_SIZE_RATIO = 1.25;
// Κείμενο κοντά στο πάνω/κάτω άκρο της σελίδας που επαναλαμβάνεται = κεφαλίδα/υποσέλιδο σελίδας.
const PAGE_EDGE = 30;

// Γραμμές συνόλων που μπορεί να βρίσκονται μέσα ή αμέσως κάτω από τον πίνακα.
const TOTAL_WORDS = ['συνολο', 'συνολα', 'υποσυνολο', 'πληρωτεο', 'total', 'subtotal', 'φπα', 'vat'];

const isTotalsText = (text: string) => normalizeWords(text).some((word) => TOTAL_WORDS.includes(word));

const isPageNumberText = (text: string) =>
  /(^| )(σελιδα|σελ|page) \d+/.test(normalizeWords(text).join(' '));

const rowText = (row: PdfRowData) => row.cells.map((cell) => cell.text).join(' ');

const missingColumnNotes = (fields: { has: (field: Field) => boolean }): string[] => {
  const notes: string[] = [];
  if (!fields.has('category')) {
    notes.push('Δεν βρέθηκε στήλη «Κατηγορία» — τα είδη θα μπουν στο «Άλλο».');
  }
  if (!fields.has('quantity')) {
    notes.push('Δεν βρέθηκε στήλη «Ποσότητα» — όλα θα εισαχθούν με 0.');
  }
  if (!fields.has('unit')) {
    notes.push('Δεν βρέθηκε στήλη «Μονάδα» — θα χρησιμοποιηθεί «τεμ.».');
  }
  return notes;
};

const mergePhrases = (cells: PdfCell[]): PdfCell[] => {
  const phrases: PdfCell[] = [];
  for (const cell of [...cells].sort((a, b) => a.x - b.x)) {
    const last = phrases[phrases.length - 1];
    if (last && cell.x - (last.x + last.width) < HEADER_WORD_GAP) {
      phrases[phrases.length - 1] = {
        text: `${last.text} ${cell.text}`,
        x: last.x,
        width: Math.max(last.x + last.width, cell.x + cell.width) - last.x,
        size: Math.max(last.size ?? 0, cell.size ?? 0),
      };
    } else {
      phrases.push({ ...cell });
    }
  }
  return phrases;
};

/** Πεδίο κεφαλίδας: ακριβές όνομα ή μία από τις λέξεις της («Περιγραφή ζητούμενου υλικού»). */
const pdfHeaderField = (text: string): { field: Field; exact: boolean } | null => {
  const words = normalizeWords(text);
  if (words.length === 0 || words.length > MAX_HEADER_WORDS || isIgnoredHeader(text)) return null;
  const fields = Object.keys(FIELD_ALIASES) as Field[];
  const money = moneyField(text);
  if (money !== undefined) return money ? { field: money, exact: true } : null;
  // Κανονικοποιημένα όπως η κεφαλίδα: το «είδος» γράφεται εκεί «ειδοσ».
  const isAlias = (field: Field, value: string) => FIELD_ALIASES[field].some((alias) => normalizeKey(alias) === value);
  const key = normalizeKey(text);
  const exact = fields.find((field) => isAlias(field, key));
  if (exact) return { field: exact, exact: true };
  for (const word of words) {
    const match = fields.find((field) => isAlias(field, word));
    if (match) return { field: match, exact: false };
  }
  return null;
};

interface PdfColumn {
  field: Field | null;
  left: number;
  right: number;
  /** Πού αρχίζει η κεφαλίδα της στήλης. */
  start: number;
}

/**
 * Οι στήλες μιας κεφαλίδας, ή null αν τα κελιά δεν είναι κεφαλίδα. Χρειάζεται στήλη
 * ονόματος και μία ακόμη αναγνωρισμένη — ή ακριβές «Προϊόν»/«Όνομα» δίπλα σε άλλες στήλες.
 * Πολλές στήλες περιγραφής επιτρέπονται («Χρήση», «Συσκευασία») και ενώνονται.
 */
const headerColumns = (cells: PdfCell[]): PdfColumn[] | null => {
  const phrases = mergePhrases(cells);
  const seen = new Set<Field>();
  let exactName = false;

  const columns = phrases.map((phrase, index) => {
    const prev = phrases[index - 1];
    const next = phrases[index + 1];
    const match = pdfHeaderField(phrase.text);
    let field = match?.field ?? null;
    if (field && field !== 'description' && seen.has(field)) field = null;
    if (field) seen.add(field);
    if (field === 'name' && match?.exact) exactName = true;
    // Τα όρια είναι στη μέση του κενού ανάμεσα στις κεφαλίδες, ώστε να χωράνε και
    // τιμές στοιχισμένες δεξιά ή στο κέντρο.
    return {
      field,
      left: prev ? (prev.x + prev.width + phrase.x) / 2 : -Infinity,
      right: next ? (phrase.x + phrase.width + next.x) / 2 : Infinity,
      start: phrase.x,
    };
  });

  const valid = seen.has('name') && (seen.size >= 2 || (exactName && phrases.length >= 2));
  return valid ? columns : null;
};

/** Οι γραμμές που ανήκουν στην κεφαλίδα: η ίδια και όσες απέχουν λίγο κάθετα. */
const headerRowIndexes = (rows: PdfRowData[], headerIndex: number): number[] => {
  const header = rows[headerIndex];
  return rows.flatMap((row, index) =>
    row.page === header.page && Math.abs(row.y - header.y) <= HEADER_LINE_SPREAD ? [index] : []
  );
};

/** Αρίθμηση σελίδων, και κείμενο που επαναλαμβάνεται στις άκρες πολλών σελίδων. */
const pageFurniture = (rows: PdfRowData[]): Set<number> => {
  const edges = new Map<number, { top: number; bottom: number }>();
  for (const row of rows) {
    const edge = edges.get(row.page) ?? { top: -Infinity, bottom: Infinity };
    edges.set(row.page, { top: Math.max(edge.top, row.y), bottom: Math.min(edge.bottom, row.y) });
  }
  const atEdge = (row: PdfRowData) => {
    const edge = edges.get(row.page);
    return Boolean(edge && (row.y >= edge.top - PAGE_EDGE || row.y <= edge.bottom + PAGE_EDGE));
  };
  // Τα ψηφία δεν μετράνε, ώστε «Σελίδα 1» και «Σελίδα 2» να θεωρούνται ίδιο κείμενο.
  const keyOf = (row: PdfRowData) =>
    normalizeWords(rowText(row))
      .filter((word) => !/^\d+$/.test(word))
      .join(' ');

  // Κεφαλίδες πινάκων επαναλαμβάνονται συχνά στην κορυφή κάθε σελίδας· δεν είναι υποσέλιδα.
  const isRepeatable = (row: PdfRowData) => atEdge(row) && !headerColumns(row.cells);

  const pagesByKey = new Map<string, Set<number>>();
  rows.forEach((row) => {
    if (!isRepeatable(row)) return;
    const pages = pagesByKey.get(keyOf(row)) ?? new Set<number>();
    pages.add(row.page);
    pagesByKey.set(keyOf(row), pages);
  });

  return new Set(
    rows.flatMap((row, index) =>
      isPageNumberText(rowText(row)) ||
      (isRepeatable(row) && (pagesByKey.get(keyOf(row))?.size ?? 0) >= 2)
        ? [index]
        : []
    )
  );
};

/** Κείμενο τίτλου ως κατηγορία: χωρίς αρίθμηση («1. Υγρά…» → «Υγρά…»). */
const headingCategory = (row: PdfRowData): string => {
  const text = mergePhrases(row.cells)[0]?.text.replace(/^\s*\d+[.)]?\s+/, '').trim() ?? '';
  return text.length >= 2 && text.length <= 60 ? text : '';
};

interface PdfPart {
  y: number;
  text: string;
}

interface PdfRecord {
  page: number;
  /** Κείμενο ανά στήλη (δείκτης στο `columns` της ενότητας). */
  parts: Map<number, PdfPart[]>;
  /** Ψηλότερη και χαμηλότερη γραμμή (το y μεγαλώνει προς τα πάνω). */
  top: number;
  bottom: number;
  text: string;
  /** Κείμενο σε στήλη που δεν είναι πεδίο είδους (Α/Α, κωδικός, αξία). */
  unmapped: boolean;
  /** Κελί που περνά πάνω από ολόκληρη διπλανή στήλη: υποσημείωση, όχι κελί πίνακα. */
  spans: boolean;
  /** Πόσες γραμμές του PDF έδωσαν το όνομα. */
  nameLines: number;
  /** Πού αρχίζει το κείμενο του ονόματος, ή null αν η γραμμή δεν έχει όνομα. */
  nameLeft: number | null;
}

interface PdfSegment {
  columns: PdfColumn[];
  category: string;
  records: PdfRecord[];
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const toRecord = (row: PdfRowData, columns: PdfColumn[]): PdfRecord | null => {
  const parts = new Map<number, PdfPart[]>();
  let unmapped = false;
  let spans = false;
  let nameLeft: number | null = null;
  for (const cell of row.cells) {
    const text = cell.text.trim();
    if (!text) continue;
    const center = cell.x + cell.width / 2;
    const index = columns.findIndex((column) => center >= column.left && center < column.right);
    if (index < 0) continue;
    const owner = columns.findIndex((column) => cell.x >= column.left && cell.x < column.right);
    const afterNext = columns[Math.max(owner, 0) + 2];
    if (afterNext && cell.x + cell.width > afterNext.start) spans = true;
    if (columns[index].field === 'name') nameLeft = Math.min(nameLeft ?? cell.x, cell.x);
    if (columns[index].field) parts.set(index, [...(parts.get(index) ?? []), { y: row.y, text }]);
    else unmapped = true;
  }
  if (parts.size === 0 && !unmapped) return null;
  const nameLines = columns.some((column, index) => column.field === 'name' && parts.has(index)) ? 1 : 0;
  return { page: row.page, parts, top: row.y, bottom: row.y, text: rowText(row).trim(), unmapped, spans, nameLines, nameLeft };
};

/** Το όνομα αφήνει κάτι ανοιχτό: παρένθεση χωρίς κλείσιμο, ή παύλα, ενωτικό, κόμμα στο τέλος. */
const leavesOpen = (name: string) => {
  const text = name.trimEnd();
  return /[-‐–—,]$/.test(text) || text.split('(').length > text.split(')').length;
};

const mergeInto = (target: PdfRecord, source: PdfRecord) => {
  source.parts.forEach((parts, index) => {
    target.parts.set(index, [...(target.parts.get(index) ?? []), ...parts]);
  });
  target.top = Math.max(target.top, source.top);
  target.bottom = Math.min(target.bottom, source.bottom);
  target.unmapped = target.unmapped || source.unmapped;
  target.nameLines += source.nameLines;
  if (source.nameLeft !== null) target.nameLeft = Math.min(target.nameLeft ?? source.nameLeft, source.nameLeft);
  target.text = source.top > target.bottom ? `${source.text} ${target.text}` : `${target.text} ${source.text}`;
};

/**
 * Γραμμές PDF → είδη. Μέσα σε πίνακα, κάθε γραμμή με κείμενο στη στήλη ονόματος είναι είδος,
 * ακόμη κι αν οι άλλες στήλες είναι κενές. Δύο γραμμές ενώνονται μόνο αν απέχουν το πολύ μία
 * γραμμή κειμένου και σαφώς λιγότερο από την τυπική απόσταση του πίνακα, και ποτέ δύο γραμμές
 * που έχουν και οι δύο δεδομένα. Ό,τι δεν γίνεται είδος μπαίνει στα `ignored`, με τον λόγο του.
 * Δεν υποθέτουμε σειρά στηλών.
 */
export const pdfRowsToParsedImport = (rows: PdfRowData[], existingNames: Iterable<string> = []): ParsedImport => {
  if (rows.length === 0) {
    return { ...EMPTY, error: 'Δεν βρέθηκε κείμενο στο αρχείο PDF.' };
  }

  const skip = pageFurniture(rows);

  // 1. Κεφαλίδες πινάκων (μαζί με τις γραμμές τους, για κεφαλίδες σε δύο γραμμές).
  const headerAt = new Map<number, PdfColumn[]>();
  const headerLines = new Set<number>();
  rows.forEach((row, index) => {
    if (skip.has(index) || headerLines.has(index) || !headerColumns(row.cells)) return;
    const lines = headerRowIndexes(rows, index).filter((line) => !skip.has(line));
    lines.forEach((line) => headerLines.add(line));
    const columns = headerColumns(lines.flatMap((line) => rows[line].cells)) ?? headerColumns(row.cells);
    if (columns) headerAt.set(index, columns);
  });

  if (headerAt.size === 0) {
    return {
      ...EMPTY,
      error:
        'Δεν βρέθηκε πίνακας με κεφαλίδες στο PDF. Χρειάζεται στήλη ονόματος (π.χ. «Όνομα», «Είδος», «Προϊόν», «Περιγραφή») και τουλάχιστον μία ακόμη στήλη.',
    };
  }

  // 2. Μέγεθος κειμένου πινάκων, για να ξεχωρίζουν οι τίτλοι ενοτήτων.
  const sizes = rows.flatMap((row) => row.cells.map((cell) => cell.size ?? 0)).filter((size) => size > 0);
  const bodySize = sizes.length > 0 ? median(sizes) : 0;
  const lineHeight = bodySize > 0 ? bodySize * 1.3 : 12;
  const isHeading = (row: PdfRowData) =>
    bodySize > 0 &&
    Math.max(...row.cells.map((cell) => cell.size ?? 0)) >= bodySize * HEADING_SIZE_RATIO &&
    mergePhrases(row.cells).length <= 2 &&
    rowText(row).length <= 100;

  // 3. Ενότητες: από κάθε κεφαλίδα μέχρι τον επόμενο τίτλο ή την επόμενη κεφαλίδα.
  //    Ένας πίνακας συνεχίζει στην επόμενη σελίδα αν δεν μπει τίτλος ενδιάμεσα.
  const segments: PdfSegment[] = [];
  let current: PdfSegment | null = null;
  let lastHeading: { index: number; category: string } | null = null;
  let previous = -1;
  let outsideTables = 0;

  rows.forEach((row, index) => {
    if (skip.has(index)) return;
    const columns = headerAt.get(index);
    if (columns) {
      // Τίτλος ακριβώς πάνω από τον πίνακα = κατηγορία των ειδών του.
      const category = lastHeading && lastHeading.index === previous ? lastHeading.category : '';
      current = { columns, category, records: [] };
      segments.push(current);
      return;
    }
    if (headerLines.has(index)) return;

    if (isHeading(row)) {
      current = null;
      lastHeading = { index, category: headingCategory(row) };
    } else if (current) {
      const record = toRecord(row, current.columns);
      if (record) current.records.push(record);
    } else {
      outsideTables += 1;
    }
    previous = index;
  });

  // 4. Κάθε ενότητα → είδη.
  const items: ImportDraft[] = [];
  const warnings: string[] = [];
  const ignored: IgnoredRow[] = [];
  const suspect: SuspectName[] = [];
  const joined: JoinedName[] = [];
  const presentFields = new Set<Field>();
  let total = 0;
  // Ένα σύνολο για όλο το αρχείο, ώστε να πιάνονται και τα διπλά ονόματα μέσα στο ίδιο PDF.
  const existing = toExisting(existingNames);

  for (const segment of segments) {
    const { columns } = segment;
    const itemsBefore = items.length;
    const updatesBefore = existing.updates.length;
    const has = (record: PdfRecord, field: Field) =>
      columns.some((column, index) => column.field === field && record.parts.has(index));
    const textOf = (record: PdfRecord, field: Field) =>
      columns
        .flatMap((column, index) => {
          const parts = column.field === field ? record.parts.get(index) : undefined;
          return parts ? [[...parts].sort((a, b) => b.y - a.y).map((part) => part.text).join(' ')] : [];
        })
        .join(' · ');
    const hasData = (record: PdfRecord) =>
      record.unmapped ||
      columns.some((column, index) => column.field && column.field !== 'name' && record.parts.has(index));
    // full: όνομα και δεδομένα. name: μόνο όνομα. data: δεδομένα χωρίς όνομα.
    const kindOf = (record: PdfRecord) => (!has(record, 'name') ? 'data' : hasData(record) ? 'full' : 'name');
    const ignoredBefore = ignored.length;
    const ignore = (record: PdfRecord, reason: string) =>
      ignored.push({ where: `Σελίδα ${record.page}`, text: record.text, reason });
    // Χάνεται ως γραμμή, αλλά θέλει και την προσοχή του χρήστη.
    const ambiguous = (record: PdfRecord) => {
      ignore(record, REASON.ambiguous);
      suspect.push({ name: record.text, reason: REASON.ambiguous });
    };

    columns.forEach((column) => column.field && presentFields.add(column.field));
    if (segment.category) presentFields.add('category');

    // α. Σύνολα και υποσημειώσεις. Μετά από γραμμή συνόλων, στην ίδια σελίδα, ο πίνακας
    //    συνεχίζει μόνο με πλήρη γραμμή (υποσύνολο ανάμεσα σε ομάδες ειδών).
    const lines: PdfRecord[] = [];
    let totalsOnPage = -1;
    for (const record of segment.records) {
      if (isTotalsText(record.text)) {
        ignore(record, REASON.totals);
        totalsOnPage = record.page;
      } else if (record.spans) {
        ignore(record, REASON.spans);
      } else if (totalsOnPage === record.page && kindOf(record) !== 'full') {
        ignore(record, REASON.outside);
      } else {
        totalsOnPage = -1;
        lines.push(record);
      }
    }

    // Γραμμή μόνο με όνομα που αρχίζει αριστερότερα από τα ονόματα του πίνακα δεν ανήκει στη
    // στήλη τους: είναι κείμενο κάτω από τον πίνακα (π.χ. «ΟΔΗΓΙΕΣ ΠΑΡΑΔΟΣΗΣ:»).
    const nameEdge = Math.min(
      ...lines.flatMap((line) => (kindOf(line) === 'full' && line.nameLeft !== null ? [line.nameLeft] : []))
    );
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index];
      // Χωρίς γραμμή που να έχει όνομα και δεδομένα μαζί (Infinity) δεν υπάρχει μέτρο σύγκρισης.
      const misaligned = Number.isFinite(nameEdge) && line.nameLeft !== null && line.nameLeft < nameEdge - NAME_ALIGN_TOLERANCE;
      if (kindOf(line) === 'name' && misaligned) {
        ignore(line, REASON.outside);
        lines.splice(index, 1);
      }
    }

    // β. Τυπική απόσταση του πίνακα, από τις γραμμές που έχουν δεδομένα. Χωρίς αυτή δεν ενώνεται
    //    τίποτα. Δύο γραμμές είναι «κοντά» μόνο αν απέχουν το πολύ μία γραμμή κειμένου και σαφώς
    //    λιγότερο από την τυπική απόσταση: έτσι δύο είδη πυκνού πίνακα δεν ενώνονται ποτέ.
    const dataLines = lines.filter((line) => kindOf(line) !== 'name');
    const pitches = dataLines
      .slice(1)
      .map((line, index) => (line.page === dataLines[index].page ? dataLines[index].top - line.top : 0))
      .filter((pitch) => pitch > 0);
    const rowGap = pitches.length > 0 ? median(pitches) : null;
    const gap = (upper: PdfRecord, lower: PdfRecord) =>
      upper.page === lower.page ? upper.bottom - lower.top : Infinity;
    const close = (upper: PdfRecord | undefined, lower: PdfRecord | undefined) =>
      Boolean(
        upper && lower && rowGap !== null && gap(upper, lower) <= lineHeight * 1.15 && gap(upper, lower) < rowGap * 0.75
      );
    /** Ο σαφώς πιο κοντινός από δύο γείτονες, ή null αν απέχουν περίπου το ίδιο. */
    const nearer = (above: PdfRecord, line: PdfRecord, below: PdfRecord) => {
      const up = gap(above, line);
      const down = gap(line, below);
      if (up < down * 0.6) return above;
      return down < up * 0.6 ? below : null;
    };

    // Συνέχεια κελιών: η δεύτερη γραμμή συνεχίζει τα ίδια κελιά της από πάνω, χωρίς Α/Α, κωδικό ή
    // αριθμούς, και φαίνεται από το ίδιο το κείμενο ότι δεν είναι νέο είδος.
    const continuesCells = (upper: PdfRecord, lower: PdfRecord) =>
      close(upper, lower) &&
      !lower.unmapped &&
      !/\d/.test(lower.text) &&
      Array.from(lower.parts.keys()).every((index) => upper.parts.has(index)) &&
      (/^\p{Ll}/u.test(textOf(lower, 'name')) || leavesOpen(textOf(upper, 'name')));

    // γ. Όνομα σε πολλές συνεχόμενες γραμμές.
    const units: PdfRecord[] = [];
    for (const line of lines) {
      const previousUnit = units[units.length - 1];
      const bothName = previousUnit && kindOf(previousUnit) === 'name' && kindOf(line) === 'name';
      const bothFull = previousUnit && kindOf(previousUnit) === 'full' && kindOf(line) === 'full';
      if ((bothName && close(previousUnit, line)) || (bothFull && continuesCells(previousUnit, line))) {
        mergeInto(previousUnit, line);
      } else {
        units.push(line);
      }
    }

    // δ. Δεδομένα χωρίς όνομα: το όνομα είναι σε διπλανές γραμμές (στοίχιση στο κέντρο του κελιού)
    //    ή είναι δεύτερη γραμμή κάποιου κελιού του είδους από πάνω ή από κάτω.
    for (let index = 0; index < units.length; ) {
      const unit = units[index];
      if (kindOf(unit) !== 'data') {
        index += 1;
        continue;
      }
      const above = units[index - 1] as PdfRecord | undefined;
      const below = units[index + 1] as PdfRecord | undefined;
      const nameAbove = above && kindOf(above) === 'name' && close(above, unit);
      const nameBelow = below && kindOf(below) === 'name' && close(unit, below);
      if (nameAbove || nameBelow) {
        if (nameBelow) {
          mergeInto(unit, below);
          units.splice(index + 1, 1);
        }
        if (nameAbove) {
          mergeInto(unit, above);
          units.splice(index - 1, 1);
          index -= 1;
        }
        index += 1;
        continue;
      }
      const up = above && kindOf(above) === 'full' && close(above, unit) ? above : null;
      const down = below && kindOf(below) === 'full' && close(unit, below) ? below : null;
      const target = up && down ? nearer(up, unit, down) : (up ?? down);
      if (target) mergeInto(target, unit);
      else if (up && down) ambiguous(unit);
      else ignore(unit, REASON.noName);
      units.splice(index, 1);
    }

    // ε. Γραμμή μόνο με όνομα: συνέχεια του είδους από πάνω ή από κάτω, αλλιώς είδος μόνη της.
    for (let index = 0; index < units.length; ) {
      const unit = units[index];
      const above = units[index - 1] as PdfRecord | undefined;
      const below = units[index + 1] as PdfRecord | undefined;
      const up = above && kindOf(above) === 'full' && close(above, unit) ? above : null;
      const down = below && kindOf(below) === 'full' && close(unit, below) ? below : null;
      if (kindOf(unit) !== 'name' || (!up && !down)) {
        index += 1;
        continue;
      }
      const target = up && down ? nearer(up, unit, down) : (up ?? down);
      if (target) mergeInto(target, unit);
      else ambiguous(unit);
      units.splice(index, 1);
    }

    // στ. Ό,τι απέχει πολύ από την προηγούμενη γραμμή δεν ανήκει πια στον πίνακα.
    const tableDistance = Math.max((rowGap ?? lineHeight * 2) * 2.25, lineHeight * 3);
    const kept: PdfRecord[] = [];
    for (const unit of units) {
      const last = kept[kept.length - 1];
      if (last && gap(last, unit) !== Infinity && gap(last, unit) > tableDistance) ignore(unit, REASON.outside);
      else kept.push(unit);
    }

    let lastItem: { record: PdfRecord; name: string } | null = null;
    for (const record of kept) {
      const where = `Σελίδα ${record.page}`;
      const get = (field: Field) => {
        const value = textOf(record, field);
        return field === 'category' && !value ? segment.category : value;
      };
      const item = buildItem(
        get,
        existing,
        (message) => {
          if (warnings.length < 40) warnings.push(`${where}: ${message}`);
        },
        (text, reason) => ignored.push({ where, text: text || record.text, reason })
      );
      if (item) {
        items.push(item);
        if (record.nameLines > 1) joined.push({ name: item.name, lines: record.nameLines });
        // Δύο γραμμές με δεδομένα δεν ενώνονται ποτέ· αν όμως απέχουν όσο μια συνέχεια, το βλέπει ο χρήστης.
        if (lastItem && kindOf(lastItem.record) === 'full' && kindOf(record) === 'full' && close(lastItem.record, record)) {
          suspect.push({ name: item.name, reason: `ίσως συνέχεια του «${lastItem.name}»` });
        }
        lastItem = { record, name: item.name };
      }
    }

    total += ignored.length - ignoredBefore + items.length - itemsBefore + existing.updates.length - updatesBefore;
  }

  const notes = missingColumnNotes(presentFields);
  if (outsideTables > 0) {
    notes.push(
      outsideTables === 1
        ? 'Αγνοήθηκε 1 γραμμή κειμένου εκτός πινάκων (π.χ. στοιχεία εταιρείας, οδηγίες).'
        : `Αγνοήθηκαν ${outsideTables} γραμμές κειμένου εκτός πινάκων (π.χ. στοιχεία εταιρείας, οδηγίες).`
    );
  }

  return withSummary({
    ...EMPTY,
    items,
    updates: existing.updates,
    rows: total,
    skipped: ignored.length,
    warnings: presentFields.has('vatPrice') && !presentFields.has('price') ? [VAT_ONLY_WARNING, ...warnings] : warnings,
    notes,
    ignored,
    suspect: [...existing.suspect, ...suspect],
    joined,
  });
};
