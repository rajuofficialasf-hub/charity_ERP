import { toEnglishDigits } from '../digits.js';
import { normalizeText } from '../i18n/bilingual.js';
import { isAmount } from '../projects/budget.js';
import { readEmail, readMobile } from './contact.js';
import { MAX_DONOR_COUNT, type DonorPurpose } from './shares.js';

/** The two sheets the office imports: the website's SSL payments and the cash donors' Google Form. */
export const DONOR_IMPORT_KINDS = ['ssl_sheet', 'cash_form'] as const;
export type DonorImportKind = (typeof DONOR_IMPORT_KINDS)[number];

/** The limits of an uploaded donor sheet: its size and the donor rows it may hold. */
export const DONOR_SHEET_RULES = { maxBytes: 2 * 1024 * 1024, maxRows: 5000 } as const;

export const DONOR_FIELDS = [
  'transactionId',
  'name',
  'mobile',
  'email',
  'amount',
  'purpose',
  'approvalStatus',
  'approvedByName',
  'comment',
  'cowShares',
  'goats',
] as const;
export type DonorField = (typeof DONOR_FIELDS)[number];

interface SheetColumn {
  field: DonorField;
  /** The column's name in last year's sheet, matched ignoring spaces, case and marks. */
  header: string;
  required: boolean;
}

const col = (field: DonorField, header: string, required = false): SheetColumn => ({
  field,
  header,
  required,
});

export const SHEET_COLUMNS: Record<DonorImportKind, readonly SheetColumn[]> = {
  ssl_sheet: [
    col('transactionId', 'Transaction ID', true),
    col('name', 'Name', true),
    col('mobile', 'Phone'),
    col('email', 'Email'),
    col('amount', 'Amount (BDT)', true),
    col('cowShares', 'গরুর ভাগ'), // i18n-allow-bengali: a column name the sheet carries
    col('goats', 'ছাগল'), // i18n-allow-bengali: a column name the sheet carries
  ],
  cash_form: [
    col('name', 'অর্থ প্রেরকের নাম', true), // i18n-allow-bengali: a column name the sheet carries
    col('mobile', 'প্রেরকের মোবাইল নম্বর'), // i18n-allow-bengali: a column name the sheet carries
    col('email', 'প্রেরকের ইমেইল'), // i18n-allow-bengali: a column name the sheet carries
    col('amount', 'টাকার পরিমাণ', true), // i18n-allow-bengali: a column name the sheet carries
    col('purpose', 'যে জন্য টাকা পাঠিয়েছেন'), // i18n-allow-bengali: a column name the sheet carries
    col('approvalStatus', 'Approved Status', true),
    col('approvedByName', 'Approved By'),
    col('comment', 'Comment'),
    col('cowShares', 'গরুর ভাগ ✏️'), // i18n-allow-bengali: a column name the sheet carries
    col('goats', 'ছাগলের পরিমাণ ✏️'), // i18n-allow-bengali: a column name the sheet carries
  ],
};

/** A header or a choice reduced to its letters and digits, so "Amount (BDT)" reads as "amountbdt". */
function headerKey(text: string): string {
  return toEnglishDigits(text.normalize('NFC').toLowerCase())
    .replace(/[\uFE00-\uFE0F]/gu, '')
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

/** Which column (0-based) holds each field: matched by name, or as the official chose it. */
export type ColumnChoice = Partial<Record<DonorField, number>>;

export function matchColumns(
  kind: DonorImportKind,
  headers: readonly string[],
  chosen: ColumnChoice = {},
): { columns: ColumnChoice; missing: DonorField[]; unmatched: DonorField[] } {
  const keys = headers.map(headerKey);
  const columns: ColumnChoice = {};
  const missing: DonorField[] = [];
  const unmatched: DonorField[] = [];
  // eslint-disable-next-line security/detect-object-injection -- kind is one of the two import kinds
  for (const column of SHEET_COLUMNS[kind]) {
    const picked = chosen[column.field];
    const found =
      picked !== undefined && picked >= 0 && picked < headers.length
        ? picked
        : keys.indexOf(headerKey(column.header));
    if (found >= 0) columns[column.field] = found;
    else if (column.required) missing.push(column.field);
    else unmatched.push(column.field);
  }
  // a required column not found stops the import until it is chosen; an optional one is named in
  // the preview, so written counts are never dropped without the official seeing it
  return { columns, missing, unmatched };
}

// Maps, not plain objects, so a cell such as "constructor" finds nothing
const PURPOSES = new Map<string, DonorPurpose>([
  [headerKey('গরুর ভাগ'), 'cow_share'], // i18n-allow-bengali: an answer the cash form carries
  [headerKey('পূর্ণ গরু'), 'whole_cow'], // i18n-allow-bengali: an answer the cash form carries
  [headerKey('ছাগল'), 'goat'], // i18n-allow-bengali: an answer the cash form carries
]);

const APPROVALS = new Map<string, 'approved' | 'rejected'>([
  ['approved', 'approved'],
  ['rejected', 'rejected'],
]);

export const ROW_REFUSALS = [
  'name_missing',
  'amount_invalid',
  'transaction_id_missing',
  'count_invalid',
  'approval_missing',
] as const;
export type RowRefusal = (typeof ROW_REFUSALS)[number];

/** A donor row read from a sheet, before it is compared with the donors already in. */
export interface SheetDonor {
  /** The row's number in the sheet, counting the header as 1. */
  line: number;
  transactionId: string | null;
  name: string;
  mobile: string | null;
  mobileUnreadable: boolean;
  email: string | null;
  emailUnreadable: boolean;
  amount: string;
  purpose: DonorPurpose | null;
  approvalStatus: 'approved' | 'rejected';
  approvedByName: string | null;
  comment: string | null;
  cowShares: number | null;
  goats: number | null;
}

export type SheetRow =
  | { ok: true; donor: SheetDonor }
  | { ok: false; line: number; reason: RowRefusal }
  | { ok: 'empty' };

const TEXT_LIMIT = 500;

function count(cell: string): number | null | 'invalid' {
  const plain = toEnglishDigits(cell.trim()).replace(/\.0+$/u, '');
  if (plain === '') return null;
  if (!/^\d{1,4}$/u.test(plain)) return 'invalid';
  const value = Number(plain);
  return value <= MAX_DONOR_COUNT ? value : 'invalid';
}

function amountOf(cell: string): string | null {
  const plain = toEnglishDigits(cell)
    .replace(/৳|tk\.?|bdt|taka|টাকা/giu, '') // i18n-allow-bengali: a currency word an amount cell may hold
    .replace(/[,\s]/gu, '');
  return isAmount(plain) ? plain : null;
}

/** One row of a sheet read by the column choice; an all-empty row is skipped. */
export function readSheetRow(
  kind: DonorImportKind,
  cells: readonly string[],
  columns: ColumnChoice,
  line: number,
): SheetRow {
  if (cells.every((c) => c.trim() === '')) return { ok: 'empty' };
  const cell = (field: DonorField) => {
    // eslint-disable-next-line security/detect-object-injection -- a field of the fixed column list
    const index = columns[field];
    return index === undefined ? '' : (cells.at(index) ?? '').trim();
  };
  const optional = (field: DonorField) => cell(field).slice(0, TEXT_LIMIT) || null;
  // NFC, so a name typed with a composed letter (য়) is found by a search typed either way
  const name = normalizeText(cell('name')).slice(0, TEXT_LIMIT);
  if (name === '') return { ok: false, line, reason: 'name_missing' };
  const transactionId = optional('transactionId');
  if (kind === 'ssl_sheet' && transactionId === null)
    return { ok: false, line, reason: 'transaction_id_missing' };
  const amount = amountOf(cell('amount'));
  if (amount === null) return { ok: false, line, reason: 'amount_invalid' };
  const cowShares = count(cell('cowShares'));
  const goats = count(cell('goats'));
  if (cowShares === 'invalid' || goats === 'invalid')
    return { ok: false, line, reason: 'count_invalid' };
  const mobile = readMobile(cell('mobile'));
  const email = readEmail(cell('email'));
  // an SSL payment is approved by the payment itself; a cash row is decided in the form's sheet,
  // so a row not yet decided there is refused and comes in with a later import
  const approval =
    kind === 'ssl_sheet' ? 'approved' : APPROVALS.get(headerKey(cell('approvalStatus')));
  if (approval === undefined) return { ok: false, line, reason: 'approval_missing' };
  return {
    ok: true,
    donor: {
      line,
      transactionId,
      name,
      mobile: mobile.value,
      mobileUnreadable: mobile.unreadable,
      email: email.value,
      emailUnreadable: email.unreadable,
      amount,
      purpose: PURPOSES.get(headerKey(cell('purpose'))) ?? null,
      approvalStatus: approval,
      approvedByName: optional('approvedByName'),
      comment: optional('comment'),
      cowShares,
      goats,
    },
  };
}
