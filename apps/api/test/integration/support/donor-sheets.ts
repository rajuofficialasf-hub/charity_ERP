import { deflateRawSync } from 'node:zlib';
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
