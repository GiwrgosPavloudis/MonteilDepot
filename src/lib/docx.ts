/**
 * Εξαγωγή πινάκων από έγγραφο Word (.docx), χωρίς dependencies.
 *
 * Το .docx είναι αρχείο ZIP· διαβάζουμε μόνο το `word/document.xml`, το αποσυμπιέζουμε
 * με το ενσωματωμένο `DecompressionStream` του browser και παίρνουμε τις γραμμές των
 * πινάκων ως κελιά κειμένου. Αν το έγγραφο δεν έχει πίνακα, κάθε παράγραφος γίνεται
 * γραμμή και τα tabs χωρίζουν τα κελιά.
 */

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const SIG_END_OF_CENTRAL_DIR = 0x06054b50;
const SIG_CENTRAL_DIR_ENTRY = 0x02014b50;
const SIG_LOCAL_FILE_HEADER = 0x04034b50;

/** Όριο αποσυμπιεσμένου μεγέθους (προστασία από zip bomb). Ένα κανονικό document.xml είναι κάτω από λίγα MB. */
export const MAX_DOCX_XML_BYTES = 20 * 1024 * 1024;

const inflateRaw = async (data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> => {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_DOCX_XML_BYTES) {
      await reader.cancel();
      throw new Error('Το έγγραφο Word είναι πολύ μεγάλο μετά την αποσυμπίεση');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
};

/** Επιστρέφει τα αποσυμπιεσμένα bytes ενός αρχείου μέσα στο ZIP, ή null. */
const readZipEntry = async (buffer: ArrayBuffer, wanted: string): Promise<Uint8Array | null> => {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();

  // Το End of Central Directory είναι στο τέλος (μετά από προαιρετικό σχόλιο έως 64KB).
  let eocd = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 22 - 0xffff); i -= 1) {
    if (view.getUint32(i, true) === SIG_END_OF_CENTRAL_DIR) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;

  const entryCount = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);

  for (let n = 0; n < entryCount; n += 1) {
    if (view.getUint32(offset, true) !== SIG_CENTRAL_DIR_ENTRY) return null;

    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));

    if (name === wanted) {
      if (view.getUint32(localOffset, true) !== SIG_LOCAL_FILE_HEADER) return null;
      const dataStart =
        localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
      const data = bytes.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) {
        if (data.length > MAX_DOCX_XML_BYTES) throw new Error('Το έγγραφο Word είναι πολύ μεγάλο');
        return data;
      }
      if (method === 8) return inflateRaw(data);
      return null;
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }

  return null;
};

/** Το κείμενο ενός στοιχείου, με τα tabs ως `\t` και τις αλλαγές γραμμής ως κενό. */
const textOf = (element: Element): string => {
  let text = '';
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (child.namespaceURI !== W_NS) continue;
      if (child.localName === 't') text += child.textContent ?? '';
      else if (child.localName === 'tab') text += '\t';
      else if (child.localName === 'br' || child.localName === 'cr') text += ' ';
      else if (child.localName === 'p' && text) text += ' ';
      // Ένθετοι πίνακες μέσα σε κελί δεν αφορούν τη γραμμή.
      if (child.localName !== 'tbl') walk(child);
    }
  };
  walk(element);
  return text.replace(/[  ]+/g, ' ').trim();
};

const isNestedTable = (table: Element) => {
  for (let node = table.parentElement; node; node = node.parentElement) {
    if (node.namespaceURI === W_NS && node.localName === 'tbl') return true;
  }
  return false;
};

const directChildren = (element: Element, localName: string) =>
  Array.from(element.children).filter(
    (child) => child.namespaceURI === W_NS && child.localName === localName
  );

/**
 * Επιστρέφει τους πίνακες του εγγράφου (κάθε πίνακας: γραμμές → κελιά). Αν δεν
 * υπάρχει πίνακας, επιστρέφει έναν «πίνακα» από τις παραγράφους, χωρισμένες με tab.
 */
export const extractDocxTables = async (file: File): Promise<string[][][]> => {
  const xmlBytes = await readZipEntry(await file.arrayBuffer(), 'word/document.xml');
  if (!xmlBytes) {
    throw new Error('Not a .docx file');
  }

  const xml = new DOMParser().parseFromString(new TextDecoder().decode(xmlBytes), 'application/xml');
  if (xml.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Invalid document.xml');
  }

  const body = xml.getElementsByTagNameNS(W_NS, 'body')[0];
  if (!body) return [];

  const tables = Array.from(xml.getElementsByTagNameNS(W_NS, 'tbl'))
    // Μόνο πίνακες πρώτου επιπέδου (όχι πίνακες μέσα σε κελιά).
    .filter((table) => !isNestedTable(table))
    .map((table) =>
      directChildren(table, 'tr')
        .map((row) => directChildren(row, 'tc').map(textOf))
        .filter((cells) => cells.some((cell) => cell !== ''))
    )
    .filter((rows) => rows.length > 0);

  if (tables.length > 0) return tables;

  const paragraphs = directChildren(body, 'p')
    .map((paragraph) => textOf(paragraph).split('\t').map((cell) => cell.trim()))
    .filter((cells) => cells.some((cell) => cell !== ''));

  return paragraphs.length > 0 ? [paragraphs] : [];
};
