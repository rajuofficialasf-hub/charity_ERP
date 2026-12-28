import { inflateRawSync } from 'node:zlib';
import { DONOR_SHEET_RULES, parseCsv } from '@css/shared/qurbani';
import ExcelJS from 'exceljs';
import { ApiError } from '../i18n/api-error.js';
import { rawBody } from './photo-body.js';

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const CSV_TYPE = 'text/csv';

/** What a workbook may expand to: all its entries together, and how many there are. */
const ZIP_LIMITS = { maxUncompressed: 20 * 1024 * 1024, maxEntries: 50 };
/** The columns of a sheet read; a column choice reaches no further. */
const MAX_COLUMNS = 200;
/** A cell or a header is kept to this many characters, and a whole sheet to this many. */
const MAX_CELL = 500;
const MAX_TEXT = 5 * 1024 * 1024;
/** The rows of any kind the workbook reader builds, empty styled ones included. */
const MAX_SHEET_ROWS = 100_000;
/**
 * The parts of a worksheet the reader never needs. A few of them name ranges the library expands
 * cell by cell (a validation over a whole sheet), so they are skipped before they are built.
 */
const SKIPPED_NODES = [
  'dataValidations',
  'mergeCells',
  'conditionalFormatting',
  'hyperlinks',
  'autoFilter',
  'cols',
  'rowBreaks',
  'sheetViews',
  'picture',
  'drawing',
  'tableParts',
  'extLst',
];

/** The raw body of a donor sheet only: an Excel workbook or a CSV file, at most 2 MB. */
export const sheetBody = rawBody([XLSX_TYPE, CSV_TYPE], DONOR_SHEET_RULES.maxBytes);

/** A sheet as text: its header cells and each later row with its number, counting the header as 1. */
export interface SheetFile {
  headers: string[];
  rows: { line: number; cells: string[] }[];
}

type Line = { line: number; cells: string[] };

const unreadable = () => new ApiError('donor.import_unreadable', 400);
const tooMany = () => new ApiError('donor.import_too_many_rows', 400);

/**
 * Reads an uploaded donor sheet in memory; the file itself is never kept. The declared type must
 * match the bytes (a workbook is a zip, a CSV file is UTF-8 text). Only the first worksheet is read,
 * and a sheet of more donor rows than the limit is refused whole, never cut. Each cell is kept to a
 * length and the whole sheet to a size, and a NUL character, which the database cannot store, is
 * dropped.
 */
export async function readSheetFile(body: unknown, type: string | undefined): Promise<SheetFile> {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new ApiError('file.type_not_allowed', 415);
  const zip = body.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  const isXlsx = (type ?? '').startsWith(XLSX_TYPE);
  if (isXlsx !== zip) throw unreadable();
  const lines = isXlsx ? await workbookLines(body) : csvLines(body);
  let size = 0;
  const clean = (cell: string) => {
    const kept = cell.replaceAll('\u0000', '').slice(0, MAX_CELL);
    size += kept.length;
    if (size > MAX_TEXT) throw unreadable();
    return kept;
  };
  const headers = (lines.find((l) => l.line === 1)?.cells ?? [])
    .slice(0, MAX_COLUMNS)
    .map((h) => clean(h).trim());
  const rows: Line[] = [];
  for (const { line, cells } of lines) {
    if (line === 1 || cells.every((c) => c.trim() === '')) continue;
    rows.push({ line, cells: cells.slice(0, MAX_COLUMNS).map(clean) });
    if (rows.length > DONOR_SHEET_RULES.maxRows) throw tooMany();
  }
  return { headers, rows };
}

function csvLines(body: Buffer): Line[] {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    throw unreadable();
  }
  // the header and the limit's rows, plus room for blank lines the reader also counts
  const parsed = parseCsv(text, DONOR_SHEET_RULES.maxRows * 2 + 1);
  if (parsed.unclosedQuote) throw unreadable();
  if (parsed.truncated) throw tooMany();
  return parsed.rows.map((cells, i) => ({ line: i + 1, cells }));
}

async function workbookLines(body: Buffer): Promise<Line[]> {
  checkZip(body);
  const book = new ExcelJS.Workbook();
  try {
    // the library's typing names an ArrayBuffer; it reads a Node buffer as well
    await book.xlsx.load(
      body as unknown as ArrayBuffer,
      {
        ignoreNodes: SKIPPED_NODES,
        maxRows: MAX_SHEET_ROWS,
      } as Parameters<typeof book.xlsx.load>[1],
    );
  } catch {
    throw unreadable();
  }
  const sheet = book.worksheets[0];
  if (!sheet) throw unreadable();
  const lines: Line[] = [];
  // rows with values only: a styled empty row below the donors neither counts nor takes room
  sheet.eachRow((row, line) => {
    const cells: string[] = [];
    for (let c = 1; c <= Math.min(row.cellCount, MAX_COLUMNS); c += 1)
      cells.push(cellText(row.getCell(c).value));
    lines.push({ line, cells });
  });
  if (lines.length > DONOR_SHEET_RULES.maxRows + 1) throw tooMany();
  return lines;
}

/** A cell's value as the official sees it: numbers as written, links and rich text by their text. */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if ('richText' in value) return value.richText.map((part) => part.text).join('');
  // a link's text may itself be rich text
  if ('text' in value) return cellText(value.text as ExcelJS.CellValue);
  if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
  return '';
}

/**
 * Checks a workbook's zip before any reader opens it. The directory at its end must be the whole
 * zip's one directory, on one disk, ending where the end record starts, and list exactly the entries
 * the end record names, so no reader can find a directory or an entry this check did not see. Every
 * entry must be stored or deflated and unencrypted, and is expanded here under the size the
 * directory names, so an entry that claims little and expands to much is caught. All entries
 * together stay under the limit, and so does their count.
 */
function checkZip(buf: Buffer): void {
  const end = endOfDirectory(buf);
  const disk = buf.readUInt16LE(end + 4);
  const directoryDisk = buf.readUInt16LE(end + 6);
  const onDisk = buf.readUInt16LE(end + 8);
  const entries = buf.readUInt16LE(end + 10);
  const size = buf.readUInt32LE(end + 12);
  const start = buf.readUInt32LE(end + 16);
  const comment = buf.readUInt16LE(end + 20);
  if (disk !== 0 || directoryDisk !== 0 || onDisk !== entries || end + 22 + comment !== buf.length)
    throw unreadable();
  if (entries === 0 || entries > ZIP_LIMITS.maxEntries || start + size !== end) throw unreadable();
  let at = start;
  let total = 0;
  for (let i = 0; i < entries; i += 1) {
    if (at + 46 > end || buf.readUInt32LE(at) !== 0x02014b50) throw unreadable();
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const declared = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28);
    const extraLength = buf.readUInt16LE(at + 30);
    const commentLength = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    total += declared;
    if (flags & 1 || total > ZIP_LIMITS.maxUncompressed) throw unreadable();
    expandedSize(buf, local, method, packed, declared);
    at += 46 + nameLength + extraLength + commentLength;
  }
  // nothing after the entries checked: no record a reader could take as one more entry
  if (at !== end) throw unreadable();
}

function endOfDirectory(buf: Buffer): number {
  const last = buf.length - 22;
  for (let at = last; at >= Math.max(0, last - 0xffff); at -= 1)
    if (buf.readUInt32LE(at) === 0x06054b50) return at;
  throw unreadable();
}

function expandedSize(
  buf: Buffer,
  local: number,
  method: number,
  packed: number,
  declared: number,
): void {
  if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw unreadable();
  const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  if (from + packed > buf.length) throw unreadable();
  const data = buf.subarray(from, from + packed);
  if (method === 0) {
    if (packed !== declared) throw unreadable();
    return;
  }
  if (method !== 8) throw unreadable();
  let out: Buffer;
  try {
    out = inflateRawSync(data, { maxOutputLength: declared + 1 });
  } catch {
    throw unreadable();
  }
  if (out.length !== declared) throw unreadable();
}
