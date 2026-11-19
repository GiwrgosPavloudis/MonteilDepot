import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Download, FileUp, Upload, X } from 'lucide-react';
import type { PdfRowData } from '../lib/pdf';

import { useStock } from '../context/StockContext';
import { extractDocxTables } from '../lib/docx';
import {
  buildImportTemplateCsv,
  parseImport,
  pdfRowsToParsedImport,
  tablesToParsedImport,
} from '../lib/importFile';
import { extractPdfRows } from '../lib/pdf';
import { formatAmount, formatCost } from '../lib/consumption';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Το περιεχόμενο του αρχείου, όπως το διάβασε ο αντίστοιχος reader. */
type ImportSource =
  | { kind: 'text'; text: string }
  | { kind: 'pdf'; rows: PdfRowData[] }
  | { kind: 'docx'; tables: string[][][] };

const SOURCE_LABEL: Record<ImportSource['kind'], string> = {
  text: '',
  pdf: 'PDF · ',
  docx: 'Word · ',
};

/** Όριο μεγέθους αρχείου εισαγωγής (PDF, Word, CSV, JSON). */
const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

const isPdfFile = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

const isDocxFile = (file: File) =>
  file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
  /\.docx$/i.test(file.name);

const isLegacyDocFile = (file: File) => file.type === 'application/msword' || /\.doc$/i.test(file.name);

export const ImportModal: React.FC<ImportModalProps> = ({ isOpen, onClose }) => {
  const { items, importItems, showLocations } = useStock();

  const [source, setSource] = useState<ImportSource | null>(null);
  const [fileName, setFileName] = useState('');
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [dragging, setDragging] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [fileError, setFileError] = useState('');
  // Διορθώσεις μεγέθους (ml) ανά είδος· κενό σημαίνει χωρίς μέγεθος.
  const [sizeEdits, setSizeEdits] = useState<Record<string, string>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => {
    if (!source) return null;
    const existing = mode === 'replace' ? [] : items.map((item) => item.name);
    switch (source.kind) {
      case 'pdf':
        return pdfRowsToParsedImport(source.rows, existing);
      case 'docx':
        return tablesToParsedImport(source.tables, existing);
      default:
        return parseImport(source.text, existing);
    }
  }, [source, mode, items]);

  if (!isOpen) return null;

  const reset = () => {
    setSource(null);
    setFileName('');
    setMode('append');
    setDragging(false);
    setIsBusy(false);
    setFileError('');
    setSizeEdits({});
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const readFile = async (file: File) => {
    setFileName(file.name);
    setFileError('');
    setSource(null);
    setSizeEdits({});

    if (isLegacyDocFile(file)) {
      setFileError(
        'Τα παλιά αρχεία Word (.doc) δεν υποστηρίζονται. Ανοίξτε το στο Word και επιλέξτε «Αποθήκευση ως» → .docx.'
      );
      return;
    }

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setFileError('Το αρχείο είναι πολύ μεγάλο (έως 10 MB).');
      return;
    }

    setIsBusy(true);
    try {
      if (isPdfFile(file)) {
        setSource({ kind: 'pdf', rows: await extractPdfRows(file) });
      } else if (isDocxFile(file)) {
        setSource({ kind: 'docx', tables: await extractDocxTables(file) });
      } else {
        setSource({ kind: 'text', text: await file.text() });
      }
    } catch {
      setFileError(
        isPdfFile(file)
          ? 'Δεν ήταν δυνατή η ανάγνωση του PDF. Το αρχείο μπορεί να είναι σαρωμένο ή μη αναγνώσιμο.'
          : isDocxFile(file)
            ? 'Δεν ήταν δυνατή η ανάγνωση του εγγράφου Word. Βεβαιωθείτε ότι είναι αρχείο .docx.'
            : 'Δεν ήταν δυνατή η ανάγνωση του αρχείου.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void readFile(file);
  };

  const handleDrop = (event: React.DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void readFile(file);
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([buildImportTemplateCsv(showLocations)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'protypo-eisagogis.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const validSize = (text: string) => text.trim() === '' || (/^\d+$/.test(text.trim()) && Number(text) > 0);
  const hasInvalidSize = Object.values(sizeEdits).some((text) => !validSize(text));
  const sizeOf = (name: string, parsedSize: number | undefined) => {
    const edit = sizeEdits[name];
    if (edit === undefined) return parsedSize;
    return edit.trim() === '' ? undefined : Number(edit);
  };

  const handleImport = async () => {
    if (!parsed || parsed.items.length + parsed.updates.length === 0 || hasInvalidSize) return;
    setIsBusy(true);
    await importItems(
      parsed.items.map((item) => ({ ...item, packageSizeMl: sizeOf(item.name, item.packageSizeMl) })),
      mode === 'replace',
      parsed.updates.map((update) => ({ ...update, packageSizeMl: sizeOf(update.name, update.packageSizeMl) }))
    );
    setIsBusy(false);
    handleClose();
  };

  const rowCount = parsed ? parsed.items.length + parsed.updates.length : 0;
  const canImport = Boolean(parsed && !parsed.error && rowCount > 0) && !isBusy && !hasInvalidSize;
  const importLabel =
    parsed && parsed.items.length === 0 && parsed.updates.length > 0
      ? `Ενημέρωση ${parsed.updates.length} ${parsed.updates.length === 1 ? 'είδους' : 'ειδών'}`
      : parsed && parsed.items.length === 1
        ? 'Εισαγωγή 1 είδους'
        : `Εισαγωγή ${parsed?.items.length ?? 0} ειδών`;
  const previewRows = parsed
    ? [
        ...parsed.items.map((item) => ({ name: item.name, price: item.price, size: item.packageSizeMl, fromKg: item.sizeFromKg, existing: false })),
        ...parsed.updates.map((update) => ({ name: update.name, price: update.price, size: update.packageSizeMl, fromKg: update.sizeFromKg, existing: true })),
      ]
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] animate-fade sm:items-center sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl border border-line bg-surface animate-sheet sm:rounded-[14px]">
        {/* Header */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
          <h2 className="text-[13px] font-medium text-fg">Εισαγωγή από αρχείο</h2>
          <button
            onClick={handleClose}
            className="grid h-7 w-7 place-items-center rounded-[10px] text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
            aria-label="Κλείσιμο"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <label
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-[14px] border border-dashed px-4 py-7 text-center transition-colors ${
              dragging
                ? 'border-fg-3 bg-surface-2'
                : 'border-line-2 bg-canvas hover:border-fg-3 hover:bg-surface-2/60'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.txt,.json,.pdf,.docx,.doc,text/csv,application/json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
              onChange={handleFileInput}
              className="sr-only"
            />
            <FileUp className="mb-2 h-5 w-5 text-fg-3" strokeWidth={1.75} />
            <span className="text-[12.5px] font-medium text-fg">
              {fileName || 'Επιλέξτε αρχείο ή σύρετέ το εδώ'}
            </span>
            <span className="mt-1 text-[11px] leading-5 text-fg-3">
              {fileName
                ? `${source ? SOURCE_LABEL[source.kind] : ''}Πατήστε για να διαλέξετε άλλο αρχείο`
                : 'CSV, PDF, Word (.docx) ή JSON · από Excel: «Αποθήκευση ως» → CSV'}
            </span>
            {isBusy && <span className="mt-1 text-[11px] text-fg-3">Ανάγνωση…</span>}
          </label>

          {parsed?.error && (
            <p className="flex items-start gap-2 rounded-[10px] border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11.5px] leading-5 text-danger">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              <span>{parsed.error}</span>
            </p>
          )}

          {fileError && !parsed?.error && (
            <p className="flex items-start gap-2 rounded-[10px] border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11.5px] leading-5 text-danger">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              <span>{fileError}</span>
            </p>
          )}

          {parsed && !parsed.error && (
            <>
              {/* Summary */}
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px]">
                <span className="font-medium text-fg">
                  {parsed.items.length === 1
                    ? '1 είδος έτοιμο'
                    : `${parsed.items.length} είδη έτοιμα`}
                </span>
                <span className="num text-[11px] text-fg-3">
                  από {parsed.rows} {parsed.rows === 1 ? 'γραμμή' : 'γραμμές'}
                </span>
                {parsed.skipped > 0 && (
                  <span data-import-skipped className="num text-[11px] font-medium text-warn">
                    {parsed.skipped} {parsed.skipped === 1 ? 'αγνοήθηκε' : 'αγνοήθηκαν'}
                  </span>
                )}
                {parsed.updates.length > 0 && (
                  <span data-import-updates className="num text-[11px] font-medium text-fg-2">
                    {parsed.updates.length} υπάρχοντα ενημερώνονται
                  </span>
                )}
              </div>

              {parsed.sections.length > 0 && (
                <ul data-import-sections className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-fg-2">
                  {parsed.sections.map((section) => (
                    <li key={section.title}>
                      {section.title}: <span className="num font-medium text-fg">{section.items}</span>
                    </li>
                  ))}
                </ul>
              )}

              {parsed.notes.map((note) => (
                <p key={note} className="text-[11px] leading-5 text-fg-3">
                  {note}
                </p>
              ))}

              {parsed.suspect.length > 0 && (
                <div data-import-suspect className="rounded-[10px] border border-warn/25 bg-warn/5 px-2.5 py-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-warn">
                    <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={2} />
                    Ελέγξτε αυτά τα ονόματα ({parsed.suspect.length})
                  </p>
                  <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-[11px] leading-5 text-fg-2">
                    {parsed.suspect.map((entry) => (
                      <li key={entry.name} className="break-words">
                        {entry.name} <span className="text-fg-3">· {entry.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {parsed.joined.length > 0 && (
                <details data-import-joined className="rounded-[10px] border border-line px-2.5 py-2">
                  <summary className="cursor-pointer text-[11px] font-medium text-fg-2">
                    <span className="num">{parsed.joined.length}</span>{' '}
                    {parsed.joined.length === 1 ? 'όνομα ενώθηκε' : 'ονόματα ενώθηκαν'} από{' '}
                    {parsed.joined.every((entry) => entry.lines === 2) ? '2 γραμμές' : 'πολλές γραμμές'}
                  </summary>
                  <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-[11px] leading-5 text-fg-3">
                    {parsed.joined.map((entry) => (
                      <li key={entry.name} className="break-words">
                        {entry.name}
                        {entry.lines > 2 ? ` · ${entry.lines} γραμμές` : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {parsed.ignored.length > 0 && (
                <div data-import-ignored className="rounded-[10px] border border-line px-2.5 py-2">
                  <p className="text-[11px] font-medium text-fg-2">
                    Γραμμές που αγνοήθηκαν ({parsed.ignored.length})
                  </p>
                  <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-[11px] leading-5 text-fg-3">
                    {parsed.ignored.map((entry, index) => (
                      <li key={`${entry.where}-${index}`} className="break-words">
                        <span className="text-fg-2">{entry.text || '(κενό)'}</span> · {entry.reason} · {entry.where}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {parsed.warnings.length > 0 && (
                <div className="rounded-[10px] border border-warn/25 bg-warn/5 px-2.5 py-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-warn">
                    <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={2} />
                    Προσοχή
                  </p>
                  <ul className="mt-1 space-y-0.5 text-[11px] leading-5 text-fg-2">
                    {parsed.warnings.slice(0, 4).map((warning) => (
                      <li key={warning} className="truncate">
                        {warning}
                      </li>
                    ))}
                    {parsed.warnings.length > 4 && (
                      <li className="text-fg-3">
                        και {parsed.warnings.length - 4} ακόμη…
                      </li>
                    )}
                  </ul>
                </div>
              )}

              {/* Preview */}
              {previewRows.length > 0 && (
                <div className="overflow-hidden rounded-[10px] border border-line">
                  <div className="flex h-8 items-center gap-3 border-b border-line bg-surface-2/40 px-2.5 text-[10px] font-medium uppercase tracking-[0.08em] text-fg-3">
                    <span className="flex-1">Είδος · τιμή χωρίς ΦΠΑ</span>
                    <span className="w-24 text-right">Μέγεθος (ml)</span>
                  </div>
                  <div className="max-h-72 divide-y divide-line overflow-y-auto">
                    {previewRows.map((row) => {
                      const edited = sizeEdits[row.name] !== undefined;
                      const text = edited ? sizeEdits[row.name] : row.size === undefined ? '' : String(row.size);
                      return (
                        <div key={row.name} data-import-row={row.name} className="flex items-center gap-3 px-2.5 py-1.5">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[12px] text-fg">{row.name}</div>
                            <div className="num text-[11px] text-fg-3">
                              <span data-import-price>{formatCost(row.price)}</span>
                              {row.existing && <span> · υπάρχει ήδη</span>}
                              {row.size !== undefined && !edited && <span> · {formatAmount(row.size)}</span>}
                              {row.fromKg && !edited && <span data-import-from-kg className="text-warn"> · από kg</span>}
                            </div>
                          </div>
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            aria-label={`Μέγεθος σε ml: ${row.name}`}
                            value={text}
                            onChange={(e) => setSizeEdits((current) => ({ ...current, [row.name]: e.target.value }))}
                            className={`input num h-11 w-24 shrink-0 text-right ${validSize(text) ? '' : 'border-danger!'}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Mode */}
              <div className="space-y-2 border-t border-line pt-3">
                <span className="label mb-0">Τρόπος εισαγωγής</span>
                <div className="inline-flex gap-1 rounded-[10px] border border-line bg-canvas p-0.5">
                  <button
                    type="button"
                    onClick={() => setMode('append')}
                    className={`h-7 rounded px-2.5 text-[11.5px] font-medium transition-colors ${
                      mode === 'append'
                        ? 'bg-surface-3 text-fg'
                        : 'text-fg-3 hover:text-fg-2'
                    }`}
                  >
                    Προσθήκη
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('replace')}
                    className={`h-7 rounded px-2.5 text-[11.5px] font-medium transition-colors ${
                      mode === 'replace'
                        ? 'bg-surface-3 text-fg'
                        : 'text-fg-3 hover:text-fg-2'
                    }`}
                  >
                    Αντικατάσταση
                  </button>
                </div>

                <p className="text-[11px] leading-5 text-fg-3">
                  {mode === 'append'
                    ? 'Τα νέα είδη προστίθενται στα υπάρχοντα. Όσα έχουν ίδιο όνομα δεν ξαναμπαίνουν, αλλά παίρνουν την τιμή του αρχείου, και το μέγεθος αν δεν έχουν.'
                    : 'Τα υπάρχοντα είδη διαγράφονται και μένουν μόνο όσα περιέχει το αρχείο.'}
                </p>

                {mode === 'replace' && items.length > 0 && (
                  <p className="flex items-start gap-1.5 text-[11px] leading-5 text-danger">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={2} />
                    Θα διαγραφούν και τα {items.length} υπάρχοντα είδη. Το ιστορικό κινήσεων
                    διατηρείται.
                  </p>
                )}
              </div>
            </>
          )}

          <button
            onClick={handleDownloadTemplate}
            className="flex items-center gap-1.5 text-[11.5px] text-fg-3 transition-colors hover:text-fg"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Λήψη προτύπου CSV</span>
          </button>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-4 py-3">
          <button type="button" onClick={handleClose} className="btn btn-ghost">
            Ακύρωση
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={!canImport}
            className="btn btn-primary"
          >
            {isBusy ? (
              <Upload className="h-3.5 w-3.5 animate-pulse" strokeWidth={2} />
            ) : (
              <Check className="h-3.5 w-3.5" strokeWidth={2.25} />
            )}
            <span>{isBusy ? 'Εισαγωγή…' : importLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
