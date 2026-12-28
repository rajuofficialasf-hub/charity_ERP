import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import ExcelJS from 'exceljs';

/**
 * Donor sheets made up for the tests, in the columns of the two real sheets (the headers are kept
 * exactly as those sheets write them). They never hold a real donor: the names are invented and
 * every address is at example.org.
 */
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const SSL_HEADERS = [
  'Transaction ID',
  'Name',
  'Phone',
  'Email',
  'Amount (BDT)',
  'গরুর ভাগ',
  'ছাগল',
];
export const CASH_HEADERS = [
  'Timestamp',
  'অর্থ প্রেরকের নাম',
  'প্রেরকের মোবাইল নম্বর',
  'প্রেরকের ইমেইল',
  'টাকার পরিমাণ',
  'যে জন্য টাকা পাঠিয়েছেন',
  'Approved Status',
  'Approved By',
  'Comment',
  'গরুর ভাগ ✏️',
  'ছাগলের পরিমাণ ✏️',
];

type Cell = string | number | null;

/** An Excel workbook with one sheet: the header row and the rows as given. */
export async function workbook(headers: string[], rows: Cell[][]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Sheet1');
  sheet.addRow(headers);
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** A CSV file of the header and rows, every field quoted. */
export function csv(headers: string[], rows: Cell[][]): Buffer {
  const line = (cells: Cell[]) =>
    cells.map((c) => `"${String(c ?? '').replaceAll('"', '""')}"`).join(',');
  return Buffer.from([line(headers), ...rows.map(line)].join('\r\n') + '\r\n', 'utf8');
}

/**
 * A zip of one deflated entry of zeros: `size` bytes, with the size its directory names given as
 * `declared` (the real size unless a test makes it lie).
 */
export function zipOfZeros(size: number, declared = size): Buffer {
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  const packed = deflateRawSync(Buffer.alloc(size));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(declared, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt32LE(declared, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const directoryAt = local.length + name.length + packed.length;
  const directory = Buffer.concat([central, name]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(directoryAt, 16);
  return Buffer.concat([local, name, packed, directory, end]);
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

/** The entries of a zip made by a well-behaved writer, read from its central directory. */
function unzip(buf: Buffer): ZipEntry[] {
  let end = buf.length - 22;
  while (buf.readUInt32LE(end) !== 0x06054b50) end -= 1;
  const entries: ZipEntry[] = [];
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i += 1) {
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const name = buf.subarray(at + 46, at + 46 + nameLength).toString();
    const local = buf.readUInt32LE(at + 42);
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(from, from + packed);
    entries.push({ name, data: method === 8 ? inflateRawSync(raw) : Buffer.from(raw) });
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return entries;
}

/** A plain zip of deflated entries. */
export function zip(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const file = Buffer.from(name);
    const packed = deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(file.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(file.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, file, packed);
    centrals.push(central, file);
    offset += local.length + file.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** A workbook with its first sheet's XML changed by `edit`, zipped again. */
export async function editedWorkbook(
  headers: string[],
  rows: Cell[][],
  edit: (xml: string) => string,
): Promise<Buffer> {
  const entries = unzip(await workbook(headers, rows)).map((e) =>
    e.name === 'xl/worksheets/sheet1.xml'
      ? { name: e.name, data: Buffer.from(edit(e.data.toString('utf8'))) }
      : e,
  );
  return zip(entries);
}

/** Where a zip's end record starts, for a test that tampers with it. */
export function endRecordOf(buf: Buffer): number {
  let end = buf.length - 22;
  while (buf.readUInt32LE(end) !== 0x06054b50) end -= 1;
  return end;
}
