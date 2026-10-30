import type { NewStockItem } from '../types';
import type { PdfRowData } from './pdf';

export interface ParsedImport {
  error: string | null;
  items: NewStockItem[];
  rows: number;
  skipped: number;
  warnings: string[];
  notes: string[];
}

type Field =
  | 'name'
  | 'description'
  | 'category'
  | 'unit'
  | 'quantity'
  | 'minQuantity'
  | 'location'
  | 'supplier';

const FIELD_ALIASES: Record<Field, string[]> = {
  name: ['ονομα', 'ονομασια', 'ειδος', 'προιον', 'name', 'product', 'item', 'itemname', 'title', 'περιγραφη', 'προϊον', 'ειδος'],
  description: ['περιγραφη', 'σχολια', 'σημειωσεις', 'description', 'notes', 'note', 'details'],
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
};

const EMPTY: ParsedImport = {
  error: null,
  items: [],
  rows: 0,
  skipped: 0,
  warnings: [],
  notes: [],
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
];

export const IMPORT_TEMPLATE_CSV = `\uFEFF${IMPORT_TEMPLATE_HEADERS.join(';')}\r\n`;

const normalizeKey = (value: string): string =>
  value
    .replace(/\(.*?\)/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ς/g, 'σ')
    .replace(/[^a-z0-9α-ω]/g, '');

const detectField = (header: string): Field | null => {
  const key = normalizeKey(header);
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
  if (cleaned.includes(',') && cleaned.includes('.')) {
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
  existing: Set<string>,
  warn: (message: string) => void
): NewStockItem | null => {
  const name = get('name').trim();
  if (!name) {
    warn('χωρίς όνομα — παραλείφθηκε');
    return null;
  }

  const key = name.toLowerCase();
  if (existing.has(key)) {
    warn(`«${name}» υπάρχει ήδη — παραλείφθηκε`);
    return null;
  }
  existing.add(key);

  const quantity = parseNumber(get('quantity'));
  if (quantity.invalid) warn(`μη έγκυρη ποσότητα «${get('quantity')}» — μπήκε 0`);

  const minQuantity = parseNumber(get('minQuantity'));
  if (minQuantity.invalid) warn(`μη έγκυρο ελάχιστο «${get('minQuantity')}» — μπήκε 0`);

  return {
    name,
    description: get('description').trim() || undefined,
    category: get('category').trim() || 'Άλλο',
    unit: get('unit').trim() || 'τεμ.',
    quantity: quantity.value,
    minQuantity: minQuantity.value,
    location: get('location').trim() || 'Κεντρική αποθήκη',
    supplier: get('supplier').trim() || undefined,
  };
};

const parseCsv = (text: string, existing: Set<string>): ParsedImport => {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim() !== '') || '';
  const table = parseDelimited(text, detectDelimiter(firstLine));

  if (table.length === 0) {
    return { ...EMPTY, error: 'Το αρχείο δεν έχει δεδομένα.' };
  }

  const mapping = new Map<Field, number>();
  table[0].forEach((header, index) => {
    const field = detectField(header);
    if (field && !mapping.has(field)) mapping.set(field, index);
  });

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

  const items: NewStockItem[] = [];
  const warnings: string[] = [];
  const notes: string[] = [];

  if (!mapping.has('category')) {
    notes.push('Δεν βρέθηκε στήλη «Κατηγορία» — τα είδη θα μπουν στο «Άλλο».');
  }
  if (!mapping.has('quantity')) {
    notes.push('Δεν βρέθηκε στήλη «Ποσότητα» — όλα θα εισαχθούν με 0.');
  }
  if (!mapping.has('unit')) {
    notes.push('Δεν βρέθηκε στήλη «Μονάδα» — θα χρησιμοποιηθεί «τεμ.».');
  }

  rows.forEach((row, index) => {
    const get = (field: Field) => {
      const column = mapping.get(field);
      return column === undefined ? '' : (row[column] ?? '');
    };

    const item = buildItem(get, existing, (message) => {
      if (warnings.length < 40) warnings.push(`Γραμμή ${index + 2}: ${message}`);
    });

    if (item) items.push(item);
  });

  return {
    error: null,
    items,
    rows: rows.length,
    skipped: rows.length - items.length,
    warnings,
    notes,
  };
};

const parseJson = (text: string, existing: Set<string>): ParsedImport => {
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

  const items: NewStockItem[] = [];
  const warnings: string[] = [];

  list.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      if (warnings.length < 40) warnings.push(`Εγγραφή ${index + 1}: μη έγκυρη εγγραφή`);
      return;
    }

    const values = new Map<Field, string>();
    Object.entries(entry as Record<string, unknown>).forEach(([key, value]) => {
      const field = detectField(key);
      if (field && !values.has(field) && value !== null && value !== undefined) {
        values.set(field, String(value));
      }
    });

    const get = (field: Field) => values.get(field) ?? '';
    const item = buildItem(get, existing, (message) => {
      if (warnings.length < 40) warnings.push(`Εγγραφή ${index + 1}: ${message}`);
    });

    if (item) items.push(item);
  });

  return {
    error: null,
    items,
    rows: list.length,
    skipped: list.length - items.length,
    warnings,
    notes: [],
  };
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

  const existing = new Set(
    Array.from(existingNames)
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean)
  );

  if (text.startsWith('[') || text.startsWith('{')) {
    return parseJson(text, existing);
  }

  return parseCsv(text, existing);
};

/** Ποια στήλη ενός κεφαλίδα (π.χ. «Όνομα») αντιπροσωπεύει το πεδίο του είδους. */
const fieldFromCell = (raw: string): Field | null => {
  const key = normalizeKey(raw);
  if (!key) return null;

  const matched = (Object.keys(FIELD_ALIASES) as Field[]).find((field) =>
    FIELD_ALIASES[field].includes(key)
  );
  return matched ?? null;
};

const findHeaderRow = (rows: PdfRowData[]): { row: PdfRowData; columns: { field: Field; start: number; end: number }[] } | null => {
  const headerIndex = rows.findIndex((row) => row.cells.some((cell) => fieldFromCell(cell.text) === 'name'));
  if (headerIndex < 0) return null;

  const row = rows[headerIndex];
  const columns: { field: Field; start: number; end: number }[] = [];

  for (let i = 0; i < row.cells.length; i += 1) {
    const cell = row.cells[i];
    const field = fieldFromCell(cell.text);
    if (!field) continue;

    const next = row.cells[i + 1];
    const end = next ? (cell.x + cell.width + next.x) / 2 : cell.x + cell.width + Math.max(cell.width, 10);
    columns.push({ field, start: cell.x, end });
  }

  if (columns.length < 2) return null;

  return { row, columns };
};

/**
 * Μετατρέπει τις εξαγωγές γραμμών ενός PDF σε προδιαγνωσμένα είδη, χρησιμοποιώντας
 * τον αντίστοιχο κεφαλίδα για αντιστοίχιση στηλών. Δεν εκτελεί εισαγωγές —
 * επιστρέφει προ-προεναισθημένα drafts για προεπισκόπηση.
 */
export const pdfRowsToParsedImport = (rows: PdfRowData[], existingNames: Iterable<string> = []): ParsedImport => {
  if (rows.length === 0) {
    return { ...EMPTY, error: 'Δεν βρέθηκε κείμενο στο αρχείο PDF.' };
  }

  const header = findHeaderRow(rows);
  if (!header) {
    return {
      ...EMPTY,
      error: 'Δεν βρέθηκε γραμμή κεφαλίδων στο PDF (Όνομα, Κατηγορία, Ποσότητα…).',
    };
  }

  const dataRows = rows.filter((_, index) => index !== rows.indexOf(header.row));
  const items: NewStockItem[] = [];
  const warnings: string[] = [];

  for (const row of dataRows) {
    const values = new Map<Field, string>();

    for (const column of header.columns) {
      const cell = row.cells.find(
        (candidate) => candidate.x + candidate.width / 2 >= column.start && candidate.x + candidate.width / 2 < column.end
      );
      const text = cell ? cell.text.trim() : '';
      if (text && !values.has(column.field)) {
        values.set(column.field, text);
      }
    }

    const get = (field: Field) => values.get(field) ?? '';
    const item = buildItem(get, new Set(Array.from(existingNames).map((n) => n.trim().toLowerCase()).filter(Boolean)), (message) => {
      if (warnings.length < 40) warnings.push(`Σελίδα ${row.page}: ${message}`);
    });

    if (item) items.push(item);
  }

  return {
    error: null,
    items,
    rows: dataRows.length,
    skipped: dataRows.length - items.length,
    warnings,
    notes: [],
  };
};

