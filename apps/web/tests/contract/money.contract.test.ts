import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  claimSchema,
  ledgerPageSchema,
  myProjectDetailSchema,
  myProjectSchema,
  officeClaimPageSchema,
  projectAccountSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope } from './support/expect';
import { type Caller, call, contractBase, signIn } from './support/session';
import { activeProject, assign, consent, must, RPM_DHAKA, withId } from './support/world';

// The account tab of a session: a volunteer of the region sends an expense claim, and the RPM
// reads the project's account, the claims sent and the ledger rows.
/** A volunteer of the Dhaka division no other contract case signs in with. */
const VOLUNTEER = '01700000117';

describe.skipIf(!contractBase())('the account tab of a session', () => {
  let rpm: Caller;
  let volunteer: Caller;
  let projectId: string;

  beforeAll(async () => {
    projectId = (await activeProject()).projectId;
    volunteer = await assign(projectId, VOLUNTEER);
    must(await consent(volunteer, projectId), 200, 'consent', myProjectSchema);
    rpm = await signIn(RPM_DHAKA);
  });

  it('reads the account, the claims sent and the ledger', async () => {
    const { data: claim } = must(
      await call(volunteer, 'POST', `/projects/${projectId}/expense-claims`, {
        items: [{ categoryCode: 'banner', amount: '300', description: 'ব্যানার ছাপা' }],
      }),
      201,
      'claim',
      withId,
    );
    must(
      await call(volunteer, 'POST', `/expense-claims/${claim.id}/submit`, {}),
      200,
      'send',
      z.unknown(),
    );

    const account = expectContract(
      await call(rpm, 'GET', `/projects/${projectId}/account`),
      200,
      projectAccountSchema,
    );
    expect(Number(account.operationalExpenses.claimed)).toBe(300);
    const claims = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/expense-claims?limit=50`),
      200,
      officeClaimPageSchema,
    );
    expect(claims.data.map((c) => c.id)).toContain(claim.id);
    const ledger = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/ledger?limit=50`),
      200,
      ledgerPageSchema,
    );
    expect(ledger.data.some((row) => row.bucket === 'expense_claimed')).toBe(true);
  });

  it("reads the volunteer's own claims and saves a draft's items against its version", async () => {
    const detail = expectContract(
      await call(volunteer, 'GET', `/me/projects/${projectId}`),
      200,
      myProjectDetailSchema,
    );
    const draft = expectContract(
      await call(volunteer, 'POST', `/projects/${projectId}/expense-claims`, {}),
      201,
      claimSchema,
    );
    const code = detail.expenseCategories?.[0] ?? 'banner';
    const saved = expectContract(
      await call(
        volunteer,
        'PUT',
        `/expense-claims/${draft.id}`,
        { items: [{ categoryCode: code, amount: '150.50', description: 'রসিদ ছিল না' }] },
        { 'If-Match': draft.version },
      ),
      200,
      claimSchema,
    );
    expect(saved.total).toBe('150.50');
    const one = expectContract(
      await call(volunteer, 'GET', `/me/expense-claims/${draft.id}`),
      200,
      claimSchema,
    );
    expect(one.items).toHaveLength(1);
    const own = expectContract(
      await call(volunteer, 'GET', `/me/expense-claims?projectId=${projectId}&limit=100`),
      200,
      z.array(claimSchema),
    );
    expect(own.map((c) => c.id)).toContain(draft.id);
  });
});
