import { inflateRawSync } from 'node:zlib';
import { DONOR_SHEET_RULES, parseCsv } from '@css/shared/qurbani';
import ExcelJS from 'exceljs';
import express, { type RequestHandler } from 'express';
import { ApiError } from '../i18n/api-error.js';

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const CSV_TYPE = 'text/csv';

/** What a workbook may expand to: all its entries together, and how many there are. */
const ZIP_LIMITS = { maxUncompressed: 20 * 1024 * 1024, maxEntries: 50 };
/** The columns of a sheet read; a column choice reaches no further. */
const MAX_COLUMNS = 200;

const raw = express.raw({ type: [XLSX_TYPE, CSV_TYPE], limit: DONOR_SHEET_RULES.maxBytes });

/**
 * The raw body of a donor sheet only: an Excel workbook or a CSV file, at most 2 MB, so the JSON
 * limit of every other route stays small. A larger body answers 413 `file.too_large`; another type
 * leaves no body and the reader answers 415.
 */
export const sheetBody: RequestHandler = (req, res, next) => {
  raw(req, res, (error?: unknown) => {
    if ((error as { type?: string } | undefined)?.type === 'entity.too.large')
      return next(new ApiError('file.too_large', 413));
    next(error);
  });
};

/** A sheet as text: its header cells and each later row with its number, counting the header as 1. */
export interface SheetFile {
  headers: string[];
  rows: { line: number; cells: string[] }[];
}

const unreadable = () => new ApiError('donor.import_unreadable', 400);

/**
 * Reads an uploaded donor sheet in memory; the file itself is never kept. The declared type must
 * match the bytes (a workbook is a zip, a CSV file is UTF-8 text). Only the first worksheet is read,
 * and a sheet of more rows than the limit is refused whole, never cut.
 */
export async function readSheetFile(body: unknown, type: string | undefined): Promise<SheetFile> {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new ApiError('file.type_not_allowed', 415);
  const zip = body.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  const isXlsx = (type ?? '').startsWith(XLSX_TYPE);
  if (isXlsx !== zip) throw unreadable();
  const table = isXlsx ? await workbookRows(body) : csvRows(body);
  const [header = [], ...rest] = table;
  const rows = rest
    .map((cells, i) => ({ line: i + 2, cells: cells.slice(0, MAX_COLUMNS) }))
    .filter((row) => row.cells.some((c) => c.trim() !== ''));
  if (rows.length > DONOR_SHEET_RULES.maxRows)
    throw new ApiError('donor.import_too_many_rows', 400);
  return { headers: header.slice(0, MAX_COLUMNS).map((h) => h.trim()), rows };
}

function csvRows(body: Buffer): string[][] {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    throw unreadable();
  }
  // the header and the limit's rows, plus room for blank lines the reader also counts
  const parsed = parseCsv(text, DONOR_SHEET_RULES.maxRows * 2 + 1);
  if (parsed.unclosedQuote) throw unreadable();
  if (parsed.truncated) throw new ApiError('donor.import_too_many_rows', 400);
  return parsed.rows;
}

async function workbookRows(body: Buffer): Promise<string[][]> {
  checkZip(body);
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(body as unknown as ArrayBuffer);
  } catch {
    throw unreadable();
  }
  const sheet = book.worksheets[0];
  if (!sheet) throw unreadable();
  const table: string[][] = [];
  let tooMany = false;
  sheet.eachRow({ includeEmpty: true }, (row, number) => {
    if (number > DONOR_SHEET_RULES.maxRows * 2 + 1) {
      tooMany = true;
      return;
    }
    const cells: string[] = [];
    for (let c = 1; c <= Math.min(row.cellCount, MAX_COLUMNS); c += 1)
      cells.push(cellText(row.getCell(c).value));
    table[number - 1] = cells;
  });
  if (tooMany) throw new ApiError('donor.import_too_many_rows', 400);
  return Array.from(table, (cells) => cells ?? []);
}

/** A cell's value as the official sees it: numbers as written, links and rich text by their text. */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if ('richText' in value) return value.richText.map((part) => part.text).join('');
  if ('text' in value && typeof value.text === 'string') return value.text;
  if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
  return '';
}

/**
 * Checks a workbook's zip before any reader opens it: the directory at its end is read, every entry
 * must be stored or deflated and unencrypted, and each one is expanded here under the size the
 * directory names, so an entry that claims little and expands to much is caught. All entries
 * together stay under the limit, and so does their count.
 */
function checkZip(buf: Buffer): void {
  const end = endOfDirectory(buf);
  const entries = buf.readUInt16LE(end + 10);
  const size = buf.readUInt32LE(end + 12);
  const start = buf.readUInt32LE(end + 16);
  if (entries === 0 || entries > ZIP_LIMITS.maxEntries || start + size > end) throw unreadable();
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
