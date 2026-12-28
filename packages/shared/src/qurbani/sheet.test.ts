import { describe, expect, it } from 'vitest';
import { matchColumns, readSheetRow } from './sheet.js';

const SSL = ['Transaction ID', 'Name', 'Phone', 'Email', 'Amount (BDT)', 'গরুর ভাগ', 'ছাগল'];
const CASH = [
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

describe('the columns of a donor sheet', () => {
  it('reads a header without spaces, case or marks', () => {
    const headers = [' transaction  id ', 'NAME', 'amount(bdt)', 'গরুর  ভাগ'];
    expect(matchColumns('ssl_sheet', headers).columns).toEqual({
      transactionId: 0,
      name: 1,
      amount: 2,
      cowShares: 3,
    });
  });

  it('recognises both sheets', () => {
    expect(matchColumns('ssl_sheet', SSL)).toEqual({
      columns: {
        transactionId: 0,
        name: 1,
        mobile: 2,
        email: 3,
        amount: 4,
        cowShares: 5,
        goats: 6,
      },
      missing: [],
      unmatched: [],
    });
    const cash = matchColumns('cash_form', CASH);
    expect(cash.missing).toEqual([]);
    expect(cash.columns).toMatchObject({ name: 1, amount: 4, purpose: 5, cowShares: 9, goats: 10 });
  });

  it('names a required column it cannot find, and takes the official choice for it', () => {
    const renamed = ['Txn', 'Name', 'Amount (BDT)'];
    expect(matchColumns('ssl_sheet', renamed).missing).toEqual(['transactionId']);
    expect(matchColumns('ssl_sheet', renamed, { transactionId: 0 })).toEqual({
      columns: { transactionId: 0, name: 1, amount: 2 },
      missing: [],
      unmatched: ['mobile', 'email', 'cowShares', 'goats'],
    });
  });

  it('stops a cash import whose decision column was renamed', () => {
    const renamed = CASH.map((h) => (h === 'Approved Status' ? 'Status' : h));
    expect(matchColumns('cash_form', renamed).missing).toEqual(['approvalStatus']);
  });
});

describe('a row of a donor sheet', () => {
  const ssl = matchColumns('ssl_sheet', SSL).columns;
  const cash = matchColumns('cash_form', CASH).columns;

  it('reads an SSL row with its stored mobile and email', () => {
    const row = readSheetRow(
      'ssl_sheet',
      ['TXN-1', 'Test Donor', '8801712345678', 'Donor@Example.org', '14,000', '1', ''],
      ssl,
      2,
    );
    expect(row).toEqual({
      ok: true,
      donor: {
        line: 2,
        transactionId: 'TXN-1',
        name: 'Test Donor',
        mobile: '01712345678',
        mobileUnreadable: false,
        email: 'donor@example.org',
        emailUnreadable: false,
        amount: '14000',
        purpose: null,
        approvalStatus: 'approved',
        approvedByName: null,
        comment: null,
        cowShares: 1,
        goats: null,
      },
    });
  });

  it('keeps a cash row decision, its approver and comment', () => {
    const cells = [
      '',
      'Honorable Donor',
      '01812345678',
      '',
      '16000',
      'ছাগল',
      'Rejected',
      'Office',
      'paid twice',
      '',
      '',
    ];
    const row = readSheetRow('cash_form', cells, cash, 3);
    expect(row).toMatchObject({
      ok: true,
      donor: {
        name: 'Honorable Donor',
        purpose: 'goat',
        approvalStatus: 'rejected',
        approvedByName: 'Office',
        comment: 'paid twice',
      },
    });
  });

  it('refuses a row with its reason', () => {
    expect(readSheetRow('ssl_sheet', ['', 'A', '', '', '100', '', ''], ssl, 4)).toEqual({
      ok: false,
      line: 4,
      reason: 'transaction_id_missing',
    });
    expect(readSheetRow('ssl_sheet', ['T', '', '', '', '100', '', ''], ssl, 5)).toMatchObject({
      reason: 'name_missing',
    });
    expect(readSheetRow('ssl_sheet', ['T', 'A', '', '', 'many', '', ''], ssl, 6)).toMatchObject({
      reason: 'amount_invalid',
    });
    expect(readSheetRow('ssl_sheet', ['T', 'A', '', '', '100', '1.5', ''], ssl, 7)).toMatchObject({
      reason: 'count_invalid',
    });
    const undecided = ['', 'A', '', '', '100', '', '', '', '', '', ''];
    expect(readSheetRow('cash_form', undecided, cash, 8)).toMatchObject({
      reason: 'approval_missing',
    });
  });

  it('reads a cell such as "constructor" as no decision and no purpose', () => {
    const cells = ['', 'A', '', '', '100', 'constructor', 'constructor', '', '', '', ''];
    expect(readSheetRow('cash_form', cells, cash, 10)).toMatchObject({
      reason: 'approval_missing',
    });
    cells[6] = 'Approved';
    expect(readSheetRow('cash_form', cells, cash, 10)).toMatchObject({ donor: { purpose: null } });
  });

  it('skips an empty row', () => {
    expect(readSheetRow('ssl_sheet', ['', ' ', ''], ssl, 9)).toEqual({ ok: 'empty' });
  });

  it('keeps a name in one Unicode form, so a search typed either way finds it', () => {
    const read = readSheetRow(
      'ssl_sheet',
      ['TXN-2', ' Md \u09AE\u09BF\u09DF\u09BE ', '', '', '14000', '1', ''],
      ssl,
      2,
    );
    expect(read.ok === true && read.donor.name).toBe('Md \u09AE\u09BF\u09AF\u09BC\u09BE');
  });
});
