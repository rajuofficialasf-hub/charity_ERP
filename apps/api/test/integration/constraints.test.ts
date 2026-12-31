import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { ACTIVITY_TYPES, activityView } from '../../src/applications/activities.js';
import { cloneTemplate } from './support/db.js';
import { expectSqlError, SQLSTATE } from './support/expect-sql.js';
import * as f from './support/fixtures.js';

// Unique, check and soft-delete constraints of docs/database/DATABASE_SCHEMA.md (the
// data-integrity tests).
let db: Client;
let drop: () => Promise<void>;
let loc: Awaited<ReturnType<typeof f.locationTree>>;

beforeAll(async () => {
  ({ client: db, drop } = await cloneTemplate(inject('templateDb')));
  loc = await f.locationTree(db);
});
afterAll(async () => drop());

/** The values a check constraint of the form `col IN ('a', 'b')` allows, as the database holds it. */
const allowedBy = async (constraint: string) => {
  const { rows } = await db.query<{ def: string }>(
    'SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = $1',
    [constraint],
  );
  return [...rows[0]!.def.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
};

describe('the activities of every kind of project', () => {
  it('take exactly the types and states the one activity model of the code knows', async () => {
    expect(await allowedBy('activities_type_check')).toEqual([...ACTIVITY_TYPES].sort());
    expect(await allowedBy('activities_status_check')).toEqual(
      [...activityView.shape.status.options].sort(),
    );
  });

  it('refuse a type outside that model', async () => {
    await expectSqlError(
      db.query(
        `INSERT INTO activities (id, project_id, type, done_by, done_at) VALUES ($1, $2, 'meeting', $3, now())`,
        [randomUUID(), randomUUID(), randomUUID()],
      ),
      SQLSTATE.checkViolation,
      /activities_type_check/,
    );
  });
});

describe('change requests of volunteers and officials', () => {
  it('an official asks without a volunteer; a registration correction always names one', async () => {
    const official = await f.user(db);
    await db.query(
      `INSERT INTO volunteer_change_requests (id, user_id, kind, field, requested_by) VALUES ($1, $2, 'profile_edit', 'designation', $2)`,
      [randomUUID(), official],
    );
    await expectSqlError(
      db.query(
        `INSERT INTO volunteer_change_requests (id, user_id, kind, field, requested_by) VALUES ($1, $2, 'registration_correction', 'name', $2)`,
        [randomUUID(), official],
      ),
      SQLSTATE.checkViolation,
    );
  });
});

describe('beneficiary identity', () => {
  it('NID is unique', async () => {
    const nid = f.fakeNid();
    await f.beneficiary(db, loc, { nid });
    await expectSqlError(
      f.beneficiary(db, loc, { nid }),
      SQLSTATE.uniqueViolation,
      /beneficiaries_nid_key/,
    );
  });

  it('birth registration number is unique', async () => {
    const birthReg = '20261011000000001';
    await f.beneficiary(db, loc, { nid: null, birth_reg: birthReg });
    await expectSqlError(
      f.beneficiary(db, loc, { nid: null, birth_reg: birthReg }),
      SQLSTATE.uniqueViolation,
      /beneficiaries_birth_reg_key/,
    );
  });

  it('a profile may have neither an NID nor a birth registration number, and no mobile', async () => {
    const bare = { nid: null, birth_reg: null, mobile: null };
    const first = await f.beneficiary(db, loc, bare);
    // nothing is unique about a missing number: a second such person is another profile
    const second = await f.beneficiary(db, loc, bare);
    const { rows } = await db.query(
      'SELECT nid, birth_reg, mobile, ben_no FROM beneficiaries WHERE id = ANY($1) ORDER BY ben_no',
      [[first, second]],
    );
    expect(rows).toMatchObject([bare, bare]);
    expect(rows[0].ben_no).not.toBe(rows[1].ben_no);
  });

  it('a number that is given is still checked, on a profile that lacks the others', async () => {
    await expectSqlError(
      f.beneficiary(db, loc, { nid: '12345', mobile: null }),
      SQLSTATE.checkViolation,
      /beneficiaries_nid_format/,
    );
    await expectSqlError(
      f.beneficiary(db, loc, { nid: null, birth_reg: '2026', mobile: null }),
      SQLSTATE.checkViolation,
      /beneficiaries_birth_reg_format/,
    );
    await expectSqlError(
      f.beneficiary(db, loc, { nid: null, birth_reg: null, mobile: '12345' }),
      SQLSTATE.checkViolation,
      /beneficiaries_mobile_format/,
    );
    // a document added to a profile that had none is unique like any other
    const nid = f.fakeNid();
    await f.beneficiary(db, loc, { nid });
    const light = await f.beneficiary(db, loc, { nid: null, mobile: null });
    await expectSqlError(
      db.query('UPDATE beneficiaries SET nid = $1 WHERE id = $2', [nid, light]),
      SQLSTATE.uniqueViolation,
      /beneficiaries_nid_key/,
    );
  });

  it('NID must have 10, 13 or 17 digits', async () => {
    await expectSqlError(
      f.beneficiary(db, loc, { nid: '12345' }),
      SQLSTATE.checkViolation,
      /beneficiaries_nid_format/,
    );
    await expect(f.beneficiary(db, loc, { nid: '1000000000123' })).resolves.toBeTruthy();
  });

  it('mobile must be an 11-digit Bangladesh number and is not unique', async () => {
    await expectSqlError(
      f.beneficiary(db, loc, { mobile: '12345' }),
      SQLSTATE.checkViolation,
      /beneficiaries_mobile_format/,
    );
    const mobile = f.fakeMobile();
    await f.beneficiary(db, loc, { mobile });
    await expect(f.beneficiary(db, loc, { mobile })).resolves.toBeTruthy();
  });

  it('gender must be a code of the reference list (composite FK)', async () => {
    await expectSqlError(
      f.beneficiary(db, loc, { gender_code: 'unknown' }),
      SQLSTATE.foreignKeyViolation,
    );
  });

  it('whose number the mobile is must be a code of its own list, with a name of 1 to 200 characters', async () => {
    await f.referenceCode(db, 'mobile_owner', 'neighbour');
    const id = await f.beneficiary(db, loc, {
      mobile_owner_code: 'neighbour',
      mobile_owner_name: 'করিম মিয়া',
    });
    const { rows } = await db.query(
      'SELECT mobile_owner_code, mobile_owner_name, mobile_owner_list FROM beneficiaries WHERE id = $1',
      [id],
    );
    expect(rows).toEqual([
      {
        mobile_owner_code: 'neighbour',
        mobile_owner_name: 'করিম মিয়া',
        mobile_owner_list: 'mobile_owner',
      },
    ]);
    const owner = async (given: Record<string, unknown>) =>
      (
        await db.query(
          'SELECT mobile_owner_code, mobile_owner_name FROM beneficiaries WHERE id = $1',
          [await f.beneficiary(db, loc, given)],
        )
      ).rows;
    // both are optional, each on its own
    expect(await owner({ mobile_owner_code: 'neighbour' })).toEqual([
      { mobile_owner_code: 'neighbour', mobile_owner_name: null },
    ]);
    expect(await owner({ mobile_owner_name: 'ক' })).toEqual([
      { mobile_owner_code: null, mobile_owner_name: 'ক' },
    ]);
    await expectSqlError(
      f.beneficiary(db, loc, { mobile_owner_code: 'stranger' }),
      SQLSTATE.foreignKeyViolation,
      /beneficiaries_mobile_owner_list_mobile_owner_code_fkey/,
    );
    // a code of another list is no code of this one, and the list itself cannot be named
    await expectSqlError(
      f.beneficiary(db, loc, { mobile_owner_code: 'female' }),
      SQLSTATE.foreignKeyViolation,
    );
    await expect(
      f.beneficiary(db, loc, { mobile_owner_code: 'female', mobile_owner_list: 'gender' }),
    ).rejects.toThrow(/mobile_owner_list/);
    for (const name of ['', '   ', 'ক'.repeat(201)])
      await expectSqlError(
        f.beneficiary(db, loc, { mobile_owner_name: name }),
        SQLSTATE.checkViolation,
        /beneficiaries_mobile_owner_name_check/,
      );
    expect(await owner({ mobile_owner_name: 'ক'.repeat(200) })).toEqual([
      { mobile_owner_code: null, mobile_owner_name: 'ক'.repeat(200) },
    ]);
  });

  it('whether the name is the father’s or the husband’s must be a code of its own list, or none', async () => {
    await f.referenceCode(db, 'guardian_relation', 'husband');
    const id = await f.beneficiary(db, loc, { guardian_relation_code: 'husband' });
    const { rows } = await db.query(
      'SELECT guardian_relation_code, guardian_relation_list FROM beneficiaries WHERE id = $1',
      [id],
    );
    expect(rows).toEqual([
      { guardian_relation_code: 'husband', guardian_relation_list: 'guardian_relation' },
    ]);
    const none = await f.beneficiary(db, loc, {});
    expect(
      (await db.query('SELECT guardian_relation_code FROM beneficiaries WHERE id = $1', [none]))
        .rows,
    ).toEqual([{ guardian_relation_code: null }]);
    await expect(f.beneficiary(db, loc, { guardian_relation_code: 'brother' })).rejects.toThrow(
      /beneficiaries_guardian_relation_fkey/,
    );
    // a code of another list is not one of this list
    await expect(f.beneficiary(db, loc, { guardian_relation_code: 'female' })).rejects.toThrow(
      /beneficiaries_guardian_relation_fkey/,
    );
  });

  it('an application names the kind of its identity: an NID, a birth registration or none', async () => {
    const p = await f.project(db);
    const kindOf = async (kind: string | null) => {
      const id = await f.application(
        db,
        { project: p, loc },
        { beneficiary_id: await f.beneficiary(db, loc), identity_kind: kind },
      );
      return (await db.query('SELECT identity_kind FROM applications WHERE id = $1', [id])).rows[0]
        .identity_kind as string | null;
    };
    for (const kind of ['nid', 'birth_reg', 'none', null]) expect(await kindOf(kind)).toBe(kind);
    await expectSqlError(
      kindOf('passport'),
      SQLSTATE.checkViolation,
      /applications_identity_kind_check/,
    );
  });
});

describe('the flags of an entry that waits for verification', () => {
  it('take the match with a blocked person beside the earlier reasons, and no other word', async () => {
    const p = await f.project(db);
    const flagged = (flags: string[]) =>
      f.application(db, { project: p, loc }, { status: 'needs_verification', flags });
    const id = await flagged(['public_entry', 'blocked_name_match']);
    const stored = await db.query('SELECT flags FROM applications WHERE id = $1', [id]);
    expect(stored.rows).toEqual([{ flags: ['public_entry', 'blocked_name_match'] }]);
    await expectSqlError(
      flagged(['blocked_person']),
      SQLSTATE.checkViolation,
      /applications_flags_check/,
    );
  });
});

describe('BEN numbers and duplicate dismissals', () => {
  const benNo = async (id: string) =>
    (await db.query('SELECT ben_no FROM beneficiaries WHERE id = $1', [id])).rows[0]
      .ben_no as number;

  it('gives each new profile the next BEN number', async () => {
    const first = await benNo(await f.beneficiary(db, loc));
    const second = await benNo(await f.beneficiary(db, loc));
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
  });

  it('refuses a BEN number another profile holds', async () => {
    const taken = await benNo(await f.beneficiary(db, loc));
    await expectSqlError(
      f.beneficiary(db, loc, { ben_no: taken }),
      SQLSTATE.uniqueViolation,
      /beneficiaries_ben_no_key/,
    );
  });

  it('never changes a BEN number once given', async () => {
    const id = await f.beneficiary(db, loc);
    await expectSqlError(
      db.query('UPDATE beneficiaries SET ben_no = ben_no + 1000000 WHERE id = $1', [id]),
      SQLSTATE.checkViolation,
      /ben_no/,
    );
  });

  const dismiss = (
    low: string,
    high: string,
    by: string,
    reason = 'আলাদা মানুষ, বাবার নাম ভিন্ন',
  ) =>
    db.query(
      `INSERT INTO beneficiary_merge_dismissals (id, low_id, high_id, reason, dismissed_by) VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), low, high, reason, by],
    );
  const marks = async (low: string, high: string) =>
    (
      await db.query(
        'SELECT low_id, high_id, lifted_at FROM beneficiary_merge_dismissals WHERE low_id = $1 AND high_id = $2 ORDER BY dismissed_at, id',
        [low, high],
      )
    ).rows;
  const pair = async () => {
    const ids = [await f.beneficiary(db, loc), await f.beneficiary(db, loc)].sort();
    return { low: ids[0]!, high: ids[1]! };
  };

  it('keeps a dismissed pair in one order, the lower id first', async () => {
    const by = await f.user(db);
    const { low, high } = await pair();
    await expectSqlError(dismiss(high, low, by), SQLSTATE.checkViolation, /dismissals_pair_check/);
    await expectSqlError(dismiss(low, low, by), SQLSTATE.checkViolation, /dismissals_pair_check/);
    await dismiss(low, high, by);
    expect(await marks(low, high)).toEqual([{ low_id: low, high_id: high, lifted_at: null }]);
  });

  it('holds one active dismissal per pair, and a new one after the mark is lifted', async () => {
    const by = await f.user(db);
    const { low, high } = await pair();
    await dismiss(low, high, by);
    await expectSqlError(
      dismiss(low, high, by),
      SQLSTATE.uniqueViolation,
      /beneficiary_merge_dismissals_active_key/,
    );
    await db.query(
      `UPDATE beneficiary_merge_dismissals SET lifted_by = $1, lifted_at = now(), lift_reason = 'আবার যাচাই করা হবে' WHERE low_id = $2 AND high_id = $3`,
      [by, low, high],
    );
    await dismiss(low, high, by);
    const rows = await marks(low, high);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.lifted_at === null)).toHaveLength(1);
  });

  it('needs a reason of 3 to 1,000 characters, and lifts only with who, when and why', async () => {
    const by = await f.user(db);
    const { low, high } = await pair();
    await expectSqlError(dismiss(low, high, by, 'না'), SQLSTATE.checkViolation, /reason/);
    await expectSqlError(
      dismiss(low, high, by, 'ক'.repeat(1001)),
      SQLSTATE.checkViolation,
      /reason/,
    );
    await dismiss(low, high, by);
    await expectSqlError(
      db.query(
        'UPDATE beneficiary_merge_dismissals SET lifted_at = now() WHERE low_id = $1 AND high_id = $2',
        [low, high],
      ),
      SQLSTATE.checkViolation,
      /lift/,
    );
  });

  it('lifts a mark once and changes nothing else of it', async () => {
    const by = await f.user(db);
    const { low, high } = await pair();
    await dismiss(low, high, by);
    const where = 'WHERE low_id = $1 AND high_id = $2';
    await expectSqlError(
      db.query(`UPDATE beneficiary_merge_dismissals SET reason = 'অন্য কারণ লেখা হলো' ${where}`, [
        low,
        high,
      ]),
      SQLSTATE.insufficientPrivilege,
      /merge_dismissal_is_fixed/,
    );
    await db.query(
      `UPDATE beneficiary_merge_dismissals SET lifted_by = $3, lifted_at = now(), lift_reason = 'আবার যাচাই করা হবে' ${where}`,
      [low, high, by],
    );
    await expectSqlError(
      db.query(
        `UPDATE beneficiary_merge_dismissals SET lifted_by = NULL, lifted_at = NULL, lift_reason = NULL ${where}`,
        [low, high],
      ),
      SQLSTATE.insufficientPrivilege,
      /merge_dismissal_is_fixed/,
    );
  });

  it('refuses a reason of white space only', async () => {
    const by = await f.user(db);
    const { low, high } = await pair();
    await expectSqlError(dismiss(low, high, by, '     '), SQLSTATE.checkViolation, /reason/);
  });

  it('compares names with tabs, line breaks and extra spaces as the same name', async () => {
    const { rows } = await db.query(
      `SELECT person_name_key($1) = person_name_key($2) AND person_name_key($1) = 'মোছাঃ রহিমা খাতুন' AS same`,
      ['\tমোছাঃ  রহিমা\nখাতুন \n', 'মোছাঃ রহিমা খাতুন'],
    );
    expect(rows[0].same).toBe(true);
  });

  it('never deletes a dismissal', async () => {
    const by = await f.user(db);
    const { low, high } = await pair();
    await dismiss(low, high, by);
    await expectSqlError(
      db.query('DELETE FROM beneficiary_merge_dismissals WHERE low_id = $1', [low]),
      SQLSTATE.insufficientPrivilege,
      /append_only_table beneficiary_merge_dismissals/,
    );
    expect(await marks(low, high)).toHaveLength(1);
  });
});

describe('applications', () => {
  it('one live application per beneficiary per project; allowed again after soft delete', async () => {
    const p = await f.project(db);
    const ben = await f.beneficiary(db, loc);
    const first = await f.application(db, { project: p, loc }, { beneficiary_id: ben });
    await expectSqlError(
      f.application(db, { project: p, loc }, { beneficiary_id: ben }),
      SQLSTATE.uniqueViolation,
      /applications_project_id_beneficiary_id_key/,
    );
    await db.query(`UPDATE applications SET status = 'deleted', deleted_at = now() WHERE id = $1`, [
      first,
    ]);
    await expect(
      f.application(db, { project: p, loc }, { beneficiary_id: ben }),
    ).resolves.toBeTruthy();
  });

  it('soft delete: status deleted and deleted_at go together', async () => {
    const p = await f.project(db);
    const ben = await f.beneficiary(db, loc);
    await expectSqlError(
      f.application(db, { project: p, loc }, { beneficiary_id: ben, status: 'deleted' }),
      SQLSTATE.checkViolation,
      /applications_deleted_check/,
    );
    await expectSqlError(
      f.application(db, { project: p, loc }, { beneficiary_id: ben, deleted_at: new Date() }),
      SQLSTATE.checkViolation,
      /applications_deleted_check/,
    );
  });

  it('a submitted application has its person; a draft, a public entry, a rejected one and a deleted one may lack it', async () => {
    const p = await f.project(db);
    await expectSqlError(
      f.application(db, { project: p, loc }),
      SQLSTATE.checkViolation,
      /applications_beneficiary_check/,
    );
    for (const status of ['draft', 'needs_verification', 'rejected'])
      await expect(f.application(db, { project: p, loc }, { status })).resolves.toBeTruthy();
    await expect(
      f.application(db, { project: p, loc }, { status: 'deleted', deleted_at: new Date() }),
    ).resolves.toBeTruthy();
  });

  it('client_uuid is unique (offline idempotency)', async () => {
    const p = await f.project(db);
    const clientUuid = randomUUID();
    await f.application(
      db,
      { project: p, loc },
      { status: 'needs_verification', client_uuid: clientUuid },
    );
    await expectSqlError(
      f.application(
        db,
        { project: p, loc },
        { status: 'needs_verification', client_uuid: clientUuid },
      ),
      SQLSTATE.uniqueViolation,
      /applications_client_uuid_key/,
    );
  });

  it('status must be a common workflow state', async () => {
    const p = await f.project(db);
    const ben = await f.beneficiary(db, loc);
    await expectSqlError(
      f.application(db, { project: p, loc }, { beneficiary_id: ben, status: 'invented' }),
      SQLSTATE.checkViolation,
      /applications_status_check/,
    );
  });
});

describe('client_uuid uniqueness on every offline record', () => {
  it.each(['activities', 'issues', 'expense_claims', 'dawah_classes', 'followup_evaluations'])(
    '%s.client_uuid is unique',
    async (table) => {
      const p = await f.project(db);
      const u = await f.user(db);
      const clientUuid = randomUUID();
      const ben = await f.beneficiary(db, loc);
      const vUser = await f.volunteerUser(db);
      const vol = await f.volunteer(db, loc, vUser);
      const row = () => {
        switch (table) {
          case 'activities':
            return {
              id: randomUUID(),
              project_id: p.id,
              type: 'visit',
              done_by: u,
              done_at: new Date(),
              client_uuid: clientUuid,
            };
          case 'issues':
            return {
              id: randomUUID(),
              project_id: p.id,
              type_code: 'other',
              description: 'নমুনা',
              raised_by: u,
              client_uuid: clientUuid,
            };
          case 'expense_claims':
            return {
              id: randomUUID(),
              project_id: p.id,
              volunteer_id: vol,
              client_uuid: clientUuid,
            };
          case 'dawah_classes':
            return {
              id: randomUUID(),
              project_id: p.id,
              daee_user_id: u,
              held_on: '2026-10-11',
              client_uuid: clientUuid,
            };
          default:
            return {
              id: randomUUID(),
              beneficiary_id: ben,
              evaluated_by: u,
              evaluated_at: new Date(),
              method: 'phone',
              client_uuid: clientUuid,
            };
        }
      };
      await f.insert(db, table, row());
      await expectSqlError(
        f.insert(db, table, row()),
        SQLSTATE.uniqueViolation,
        new RegExp(`${table}_client_uuid_key`),
      );
    },
  );

  it('stock_movements.client_uuid is unique', async () => {
    const p = await f.project(db);
    const vol = await f.volunteer(db, loc, await f.volunteerUser(db));
    const clientUuid = randomUUID();
    const row = () => ({
      id: randomUUID(),
      project_id: p.id,
      volunteer_id: vol,
      item: 'package',
      kind: 'sent',
      quantity: 10,
      client_uuid: clientUuid,
    });
    await f.insert(db, 'stock_movements', row());
    await expectSqlError(
      f.insert(db, 'stock_movements', row()),
      SQLSTATE.uniqueViolation,
      /stock_movements_client_uuid_key/,
    );
  });
});

describe('payments', () => {
  async function claim() {
    const p = await f.project(db);
    const vol = await f.volunteer(db, loc, await f.volunteerUser(db));
    const claimId = await f.insert(db, 'expense_claims', {
      id: randomUUID(),
      project_id: p.id,
      volunteer_id: vol,
    });
    await f.referenceCode(db, 'payment_method', 'bkash');
    return { p, claimId };
  }
  const payment = (projectId: string, over: Record<string, unknown>) =>
    f.insert(db, 'payments', {
      id: randomUUID(),
      project_id: projectId,
      type: 'volunteer_reimbursement',
      paid_on: '2026-10-11',
      amount: 500,
      method_code: 'bkash',
      transaction_id: randomUUID().toUpperCase(),
      recorded_by: null,
      ...over,
    });

  it('transaction_id is unique', async () => {
    const { p, claimId } = await claim();
    const u = await f.user(db);
    const tx = 'TRX-' + randomUUID().toUpperCase();
    await payment(p.id, { expense_claim_id: claimId, transaction_id: tx, recorded_by: u });
    const other = await claim();
    await expectSqlError(
      payment(other.p.id, { expense_claim_id: other.claimId, transaction_id: tx, recorded_by: u }),
      SQLSTATE.uniqueViolation,
      /payments_transaction_id_key/,
    );
  });

  it('a claim is paid only once', async () => {
    const { p, claimId } = await claim();
    const u = await f.user(db);
    await payment(p.id, { expense_claim_id: claimId, recorded_by: u });
    await expectSqlError(
      payment(p.id, { expense_claim_id: claimId, recorded_by: u }),
      SQLSTATE.uniqueViolation,
      /payments_expense_claim_id_key/,
    );
  });

  it('a transaction id may be left empty only on a cash payment', async () => {
    const { p, claimId } = await claim();
    const u = await f.user(db);
    await expectSqlError(
      payment(p.id, { expense_claim_id: claimId, recorded_by: u, transaction_id: null }),
      SQLSTATE.checkViolation,
      /payments_transaction_id_check/,
    );
    await f.referenceCode(db, 'payment_method', 'cash');
    await payment(p.id, {
      expense_claim_id: claimId,
      recorded_by: u,
      method_code: 'cash',
      transaction_id: null,
    });
    for (const id of ['', 'trx 1', 'abc'])
      await expectSqlError(
        payment(p.id, { expense_claim_id: claimId, recorded_by: u, transaction_id: id }),
        SQLSTATE.checkViolation,
        /payments_transaction_id_check/,
      );
    // two cash payments without an id do not collide on the unique index
    const other = await claim();
    await payment(other.p.id, {
      expense_claim_id: other.claimId,
      recorded_by: u,
      method_code: 'cash',
      transaction_id: null,
    });
  });

  it('amount must be positive and the method a reference code', async () => {
    const { p, claimId } = await claim();
    const u = await f.user(db);
    await expectSqlError(
      payment(p.id, { expense_claim_id: claimId, recorded_by: u, amount: 0 }),
      SQLSTATE.checkViolation,
      /payments_amount_check/,
    );
    await expectSqlError(
      payment(p.id, { expense_claim_id: claimId, recorded_by: u, method_code: 'cheque' }),
      SQLSTATE.foreignKeyViolation,
    );
  });
});

describe('expense claims', () => {
  async function claimOf(status?: string) {
    const p = await f.project(db);
    const vol = await f.volunteer(db, loc, await f.volunteerUser(db));
    return f.insert(db, 'expense_claims', {
      id: randomUUID(),
      project_id: p.id,
      volunteer_id: vol,
      ...(status ? { status } : {}),
    });
  }
  const item = (claimId: string, over: Record<string, unknown>) =>
    f.insert(db, 'expense_items', {
      id: randomUUID(),
      expense_claim_id: claimId,
      category_code: 'transport',
      amount: 500,
      ...over,
    });

  it('starts as a draft and takes the states of its cycle, and no other', async () => {
    const draft = await claimOf();
    const { rows } = await db.query(
      'SELECT status, submitted_at FROM expense_claims WHERE id = $1',
      [draft],
    );
    expect(rows).toEqual([{ status: 'draft', submitted_at: null }]);
    for (const status of ['submitted', 'returned', 'verified', 'paid', 'rejected'])
      await claimOf(status);
    await expectSqlError(
      claimOf('approved'),
      SQLSTATE.checkViolation,
      /expense_claims_status_check/,
    );
  });

  it('lets a verifier lower an item with a reason, never raise it', async () => {
    const claimId = await claimOf('submitted');
    await item(claimId, { verified_amount: 400, verified_reason: 'the voucher shows 400' });
    await item(claimId, { verified_amount: 500 });
    await item(claimId, { verified_amount: 0, verified_reason: 'no voucher and no reason' });
    await expectSqlError(
      item(claimId, { verified_amount: 600 }),
      SQLSTATE.checkViolation,
      /expense_items_verified_amount_check/,
    );
    await expectSqlError(
      item(claimId, { verified_amount: 400 }),
      SQLSTATE.checkViolation,
      /expense_items_verified_reason_check/,
    );
    await expectSqlError(
      item(claimId, { verified_amount: -1, verified_reason: 'below zero' }),
      SQLSTATE.checkViolation,
      /expense_items_verified_amount_check/,
    );
  });

  it('keeps a verified total of zero or more', async () => {
    const p = await f.project(db);
    const vol = await f.volunteer(db, loc, await f.volunteerUser(db));
    const claim = (verified_total: number | null) =>
      f.insert(db, 'expense_claims', {
        id: randomUUID(),
        project_id: p.id,
        volunteer_id: vol,
        status: 'verified',
        verified_total,
      });
    await claim(0);
    await claim(null);
    await expectSqlError(claim(-1), SQLSTATE.checkViolation, /expense_claims_verified_total_check/);
  });
});

describe('budget ledger', () => {
  const row = (projectId: string, over: Record<string, unknown> = {}) =>
    f.insert(db, 'budget_ledger', {
      id: randomUUID(),
      project_id: projectId,
      bucket: 'allocated',
      amount: 1000,
      reference_type: 'project',
      reference_id: projectId,
      ...over,
    });

  it('reverses a row at most once', async () => {
    const p = await f.project(db);
    const first = await row(p.id);
    await row(p.id, { amount: -1000, reverses_id: first });
    await expectSqlError(
      row(p.id, { amount: -1000, reverses_id: first }),
      SQLSTATE.uniqueViolation,
      /budget_ledger_reverses_id_key/,
    );
  });

  it('lets a reversing row only cancel the row it names', async () => {
    const p = await f.project(db);
    const other = await f.project(db);
    const first = await row(p.id);
    for (const over of [
      { amount: -900 },
      { amount: 1000 },
      { project_id: other.id },
      { bucket: 'approved' },
      { reference_type: 'opening' },
    ])
      await expectSqlError(
        row(p.id, { amount: -1000, reverses_id: first, ...over }),
        SQLSTATE.checkViolation,
        /budget_ledger_reversal_check/,
      );
    const reversal = await row(p.id, { amount: -1000, reverses_id: first });
    // a reversal is never itself reversed: the original is written again instead
    await expectSqlError(
      row(p.id, { amount: 1000, reverses_id: reversal }),
      SQLSTATE.checkViolation,
      /budget_ledger_reversal_check/,
    );
  });

  it('refuses a zero amount', async () => {
    const p = await f.project(db);
    await expectSqlError(
      row(p.id, { amount: 0 }),
      SQLSTATE.checkViolation,
      /budget_ledger_amount_check/,
    );
  });

  it('refers to an application or an opening entry, and to nothing it does not know', async () => {
    const p = await f.project(db);
    await row(p.id, {
      bucket: 'approved',
      reference_type: 'application',
      reference_id: randomUUID(),
    });
    await row(p.id, { reference_type: 'opening' });
    await expectSqlError(
      row(p.id, { reference_type: 'invoice' }),
      SQLSTATE.checkViolation,
      /budget_ledger_reference_type_check/,
    );
  });
});

describe('Qurbani animals', () => {
  it('a cow has 7 shares, a goat 1', async () => {
    const p = await f.project(db);
    await expectSqlError(
      f.insert(db, 'animals', {
        id: randomUUID(),
        project_id: p.id,
        type: 'cow',
        number: 1,
        total_shares: 5,
      }),
      SQLSTATE.checkViolation,
      /animals_total_shares_check/,
    );
  });

  it('allocated status and assigned volunteer go together; numbers are unique per project and type', async () => {
    const p = await f.project(db);
    await expectSqlError(
      f.insert(db, 'animals', {
        id: randomUUID(),
        project_id: p.id,
        type: 'goat',
        number: 1,
        total_shares: 1,
        status: 'allocated',
      }),
      SQLSTATE.checkViolation,
      /animals_allocated_check/,
    );
    await f.insert(db, 'animals', {
      id: randomUUID(),
      project_id: p.id,
      type: 'goat',
      number: 2,
      total_shares: 1,
    });
    await expectSqlError(
      f.insert(db, 'animals', {
        id: randomUUID(),
        project_id: p.id,
        type: 'goat',
        number: 2,
        total_shares: 1,
      }),
      SQLSTATE.uniqueViolation,
      /animals_project_id_type_number_key/,
    );
  });
});

describe('registration drafts and contact changes', () => {
  const draft = (over: Record<string, unknown> = {}) =>
    f.insert(db, 'registration_drafts', {
      id: randomUUID(),
      mobile: f.fakeMobile(),
      email: `d${randomUUID().slice(0, 8)}@example.org`,
      expires_at: new Date(Date.now() + 86_400_000),
      ...over,
    });

  /** Both channels verified, as a draft that holds a token. */
  const both = () => ({ mobile_verified_at: new Date(), email_verified_at: new Date() });

  it('a draft may start without contacts; a channel is verified only with its address, a token only with both; at most 6 sends', async () => {
    await expect(draft({ mobile: null, email: null })).resolves.toBeTruthy();
    await expectSqlError(
      draft({ mobile: null, mobile_verified_at: new Date() }),
      SQLSTATE.checkViolation,
      /registration_drafts_mobile_verified_check/,
    );
    await expectSqlError(
      draft({ email: null, email_verified_at: new Date() }),
      SQLSTATE.checkViolation,
      /registration_drafts_email_verified_check/,
    );
    await expectSqlError(
      draft({ verified_at: new Date(), mobile_verified_at: new Date() }),
      SQLSTATE.checkViolation,
      /registration_drafts_channels_check/,
    );
    await expect(
      draft({ verified_at: new Date(), token_hash: 'h', ...both() }),
    ).resolves.toBeTruthy();
    await expectSqlError(
      draft({ otp_sends: 7 }),
      SQLSTATE.checkViolation,
      /registration_drafts_otp_sends_check/,
    );
    await expect(draft({ otp_sends: 6 })).resolves.toBeTruthy();
  });

  it('a draft defaults to a volunteer with no codes sent yet', async () => {
    const id = await draft();
    const row = (await db.query('SELECT * FROM registration_drafts WHERE id = $1', [id])).rows[0];
    expect(row).toMatchObject({
      kind: 'volunteer',
      otp_sends: 0,
      verified_at: null,
      mobile_verified_at: null,
      email_verified_at: null,
    });
    await expect(draft({ kind: 'staff' })).resolves.toBeTruthy();
  });

  it('refuses an unknown kind, a bad mobile and an upper-case email', async () => {
    await expectSqlError(
      draft({ kind: 'system' }),
      SQLSTATE.checkViolation,
      /registration_drafts_kind_check/,
    );
    await expectSqlError(
      draft({ mobile: '12345' }),
      SQLSTATE.checkViolation,
      /registration_drafts_mobile_format/,
    );
    await expectSqlError(
      draft({ email: 'Upper@example.org' }),
      SQLSTATE.checkViolation,
      /registration_drafts_email_lower_check/,
    );
  });

  it('the token goes with the verification and the submitted user with the submit time', async () => {
    await expectSqlError(
      draft({ token_hash: 'h' }),
      SQLSTATE.checkViolation,
      /registration_drafts_verified_check/,
    );
    await expectSqlError(
      draft({ submitted_at: new Date() }),
      SQLSTATE.checkViolation,
      /registration_drafts_submitted_check/,
    );
    const u = await f.volunteerUser(db);
    await expectSqlError(
      draft({
        token_hash: 'h',
        verified_at: new Date(),
        ...both(),
        submitted_user_id: u,
        submitted_at: new Date(),
      }),
      SQLSTATE.checkViolation,
      /registration_drafts_token_spent_check/,
    );
    await expect(
      draft({ verified_at: new Date(), ...both(), submitted_user_id: u, submitted_at: new Date() }),
    ).resolves.toBeTruthy();
  });

  it('the purge removes expired unsubmitted drafts with their photo rows and nothing else', async () => {
    const photo = (kind = 'profile_photo') =>
      f.insert(db, 'files', {
        id: randomUUID(),
        bucket: 'profiles',
        object_key: `purge/${randomUUID()}.jpg`,
        kind,
        mime: 'image/jpeg',
        size_bytes: 10,
        sha256: randomUUID().replace(/-/g, '').padEnd(64, '0'),
        source: 'camera',
      });
    const past = new Date(Date.now() - 60_000);
    const [p1, p2, p3, p4, p5] = [
      await photo(),
      await photo('nid_photo'),
      await photo(),
      await photo(),
      await photo('nid_photo'),
    ];
    // the NID back goes with the draft too
    const expired = await draft({
      expires_at: past,
      photo_file_id: p1,
      nid_photo_file_id: p2,
      nid_photo_back_file_id: p5,
    });
    const live = await draft({ photo_file_id: p3 });
    const u = await f.volunteerUser(db);
    const submitted = await draft({
      expires_at: past,
      verified_at: past,
      ...both(),
      submitted_user_id: u,
      submitted_at: past,
      photo_file_id: p4,
    });
    const keys = (
      await db.query('SELECT bucket, object_key FROM purge_expired_registration_drafts(100)')
    ).rows;
    const left = async (table: string, ids: string[]) =>
      (await db.query(`SELECT id FROM ${table} WHERE id = ANY($1)`, [ids])).rows.map((r) => r.id);
    expect(keys).toHaveLength(3);
    expect(keys.every((k) => k.bucket === 'profiles')).toBe(true);
    expect(await left('registration_drafts', [expired, live, submitted])).toEqual(
      expect.arrayContaining([live, submitted]),
    );
    expect(await left('registration_drafts', [expired])).toEqual([]);
    expect((await left('files', [p1, p2, p3, p4, p5])).sort()).toEqual([p3, p4].sort());
  });

  it('a discarded photo stays while a draft or a volunteer holds it as the NID back', async () => {
    const photo = () =>
      f.insert(db, 'files', {
        id: randomUUID(),
        bucket: 'profiles',
        object_key: `discard/${randomUUID()}.jpg`,
        kind: 'nid_photo',
        mime: 'image/jpeg',
        size_bytes: 10,
        sha256: randomUUID().replace(/-/g, '').padEnd(64, '0'),
        source: 'gallery',
      });
    const onDraft = await photo();
    await draft({ nid_photo_back_file_id: onDraft });
    const onVolunteer = await photo();
    const tree = await f.locationTree(db);
    const v = await f.volunteer(db, tree, await f.volunteerUser(db));
    await db.query('UPDATE volunteers SET nid_photo_back_file_id = $1 WHERE id = $2', [
      onVolunteer,
      v,
    ]);
    const loose = await photo();
    const discard = async (id: string) =>
      (await db.query('SELECT object_key FROM discard_registration_photo($1)', [id])).rows.length;
    expect(await discard(onDraft)).toBe(0);
    expect(await discard(onVolunteer)).toBe(0);
    expect(await discard(loose)).toBe(1);
  });

  it('otp_codes accept contact_change and still refuse an unknown purpose', async () => {
    const otp = (purpose: string) =>
      f.insert(db, 'otp_codes', {
        id: randomUUID(),
        purpose,
        channel: 'sms',
        address_hash: 'h',
        code_hash: 'c',
        expires_at: new Date(),
      });
    await expect(otp('contact_change')).resolves.toBeTruthy();
    await expectSqlError(otp('login'), SQLSTATE.checkViolation, /otp_codes_purpose_check/);
  });

  it('file_links accept the entity user and still refuse an unknown entity', async () => {
    const file = await f.insert(db, 'files', {
      id: randomUUID(),
      bucket: 'profiles',
      object_key: `test/${randomUUID()}.jpg`,
      kind: 'profile_photo',
      mime: 'image/jpeg',
      size_bytes: 10,
      sha256: 'a'.repeat(64),
      source: 'gallery',
    });
    const link = (entity: string) =>
      f.insert(db, 'file_links', {
        id: randomUUID(),
        file_id: file,
        entity_type: entity,
        entity_id: randomUUID(),
        slot: 'photo',
      });
    await expect(link('user')).resolves.toBeTruthy();
    await expectSqlError(link('donor'), SQLSTATE.checkViolation, /file_links_entity_type_check/);
  });
});

describe('other uniques', () => {
  it('users: mobile and email unique, at most one system owner', async () => {
    const mobile = f.fakeMobile();
    await f.volunteerUser(db, mobile);
    await expectSqlError(f.volunteerUser(db, mobile), SQLSTATE.uniqueViolation, /users_mobile_key/);
    await f.user(db, { email: 'same@example.org' });
    await expectSqlError(
      f.user(db, { email: 'same@example.org' }),
      SQLSTATE.uniqueViolation,
      /users_email_key/,
    );
    await f.user(db, { is_system_owner: true });
    await expectSqlError(
      f.user(db, { is_system_owner: true }),
      SQLSTATE.uniqueViolation,
      /users_is_system_owner_key/,
    );
  });

  it('volunteers: one volunteer per user and NID unique among volunteers', async () => {
    const u = await f.volunteerUser(db);
    const nid = f.fakeNid();
    await f.volunteer(db, loc, u, { nid });
    await expectSqlError(
      f.volunteer(db, loc, await f.volunteerUser(db), { nid }),
      SQLSTATE.uniqueViolation,
      /volunteers_nid_key/,
    );
    await expectSqlError(
      f.volunteer(db, loc, u),
      SQLSTATE.uniqueViolation,
      /volunteers_user_id_key/,
    );
  });

  it('class attendance: one row per class, beneficiary and family member, also when the member is null', async () => {
    const p = await f.project(db);
    const u = await f.user(db);
    const ben = await f.beneficiary(db, loc);
    const cls = await f.insert(db, 'dawah_classes', {
      id: randomUUID(),
      project_id: p.id,
      daee_user_id: u,
      held_on: '2026-10-11',
    });
    await f.insert(db, 'class_attendance', {
      id: randomUUID(),
      class_id: cls,
      beneficiary_id: ben,
      present: true,
    });
    await expectSqlError(
      f.insert(db, 'class_attendance', {
        id: randomUUID(),
        class_id: cls,
        beneficiary_id: ben,
        present: true,
      }),
      SQLSTATE.uniqueViolation,
    );
    await expectSqlError(
      f.insert(db, 'class_attendance', {
        id: randomUUID(),
        class_id: cls,
        beneficiary_id: await f.beneficiary(db, loc),
        present: false,
      }),
      SQLSTATE.checkViolation,
      /class_attendance_absence_check/,
    );
  });

  it('locations: code unique; the kind must fit the level; divisions have no parent', async () => {
    await expectSqlError(
      f.insert(db, 'locations', {
        id: randomUUID(),
        level: 'division',
        kind: 'division',
        code: (await db.query('SELECT code FROM locations LIMIT 1')).rows[0].code,
        name_bn: 'ক',
        name_en: 'K',
      }),
      SQLSTATE.uniqueViolation,
      /locations_code_key/,
    );
    await expectSqlError(
      f.insert(db, 'locations', {
        id: randomUUID(),
        parent_id: loc.district,
        level: 'upazila',
        kind: 'pourosova',
        code: 'T-kind',
        name_bn: 'ক',
        name_en: 'K',
      }),
      SQLSTATE.checkViolation,
      /locations_kind_level_check/,
    );
    await expect(
      f.insert(db, 'locations', {
        id: randomUUID(),
        parent_id: loc.district,
        level: 'upazila',
        kind: 'city_corporation',
        code: 'T-cc',
        name_bn: 'সিটি কর্পোরেশন',
        name_en: 'City Corporation',
      }),
    ).resolves.toBeTruthy();
    await expectSqlError(
      f.insert(db, 'locations', {
        id: randomUUID(),
        level: 'district',
        kind: 'district',
        code: 'T-orphan',
        name_bn: 'ক',
        name_en: 'K',
      }),
      SQLSTATE.checkViolation,
      /locations_division_root_check/,
    );
  });

  it('files: deleted_at only for exports', async () => {
    await expectSqlError(
      f.insert(db, 'files', {
        id: randomUUID(),
        bucket: 'photos',
        object_key: randomUUID(),
        kind: 'evidence',
        mime: 'image/jpeg',
        size_bytes: 10,
        sha256: 'ab',
        source: 'camera',
        deleted_at: new Date(),
      }),
      SQLSTATE.checkViolation,
      /files_deleted_export_check/,
    );
  });
});

describe('rules versions, the consent log, team consent and the application counter', () => {
  async function assignment() {
    const p = await f.project(db);
    const owner = await f.user(db);
    const v = await f.volunteer(db, loc, await f.volunteerUser(db));
    const pv = await f.insert(db, 'project_volunteers', {
      id: randomUUID(),
      project_id: p.id,
      volunteer_id: v,
      region_location_id: loc.division,
      permission_set: 'application_distribution',
      assigned_by: owner,
    });
    return { project: p.id, owner, volunteer: v, assignment: pv };
  }

  it('the application counter and the rules version never go below zero', async () => {
    const a = await assignment();
    await expectSqlError(
      db.query('UPDATE project_volunteers SET applications_counted = -1 WHERE id = $1', [
        a.assignment,
      ]),
      SQLSTATE.checkViolation,
      /project_volunteers_applications_counted_check/,
    );
    await expectSqlError(
      db.query('UPDATE projects SET rules_version = -1 WHERE id = $1', [a.project]),
      SQLSTATE.checkViolation,
      /projects_rules_version_check/,
    );
  });

  it('a team membership has a consent state of its own, pending at first', async () => {
    const a = await assignment();
    const member = await f.volunteer(db, loc, await f.volunteerUser(db), { type: 'team_member' });
    const team = await f.insert(db, 'volunteer_teams', {
      id: randomUUID(),
      project_id: a.project,
      lead_volunteer_id: a.volunteer,
      member_volunteer_id: member,
    });
    const row = await db.query('SELECT consent_status FROM volunteer_teams WHERE id = $1', [team]);
    expect(row.rows[0].consent_status).toBe('pending');
    await expectSqlError(
      db.query(`UPDATE volunteer_teams SET consent_status = 'maybe' WHERE id = $1`, [team]),
      SQLSTATE.checkViolation,
      /volunteer_teams_consent_status_check/,
    );
  });

  it('a rules version is unique per project and kept for good', async () => {
    const a = await assignment();
    const version = { project_id: a.project, version: 1, texts: '{}', created_by: a.owner };
    await f.insert(db, 'project_rules_versions', { id: randomUUID(), ...version });
    await expectSqlError(
      f.insert(db, 'project_rules_versions', { id: randomUUID(), ...version }),
      SQLSTATE.uniqueViolation,
      /project_rules_versions_project_id_version_key/,
    );
    await expectSqlError(
      db.query('UPDATE project_rules_versions SET texts = $1', ['{"x":1}']),
      SQLSTATE.insufficientPrivilege,
      /append_only_table/,
    );
  });

  it('a consent belongs to one assignment or one membership, with a known decision and parts', async () => {
    const a = await assignment();
    await f.insert(db, 'project_rules_versions', {
      id: randomUUID(),
      project_id: a.project,
      version: 1,
      texts: '{}',
      created_by: a.owner,
    });
    const consent = (over: Record<string, unknown>) =>
      f.insert(db, 'project_consents', {
        id: randomUUID(),
        project_id: a.project,
        volunteer_id: a.volunteer,
        project_volunteer_id: a.assignment,
        rules_version: 1,
        decision: 'accepted',
        parts: ['volunteer_duties', 'misconduct'],
        created_by: a.owner,
        ...over,
      });
    await expect(consent({})).resolves.toBeTruthy();
    await expectSqlError(
      consent({ project_volunteer_id: null }),
      SQLSTATE.checkViolation,
      /project_consents_one_link_check/,
    );
    await expectSqlError(
      consent({ decision: 'pending' }),
      SQLSTATE.checkViolation,
      /project_consents_decision_check/,
    );
    await expectSqlError(
      consent({ parts: ['volunteer_duties', 'anything'] }),
      SQLSTATE.checkViolation,
      /project_consents_parts_check/,
    );
    await expectSqlError(
      db.query('DELETE FROM project_consents'),
      SQLSTATE.insufficientPrivilege,
      /append_only_table/,
    );
    await expectSqlError(
      db.query('TRUNCATE project_consents, project_rules_versions'),
      SQLSTATE.insufficientPrivilege,
      /append_only_table/,
    );
  });

  it('a consent names the volunteer and project of its own assignment and a saved version', async () => {
    const a = await assignment();
    const other = await assignment();
    await f.insert(db, 'project_rules_versions', {
      id: randomUUID(),
      project_id: a.project,
      version: 1,
      texts: '{}',
      created_by: a.owner,
    });
    const consent = (over: Record<string, unknown>) =>
      f.insert(db, 'project_consents', {
        id: randomUUID(),
        project_id: a.project,
        volunteer_id: a.volunteer,
        project_volunteer_id: a.assignment,
        rules_version: 1,
        decision: 'refused',
        created_by: a.owner,
        ...over,
      });
    // another volunteer's assignment, or another project's
    await expectSqlError(
      consent({ volunteer_id: other.volunteer }),
      SQLSTATE.foreignKeyViolation,
      /project_consent_link/,
    );
    await expectSqlError(
      consent({ project_volunteer_id: other.assignment }),
      SQLSTATE.foreignKeyViolation,
      /project_consent_link/,
    );
    // a version the project never saved
    await expectSqlError(
      consent({ rules_version: 2 }),
      SQLSTATE.foreignKeyViolation,
      /project_consent_version/,
    );
    // a team member consents on their own membership, not on the lead's
    const member = await f.volunteer(db, loc, await f.volunteerUser(db), { type: 'team_member' });
    const team = await f.insert(db, 'volunteer_teams', {
      id: randomUUID(),
      project_id: a.project,
      lead_volunteer_id: a.volunteer,
      member_volunteer_id: member,
    });
    await expect(
      consent({ project_volunteer_id: null, volunteer_team_id: team, volunteer_id: member }),
    ).resolves.toBeTruthy();
    await expectSqlError(
      consent({ project_volunteer_id: null, volunteer_team_id: team }),
      SQLSTATE.foreignKeyViolation,
      /project_consent_link/,
    );
  });
});

describe('official accounts', () => {
  it('stores a job ID in capitals, unique, and never one that reads as a mobile number', async () => {
    await expect(f.user(db, { job_id: 'CON-0001' })).resolves.toBeTruthy();
    await expectSqlError(
      f.user(db, { job_id: 'CON-0001' }),
      SQLSTATE.uniqueViolation,
      /users_job_id_key/,
    );
    for (const bad of ['con-0002', 'CON 0002', '017-1234-5678', '8801712345678'])
      await expectSqlError(
        f.user(db, { job_id: bad }),
        SQLSTATE.checkViolation,
        /users_job_id_check/,
      );
    // a volunteer has no job ID
    await expectSqlError(
      f.user(db, { kind: 'volunteer', email: null, mobile: f.fakeMobile(), job_id: 'CON-0003' }),
      SQLSTATE.checkViolation,
      /users_job_id_check/,
    );
  });

  it('makes a staff row without an affiliation department staff; a unit only outside it', async () => {
    const staff = await f.user(db);
    const row = await db.query('SELECT affiliation FROM users WHERE id = $1', [staff]);
    expect(row.rows[0].affiliation).toBe('department');
    const volunteer = await f.volunteerUser(db);
    const v = await db.query('SELECT affiliation FROM users WHERE id = $1', [volunteer]);
    expect(v.rows[0].affiliation).toBeNull();
    await expect(
      f.user(db, { affiliation: 'external', affiliation_unit: 'সহযোগী সংস্থা' }),
    ).resolves.toBeTruthy();
    await expectSqlError(
      f.user(db, { affiliation: 'external' }),
      SQLSTATE.checkViolation,
      /users_affiliation_unit_check/,
    );
    await expectSqlError(
      f.user(db, { affiliation: 'department', affiliation_unit: 'আইটি' }),
      SQLSTATE.checkViolation,
      /users_affiliation_unit_check/,
    );
    await expectSqlError(
      f.user(db, { affiliation: 'partner', affiliation_unit: 'আইটি' }),
      SQLSTATE.checkViolation,
      /users_affiliation_check/,
    );
  });

  it('never lets an official report to themself', async () => {
    const id = randomUUID();
    await expectSqlError(
      f.user(db, { id, supervisor_user_id: id }),
      SQLSTATE.checkViolation,
      /users_supervisor_check/,
    );
  });

  it('keeps one open link per account and every link for good', async () => {
    const official = await f.user(db, { state: 'pending' });
    const link = () =>
      db.query(
        `INSERT INTO account_invitations (id, user_id, token_hash, expires_at, created_by) VALUES ($1, $2, $3, now() + interval '72 hours', $2) RETURNING id`,
        [randomUUID(), official, randomUUID()],
      );
    const first = (await link()).rows[0].id as string;
    await expectSqlError(link(), SQLSTATE.uniqueViolation, /account_invitations_user_id_open_key/);
    await db.query('UPDATE account_invitations SET revoked_at = now() WHERE id = $1', [first]);
    await expect(link()).resolves.toBeTruthy();
    await expectSqlError(
      db.query('DELETE FROM account_invitations WHERE id = $1', [first]),
      SQLSTATE.insufficientPrivilege,
      /append_only_table/,
    );
  });
});

describe('nisab versions', () => {
  const add = (setBy: string, effectiveFrom: string) =>
    db.query(
      `INSERT INTO nisab_versions (id, value, effective_from, set_by) VALUES ($1, 98500, $2, $3) RETURNING id`,
      [randomUUID(), effectiveFrom, setBy],
    );

  it('keeps one live version per date; a withdrawn one frees its date', async () => {
    const pm = await f.user(db);
    const first = (await add(pm, '2031-03-01')).rows[0].id as string;
    await expectSqlError(
      add(pm, '2031-03-01'),
      SQLSTATE.uniqueViolation,
      /nisab_versions_effective_from_key/,
    );
    await db.query(
      `UPDATE nisab_versions SET withdrawn_at = now(), withdrawn_by = $2, withdraw_reason = 'ভুল তারিখ' WHERE id = $1`,
      [first, pm],
    );
    const again = await add(pm, '2031-03-01');
    expect(again.rows).toHaveLength(1);
    expect(again.rows[0].id).not.toBe(first);
  });

  it('never withdraws a version that is already in effect', async () => {
    const pm = await f.user(db);
    const id = (await add(pm, '2020-01-01')).rows[0].id as string;
    await expectSqlError(
      db.query(
        `UPDATE nisab_versions SET withdrawn_at = now(), withdrawn_by = $2, withdraw_reason = 'ভুল' WHERE id = $1`,
        [id, pm],
      ),
      SQLSTATE.restrictViolation,
      /in effect is never withdrawn/,
    );
  });

  it('sets the withdrawal columns together', async () => {
    const pm = await f.user(db);
    const id = (await add(pm, '2031-04-01')).rows[0].id as string;
    await expectSqlError(
      db.query('UPDATE nisab_versions SET withdrawn_at = now() WHERE id = $1', [id]),
      SQLSTATE.checkViolation,
      /nisab_versions_withdrawal_check/,
    );
  });

  it('never changes or deletes a version, and writes a withdrawal once', async () => {
    const pm = await f.user(db);
    const id = (await add(pm, '2031-05-01')).rows[0].id as string;
    await expectSqlError(
      db.query('UPDATE nisab_versions SET value = 1 WHERE id = $1', [id]),
      SQLSTATE.restrictViolation,
      /never changes/,
    );
    await expectSqlError(
      db.query("UPDATE nisab_versions SET effective_from = '2031-05-02' WHERE id = $1", [id]),
      SQLSTATE.restrictViolation,
      /never changes/,
    );
    await expectSqlError(
      db.query('DELETE FROM nisab_versions WHERE id = $1', [id]),
      SQLSTATE.restrictViolation,
      /never deleted/,
    );
    await db.query(
      `UPDATE nisab_versions SET withdrawn_at = now(), withdrawn_by = $2, withdraw_reason = 'ভুল অংক' WHERE id = $1`,
      [id, pm],
    );
    await expectSqlError(
      db.query(`UPDATE nisab_versions SET withdraw_reason = 'অন্য কারণ' WHERE id = $1`, [id]),
      SQLSTATE.restrictViolation,
      /never changes/,
    );
  });
});

describe('upload sessions of the chunked upload', () => {
  const session = async () => {
    const userId = await f.volunteerUser(db);
    const id = randomUUID();
    await db.query(
      `INSERT INTO upload_sessions (id, user_id, declared, client_uuid, bucket, object_key, part_count, expires_at)
       VALUES ($1, $2, '{"size": 600000}', $3, 'photos', $4, 3, now() + interval '1 hour')`,
      [id, userId, randomUUID(), `p/a/photo/${id}.jpg`],
    );
    return { id, userId };
  };

  it('records the parts, bytes and expiry of an upload, but never moves its target or deletes it', async () => {
    const { id } = await session();
    await db.query(
      `UPDATE upload_sessions SET parts_received = '{1,2}', bytes_received = 524288,
       expires_at = now() + interval '1 hour' WHERE id = $1`,
      [id],
    );
    const stored = await db.query(
      'SELECT parts_received, bytes_received FROM upload_sessions WHERE id = $1',
      [id],
    );
    expect(stored.rows[0]).toEqual({ parts_received: [1, 2], bytes_received: '524288' });
    await expectSqlError(
      db.query('UPDATE upload_sessions SET bytes_received = 600001 WHERE id = $1', [id]),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      db.query(`UPDATE upload_sessions SET object_key = 'elsewhere.jpg' WHERE id = $1`, [id]),
      SQLSTATE.insufficientPrivilege,
    );
    await expectSqlError(
      db.query('DELETE FROM upload_sessions WHERE id = $1', [id]),
      SQLSTATE.insufficientPrivilege,
    );
  });

  it('keeps one session per client id of a user, at most 80 parts, in a storage bucket', async () => {
    const { userId } = await session();
    const insert = (clientUuid: string, bucket: string, parts: number) =>
      db.query(
        `INSERT INTO upload_sessions (id, user_id, declared, client_uuid, bucket, object_key, part_count, expires_at)
         VALUES ($1, $2, '{}', $3, $4, 'k.jpg', $5, now())`,
        [randomUUID(), userId, clientUuid, bucket, parts],
      );
    const client = randomUUID();
    await insert(client, 'photos', 1);
    await expectSqlError(insert(client, 'photos', 1), SQLSTATE.uniqueViolation);
    await expectSqlError(insert(randomUUID(), 'photos', 81), SQLSTATE.checkViolation);
    await expectSqlError(insert(randomUUID(), 'uploads', 1), SQLSTATE.checkViolation);
  });
});

describe('the number table question type', () => {
  it('is a type a form field may have, and the migration back refuses while a form uses it', async () => {
    const { rows } = await db.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname IN ('form_fields_type_check', 'form_library_fields_type_check')`,
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.def).toContain("'number_table'");
    const down = readFileSync(
      join(import.meta.dirname, '../../prisma/migrations/20261026120000_number_table/down.sql'),
      'utf8',
    );
    await db.query('BEGIN');
    try {
      await db.query(
        `INSERT INTO form_library_fields (id, key, type, label_bn, label_en) VALUES ($1, $2, 'number_table', 'গবাদি পশু', 'Livestock')`,
        [randomUUID(), `livestock_${Date.now()}`],
      );
      await expect(db.query(down)).rejects.toThrow(/number_table down/);
    } finally {
      await db.query('ROLLBACK');
    }
  });
});

describe('the media referrals and works', () => {
  /** An approved application with its beneficiary, and a referral of it by a fresh official. */
  async function referral(over: Record<string, unknown> = {}) {
    const project = await f.project(db);
    const beneficiaryId = await f.beneficiary(db, loc);
    const applicationId = await f.application(
      db,
      { project, loc },
      { status: 'approved', beneficiary_id: beneficiaryId },
    );
    const referrer = await f.user(db);
    const id = randomUUID();
    await db.query(
      `INSERT INTO media_referrals (id, application_id, beneficiary_id, project_id, referred_by, priority, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, applicationId, beneficiaryId, project.id, referrer, over.priority ?? 'high', 'নোট'],
    );
    return { id, applicationId, beneficiaryId, projectId: project.id, referrer };
  }
  async function accept(r: { id: string; referrer: string }) {
    await db.query(
      `UPDATE media_referrals SET state = 'accepted', decided_by = $2, decided_at = now() WHERE id = $1`,
      [r.id, r.referrer],
    );
  }
  async function work(referralId: string, stage = 'accepted') {
    await f.referenceCode(db, 'media_stage', stage);
    const id = randomUUID();
    await db.query(
      `INSERT INTO media_works (id, referral_id, title, stage_code) VALUES ($1, $2, 'কাজ', $3)`,
      [id, referralId, stage],
    );
    return id;
  }
  async function platform(code: string) {
    await db.query(
      `INSERT INTO reference_lists (id, list_key, code, label_bn, label_en, attributes)
       VALUES ($1, 'media_platform', $2, $2, $2, '{"kind": "youtube"}'::jsonb) ON CONFLICT (list_key, code) DO NOTHING`,
      [randomUUID(), code],
    );
  }

  it('keeps one referral per application, a known priority and a reason with each refusal', async () => {
    const r = await referral();
    await expectSqlError(
      db.query(
        `INSERT INTO media_referrals (id, application_id, beneficiary_id, project_id, referred_by, priority, note)
         VALUES ($1, $2, $3, $4, $5, 'normal', 'আবার')`,
        [randomUUID(), r.applicationId, r.beneficiaryId, r.projectId, r.referrer],
      ),
      SQLSTATE.uniqueViolation,
    );
    await expectSqlError(referral({ priority: 'urgent' }), SQLSTATE.checkViolation);
    // a refusal names its decider and its reason
    await expectSqlError(
      db.query(`UPDATE media_referrals SET state = 'rejected' WHERE id = $1`, [r.id]),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      db.query(
        `UPDATE media_referrals SET state = 'sent_back', decided_by = $2, decided_at = now(), decision_comment = ' ' WHERE id = $1`,
        [r.id, r.referrer],
      ),
      SQLSTATE.checkViolation,
    );
    await db.query(
      `UPDATE media_referrals SET state = 'accepted', decided_by = $2, decided_at = now() WHERE id = $1`,
      [r.id, r.referrer],
    );
  });

  it('takes only listed stages, production roles and platforms, one work per accepted referral', async () => {
    const r = await referral();
    // no work without an accepted referral
    await expectSqlError(work(randomUUID()), SQLSTATE.checkViolation);
    await expectSqlError(work(r.id), SQLSTATE.checkViolation);
    await accept(r);
    const workId = await work(r.id);
    // an accepted referral with a work stays accepted
    await expectSqlError(
      db.query(
        `UPDATE media_referrals SET state = 'rejected', decision_comment = 'না' WHERE id = $1`,
        [r.id],
      ),
      SQLSTATE.checkViolation,
    );
    // nothing is published or done before the final review
    await f.referenceCode(db, 'media_stage', 'published');
    await expectSqlError(
      db.query(`UPDATE media_works SET stage_code = 'published' WHERE id = $1`, [workId]),
      SQLSTATE.checkViolation,
    );
    for (const change of [
      "content_type = 'audio'",
      "script_state = 'lost'",
      'review_approved_at = now()',
    ])
      await expectSqlError(
        db.query(`UPDATE media_works SET ${change} WHERE id = $1`, [workId]),
        SQLSTATE.checkViolation,
      );
    await expectSqlError(work(r.id), SQLSTATE.uniqueViolation);
    await expectSqlError(
      db.query(`UPDATE media_works SET stage_code = 'nowhere' WHERE id = $1`, [workId]),
      SQLSTATE.foreignKeyViolation,
    );
    // a work on hold remembers the stage it was held at, and only then
    await f.referenceCode(db, 'media_stage', 'on_hold');
    await expectSqlError(
      db.query(`UPDATE media_works SET stage_code = 'on_hold' WHERE id = $1`, [workId]),
      SQLSTATE.checkViolation,
    );
    await f.referenceCode(db, 'media_role', 'cinematographer');
    const member = await f.user(db);
    await expectSqlError(
      db.query(
        `INSERT INTO media_work_members (id, work_id, user_id, roles) VALUES ($1, $2, $3, ARRAY['juggler'])`,
        [randomUUID(), workId, member],
      ),
      SQLSTATE.foreignKeyViolation,
    );
    await expectSqlError(
      db.query(
        `INSERT INTO media_work_members (id, work_id, user_id, roles) VALUES ($1, $2, $3, ARRAY[]::text[])`,
        [randomUUID(), workId, member],
      ),
      SQLSTATE.checkViolation,
    );
    const memberRow = randomUUID();
    await db.query(
      `INSERT INTO media_work_members (id, work_id, user_id, roles) VALUES ($1, $2, $3, ARRAY['cinematographer'])`,
      [memberRow, workId, member],
    );
    await expectSqlError(
      db.query(`UPDATE media_work_members SET roles = ARRAY['juggler'] WHERE id = $1`, [memberRow]),
      SQLSTATE.foreignKeyViolation,
    );
    await platform('test_youtube');
    // a published post has its https link and its date
    await expectSqlError(
      db.query(
        `INSERT INTO media_publications (id, work_id, platform_code, state) VALUES ($1, $2, 'test_youtube', 'published')`,
        [randomUUID(), workId],
      ),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      db.query(
        `INSERT INTO media_publications (id, work_id, platform_code, link) VALUES ($1, $2, 'test_youtube', 'javascript:alert(1)')`,
        [randomUUID(), workId],
      ),
      SQLSTATE.checkViolation,
    );
    await db.query(
      `INSERT INTO media_publications (id, work_id, platform_code, state, link, published_on)
       VALUES ($1, $2, 'test_youtube', 'published', 'https://youtu.be/dQw4w9WgXcQ', '2026-10-26')`,
      [randomUUID(), workId],
    );
    // a link is at most 500 characters
    await expectSqlError(
      db.query(
        `INSERT INTO media_publications (id, work_id, platform_code, link) VALUES ($1, $2, 'test_youtube', $3)`,
        [randomUUID(), workId, `https://youtu.be/${'a'.repeat(500)}`],
      ),
      SQLSTATE.checkViolation,
    );
    // comments and the history are never changed or removed
    const comment = randomUUID();
    await db.query(
      `INSERT INTO media_comments (id, work_id, author_id, body) VALUES ($1, $2, $3, 'ভালো')`,
      [comment, workId, member],
    );
    await expect(
      db.query(`UPDATE media_comments SET body = 'বদল' WHERE id = $1`, [comment]),
    ).rejects.toThrow();
    await expect(db.query(`DELETE FROM media_comments WHERE id = $1`, [comment])).rejects.toThrow();
  });

  it('keeps a system entry active and named', async () => {
    const id = randomUUID();
    await db.query(
      `INSERT INTO reference_lists (id, list_key, code, label_bn, label_en, is_system) VALUES ($1, 'media_stage', 'test_system', 'ক', 'A', true)`,
      [id],
    );
    // the labels change; the entry stays
    await db.query(`UPDATE reference_lists SET label_bn = 'খ' WHERE id = $1`, [id]);
    for (const change of ['active = false', "code = 'renamed'", 'is_system = false'])
      await expectSqlError(
        db.query(`UPDATE reference_lists SET ${change} WHERE id = $1`, [id]),
        SQLSTATE.checkViolation,
      );
    await expectSqlError(
      db.query(`DELETE FROM reference_lists WHERE id = $1`, [id]),
      SQLSTATE.checkViolation,
    );
  });

  it('ties a referral to its application, keeps the history, and the migration back refuses while a referral exists', async () => {
    const r = await referral();
    // the beneficiary and the project are the application's own, checked at commit
    const other = await f.beneficiary(db, loc);
    await db.query('BEGIN');
    await db.query(`UPDATE media_referrals SET beneficiary_id = $2 WHERE id = $1`, [r.id, other]);
    await expectSqlError(db.query('COMMIT'), SQLSTATE.checkViolation);
    const step = randomUUID();
    await db.query(
      `INSERT INTO media_events (id, referral_id, kind, actor_id) VALUES ($1, $2, 'referred', $3)`,
      [step, r.id, r.referrer],
    );
    await expect(
      db.query(`UPDATE media_events SET kind = 'accepted' WHERE id = $1`, [step]),
    ).rejects.toThrow();
    await expectSqlError(
      db.query(
        `INSERT INTO media_events (id, referral_id, kind, actor_id) VALUES ($1, $2, 'teleported', $3)`,
        [randomUUID(), r.id, r.referrer],
      ),
      SQLSTATE.checkViolation,
    );
    const down = readFileSync(
      join(import.meta.dirname, '../../prisma/migrations/20261026160000_media_team/down.sql'),
      'utf8',
    );
    await db.query('BEGIN');
    try {
      await expect(db.query(down)).rejects.toThrow(/media_team down/);
    } finally {
      await db.query('ROLLBACK');
    }
  });
});

describe('export jobs', () => {
  /** A job row of the given shape, by a fresh official. */
  const job = async (over: Record<string, unknown> = {}) => {
    const requester = await f.user(db);
    const row = {
      id: randomUUID(),
      requested_by: requester,
      kind: 'beneficiaries',
      format: 'csv',
      columns: ['name', 'mobile'],
      access: JSON.stringify({ actorId: requester, classes: ['beneficiary.contact'] }),
      ...over,
    };
    const keys = Object.keys(row);
    return db.query(
      `INSERT INTO export_jobs (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
      Object.values(row),
    );
  };

  it('keeps the chosen columns and the access the request froze', async () => {
    const { rows } = await job();
    expect(rows[0]).toMatchObject({
      kind: 'beneficiaries',
      format: 'csv',
      columns: ['name', 'mobile'],
      rows_done: 0,
      rows_total: null,
      error_code: null,
      finished_at: null,
    });
    expect(rows[0].access).toMatchObject({ classes: ['beneficiary.contact'] });
  });

  it('takes the lists and the two records as kinds, and the three formats', async () => {
    for (const kind of [
      'volunteers',
      'beneficiaries',
      'applications',
      'donors',
      'beneficiary_profile',
      'application',
    ])
      await job({ kind });
    for (const format of ['csv', 'xlsx', 'pdf']) await job({ format });
    await expectSqlError(
      job({ kind: 'animals' }),
      SQLSTATE.checkViolation,
      /export_jobs_kind_check/,
    );
    await expectSqlError(
      job({ format: 'docx' }),
      SQLSTATE.checkViolation,
      /export_jobs_format_check/,
    );
  });

  it('needs the chosen columns of a list, but none for a record printed whole', async () => {
    await expectSqlError(
      job({ kind: 'volunteers', columns: [] }),
      SQLSTATE.checkViolation,
      /export_jobs_columns_check/,
    );
    const { rows } = await job({ kind: 'beneficiary_profile', columns: [] });
    expect(rows[0].columns).toEqual([]);
  });

  it('refuses a job written without its format, columns or frozen access', async () => {
    for (const missing of ['format', 'columns', 'access']) {
      const requester = await f.user(db);
      const row: Record<string, unknown> = {
        id: randomUUID(),
        requested_by: requester,
        kind: 'beneficiaries',
        format: 'csv',
        columns: ['name'],
        access: '{}',
      };
      delete row[missing];
      const keys = Object.keys(row);
      await expectSqlError(
        db.query(
          `INSERT INTO export_jobs (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
          Object.values(row),
        ),
        SQLSTATE.notNullViolation,
        new RegExp(`"${missing}"`),
      );
    }
  });

  it('refuses a negative progress, a finished job without its file, and a failed one without its reason', async () => {
    await expectSqlError(
      job({ rows_done: -1 }),
      SQLSTATE.checkViolation,
      /export_jobs_progress_check/,
    );
    await expectSqlError(
      job({ rows_total: -1 }),
      SQLSTATE.checkViolation,
      /export_jobs_progress_check/,
    );
    await expectSqlError(
      job({ status: 'done' }),
      SQLSTATE.checkViolation,
      /export_jobs_done_file_check/,
    );
    await expectSqlError(
      job({ status: 'failed' }),
      SQLSTATE.checkViolation,
      /export_jobs_failed_reason_check/,
    );
    const failed = await job({ status: 'failed', error_code: 'export.timed_out' });
    expect(failed.rows[0].status).toBe('failed');
  });

  it('keeps a finished job with its file', async () => {
    const owner = await f.user(db);
    const fileId = randomUUID();
    await db.query(
      `INSERT INTO files (id, bucket, storage_driver, object_key, kind, mime, size_bytes, sha256, uploaded_by, source, virus_scan)
       VALUES ($1, 'exports', 'nas', $2, 'export', 'text/csv', 12, $3, $4, 'system', 'clean')`,
      [fileId, `2026/11/${fileId}/list.csv`, 'a'.repeat(64), owner],
    );
    const { rows } = await job({ status: 'done', file_id: fileId, rows_total: 3, rows_done: 3 });
    expect(rows[0]).toMatchObject({ status: 'done', file_id: fileId, rows_done: 3 });
  });
});

describe('monitoring alerts', () => {
  const alert = (row: Record<string, unknown>) =>
    f.insert(db, 'alerts', {
      id: randomUUID(),
      kind: 'review_waiting',
      severity: 'warning',
      ...row,
    });

  it('keeps one open alert of a kind per subject of a session, and the same subject apart on two sessions', async () => {
    const [one, two] = [await f.project(db), await f.project(db)];
    const area = { subject_type: 'area', subject_id: loc.division, location_id: loc.division };
    const first = await alert({ project_id: one.id, ...area });
    await alert({ project_id: two.id, ...area });
    await expectSqlError(
      alert({ project_id: one.id, ...area }),
      SQLSTATE.uniqueViolation,
      /alerts_kind_project_id_subject_type_subject_id_key/,
    );
    // another kind on the same subject is its own alert, and a resolved one makes room again
    await alert({ project_id: one.id, ...area, kind: 'approval_waiting' });
    await db.query(`UPDATE alerts SET status = 'resolved', resolved_at = now() WHERE id = $1`, [
      first,
    ]);
    await alert({ project_id: one.id, ...area });
  });

  it('refuses an alert about an area, a volunteer or a distribution row that names no area', async () => {
    const p = await f.project(db);
    for (const subject_type of ['area', 'volunteer', 'activity'])
      await expectSqlError(
        alert({ project_id: p.id, subject_type, subject_id: randomUUID() }),
        SQLSTATE.checkViolation,
        /alerts_location_check/,
      );
    // an alert about the whole session lies in no area
    await alert({ project_id: p.id, subject_type: 'project', subject_id: p.id });
    await expectSqlError(
      alert({
        project_id: p.id,
        subject_type: 'person',
        subject_id: randomUUID(),
        location_id: loc.division,
      }),
      SQLSTATE.checkViolation,
      /alerts_subject_type_check/,
    );
  });

  it('stamps the time of a change on the alert', async () => {
    const p = await f.project(db);
    const id = await alert({
      project_id: p.id,
      subject_type: 'project',
      subject_id: p.id,
      updated_at: '2026-01-01T00:00:00Z',
    });
    await db.query(`UPDATE alerts SET details = '{"count": 2}' WHERE id = $1`, [id]);
    const { rows } = await db.query(
      `SELECT updated_at > '2026-01-01T00:00:00Z' AS moved FROM alerts WHERE id = $1`,
      [id],
    );
    expect(rows[0].moved).toBe(true);
  });
});

describe('attempts on a known identity', () => {
  async function scene() {
    const p = await f.project(db);
    const actor = await f.volunteerUser(db);
    const volunteerId = await f.volunteer(db, loc, actor);
    const person = await f.beneficiary(db, loc);
    const attempt = (row: Record<string, unknown> = {}) =>
      f.insert(db, 'identity_attempts', {
        id: randomUUID(),
        project_id: p.id,
        volunteer_id: volunteerId,
        actor_user_id: actor,
        beneficiary_id: person,
        kind: 'refused',
        ...row,
      });
    return { attempt };
  }

  it('is a refusal or a held entry, and an entry sent again is the same attempt', async () => {
    const { attempt } = await scene();
    await attempt();
    await attempt({ kind: 'held' });
    await expectSqlError(
      attempt({ kind: 'warned' }),
      SQLSTATE.checkViolation,
      /identity_attempts_kind_check/,
    );
    const clientUuid = randomUUID();
    await attempt({ client_uuid: clientUuid });
    await expectSqlError(
      attempt({ client_uuid: clientUuid }),
      SQLSTATE.uniqueViolation,
      /identity_attempts_project_id_volunteer_id_client_uuid_key/,
    );
  });

  it('is never changed or removed', async () => {
    const { attempt } = await scene();
    const id = await attempt();
    await expectSqlError(
      db.query(`UPDATE identity_attempts SET kind = 'held' WHERE id = $1`, [id]),
      SQLSTATE.insufficientPrivilege,
      /append_only_table identity_attempts/,
    );
    await expectSqlError(
      db.query('DELETE FROM identity_attempts WHERE id = $1', [id]),
      SQLSTATE.insufficientPrivilege,
      /append_only_table identity_attempts/,
    );
  });
});

describe('the decisions on the purchase evidence', () => {
  async function scene() {
    const p = await f.project(db);
    const official = await f.user(db);
    const sender = await f.volunteerUser(db);
    const person = await f.beneficiary(db, loc);
    const app = await f.application(db, { project: p, loc }, { beneficiary_id: person });
    const placard = await f.insert(db, 'activities', {
      id: randomUUID(),
      project_id: p.id,
      application_id: app,
      type: 'purchase',
      done_by: sender,
      done_at: new Date(),
    });
    const voucher = await f.insert(db, 'vouchers', {
      id: randomUUID(),
      project_id: p.id,
      application_id: app,
      kind: 'purchase',
      amount: 100,
      submitted_by: sender,
    });
    const decide = (row: Record<string, unknown>) =>
      f.insert(db, 'evidence_reviews', {
        id: randomUUID(),
        application_id: app,
        decision: 'verified',
        decided_by: official,
        ...row,
      });
    return { placard, voucher, decide };
  }

  it('are about one placard or one voucher, one decision each', async () => {
    const { placard, voucher, decide } = await scene();
    for (const item of [{}, { activity_id: placard, voucher_id: voucher }])
      await expectSqlError(decide(item), SQLSTATE.checkViolation, /evidence_reviews_item_check/);
    await expectSqlError(
      decide({ activity_id: placard, decision: 'seen' }),
      SQLSTATE.checkViolation,
      /evidence_reviews_decision_check/,
    );
    await decide({ activity_id: placard });
    await decide({ voucher_id: voucher });
    for (const item of [{ activity_id: placard }, { voucher_id: voucher }])
      await expectSqlError(
        decide({ ...item, decision: 'returned', reason: 'ছবি ঝাপসা' }),
        SQLSTATE.uniqueViolation,
        /evidence_reviews_(activity|voucher)_id_key/,
      );
  });

  it('give a reason for a return, and none for a verification', async () => {
    const { placard, voucher, decide } = await scene();
    for (const row of [
      { decision: 'returned' },
      { decision: 'returned', reason: '  ' },
      { decision: 'returned', reason: 'ক'.repeat(2001) },
      { decision: 'verified', reason: 'ঠিক আছে' },
    ])
      await expectSqlError(
        decide({ activity_id: placard, ...row }),
        SQLSTATE.checkViolation,
        /evidence_reviews_reason_check/,
      );
    await decide({ voucher_id: voucher, decision: 'returned', reason: 'ছবি ঝাপসা' });
  });

  it('are never changed or removed', async () => {
    const { placard, decide } = await scene();
    const id = await decide({ activity_id: placard });
    for (const statement of [
      `UPDATE evidence_reviews SET decided_at = now() WHERE id = $1`,
      'DELETE FROM evidence_reviews WHERE id = $1',
    ])
      await expectSqlError(
        db.query(statement, [id]),
        SQLSTATE.insufficientPrivilege,
        /append_only_table evidence_reviews/,
      );
  });

  it('close a decided placard to another photo, and leave an undecided one open', async () => {
    const { placard, decide } = await scene();
    const link = async () => {
      const owner = await f.user(db);
      const file = randomUUID();
      await db.query(
        `INSERT INTO files (id, kind, bucket, object_key, mime, size_bytes, sha256, source, uploaded_by)
         VALUES ($1, 'placard_photo', 'evidence', $2, 'image/jpeg', 10, $3, 'camera', $4)`,
        [file, file, randomUUID().replaceAll('-', '').padEnd(64, '0'), owner],
      );
      return db.query(
        `INSERT INTO file_links (id, file_id, entity_type, entity_id, slot)
         VALUES ($1, $2, 'activity', $3, 'placard_photo')`,
        [randomUUID(), file, placard],
      );
    };
    await link();
    await decide({ activity_id: placard, decision: 'returned', reason: 'ছবি ঝাপসা' });
    await expectSqlError(link(), SQLSTATE.checkViolation, /evidence_locked/);
  });
});
