import { createHash, randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  applicationEvidenceSchema,
  daeeCandidateSchema,
  followUpPageSchema,
  followUpSchema,
  myProjectSchema,
  paymentSchema,
  supportDuePageSchema,
  uploadedFileSchema,
  uploadSessionSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope } from './support/expect';
import { approvedVolunteer } from './support/people';
import { at, type Caller, call, contractBase, signIn } from './support/session';
import {
  act,
  type ActiveProject,
  activeProject,
  assign,
  consent,
  day,
  HEAD,
  must,
  PNG,
  RPM_DHAKA,
  sentApplication,
  unread,
  volunteerIdOf,
  withId,
} from './support/world';

// The self-reliance screens after the exams: the families whose support waits, the payment, the
// volunteer's placard and voucher with their photos, the office's read and verification, and the
// follow-ups on the person's profile. One family of this run, taken to a passed final exam here.
const DAEE = 'CSS-302';
/** The Dhaka দাঈ-স্বেচ্ছাসেবক of the demo, who teaches the family. */
const DAEE_VOLUNTEER = '01700000117';

describe.skipIf(!contractBase())('the self-reliance support, evidence and follow-ups', () => {
  let project: ActiveProject;
  let rpm: Caller;
  let bringer: Caller;
  let id: string;
  let beneficiaryId: string;

  const etagOf = async (caller: Caller) =>
    must(await call(caller, 'GET', `/applications/${id}`), 200, 'application', unread).meta.etag ??
    '';

  beforeAll(async () => {
    project = await activeProject({ workflow: 'implementation_evidence' });
    const { projectId } = project;
    const head = await signIn(HEAD);
    rpm = await signIn(RPM_DHAKA);
    const teacherId = await volunteerIdOf(head, DAEE_VOLUNTEER);
    must(
      await call(head, 'PUT', at`/volunteers/${teacherId}/gender`, { gender: 'female' }),
      200,
      'gender',
      unread,
    );
    must(
      await call(head, 'POST', `/projects/${projectId}/volunteers`, {
        volunteers: [{ volunteerId: teacherId, permissionSet: 'application_distribution_dawah' }],
      }),
      201,
      'assign the দায়ী',
      unread,
    );
    must(await consent(await signIn(DAEE_VOLUNTEER), projectId), 200, 'consent', myProjectSchema);
    bringer = await assign(projectId, (await approvedVolunteer()).mobile);
    must(await consent(bringer, projectId), 200, 'consent', myProjectSchema);
    ({ id, beneficiaryId } = await sentApplication(project, bringer));
    await act(rpm, id, 'review');
    await act(rpm, id, 'send_for_approval');
    await act(rpm, id, 'approve');

    const teacher = must(
      await call(rpm, 'GET', `/projects/${projectId}/daee-candidates?applicationId=${id}`),
      200,
      'candidates',
      z.array(daeeCandidateSchema),
    ).data.find((c) => c.allowed);
    must(
      await call(
        rpm,
        'PUT',
        at`/applications/${id}/daee`,
        { volunteerUserId: teacher!.userId },
        { 'If-Match': await etagOf(rpm) },
      ),
      200,
      'the family’s দায়ী',
      unread,
    );
    const [area] = must(
      await call(head, 'GET', `/projects/${projectId}/areas`),
      200,
      'areas',
      z.array(z.object({ locationId: z.uuid() })),
    ).data;
    const [user] = must(
      await call(head, 'GET', `/users?q=${DAEE}`),
      200,
      'users',
      z.array(withId),
    ).data;
    must(
      await call(head, 'POST', `/projects/${projectId}/staff`, {
        userId: user!.id,
        roleKey: 'official_daee',
        areaLocationId: area!.locationId,
        canView: true,
      }),
      201,
      'staff',
      unread,
    );
    const daee = await signIn(DAEE);
    for (const type of ['initial', 'final'])
      must(
        await call(daee, 'POST', at`/applications/${id}/exam-results`, {
          clientUuid: randomUUID(),
          type,
          heldOn: day(0),
          passed: true,
        }),
        201,
        type,
        unread,
      );
  }, 120_000);

  /** A photo of the volunteer, sent as the app's chunked upload sends it. */
  const upload = async (target: object) => {
    // a project takes a photo once, so each one ends in bytes of its own
    const bytes = Buffer.concat([PNG, Buffer.from(randomUUID())]);
    const session = expectContract(
      await call(bringer, 'POST', '/upload-sessions', {
        clientUuid: randomUUID(),
        mime: 'image/png',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        source: 'gallery',
        ...target,
      }),
      201,
      uploadSessionSchema,
    );
    expectContract(
      await call(bringer, 'PUT', `/upload-sessions/${session.id}/parts/1`, bytes, {
        'Content-Type': 'application/octet-stream',
      }),
      200,
      uploadSessionSchema,
    );
    return expectContract(
      await call(bringer, 'POST', `/upload-sessions/${session.id}/finalize`),
      201,
      uploadedFileSchema,
    ).id;
  };

  it('lists the family whose support waits and takes it off once paid', async () => {
    const { projectId } = project;
    const due = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/support-due?limit=50`),
      200,
      supportDuePageSchema,
    );
    const family = due.data.find((d) => d.applicationId === id);
    expect(family?.amount).toBe('1000.00');
    const paid = expectContract(
      await call(
        rpm,
        'POST',
        `/projects/${projectId}/payments`,
        {
          type: 'beneficiary_support',
          applicationId: id,
          paidOn: day(0),
          amount: family!.amount,
          methodCode: 'cash',
        },
        { 'Idempotency-Key': randomUUID() },
      ),
      201,
      paymentSchema,
    );
    expect(paid.amount).toBe('1000.00');
    const after = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/support-due?limit=50`),
      200,
      supportDuePageSchema,
    );
    expect(after.data.map((d) => d.applicationId)).not.toContain(id);
  });

  it('reads the evidence as it is sent, and decides on each item before it is complete', async () => {
    const placard = expectContract(
      await call(bringer, 'POST', `/applications/${id}/evidence/placard`, {
        clientUuid: randomUUID(),
      }),
      201,
      applicationEvidenceSchema,
    );
    const placardPhoto = await upload({
      kind: 'placard_photo',
      entityType: 'activity',
      entityId: placard.placard!.activityId,
      slot: 'placard_photo',
    });
    const voucher = must(
      await call(bringer, 'POST', `/projects/${project.projectId}/vouchers`, {
        applicationId: id,
        kind: 'purchase',
        amount: '800.00',
        clientUuid: randomUUID(),
      }),
      201,
      'voucher',
      withId,
    ).data;
    await upload({
      kind: 'voucher',
      entityType: 'voucher',
      entityId: voucher.id,
      slot: 'voucher',
    });

    const read = expectContract(
      await call(rpm, 'GET', `/applications/${id}/evidence`),
      200,
      applicationEvidenceSchema,
    );
    expect(read.placard?.photos).toEqual([placardPhoto]);
    expect(read.difference).toMatchObject({ kind: 'less', amount: '200.00' });
    expect(read).toMatchObject({ photosComplete: true, mayComplete: false, locked: false });
    const decide = async (path: string, body: Record<string, unknown> = {}) =>
      expectContract(
        await call(rpm, 'POST', `/applications/${id}/evidence/${path}`, body, {
          'If-Match': await etagOf(rpm),
        }),
        200,
        applicationEvidenceSchema,
      );
    // the voucher goes back once, comes again as a new one, and each item is verified on its own
    const back = await decide(`${voucher.id}/return`, { reason: 'ছবি ঝাপসা' });
    expect(back.toResend).toEqual({ placard: false, vouchers: 1 });
    expect(back.vouchers[0]?.returned?.reason).toBe('ছবি ঝাপসা');
    const again = must(
      await call(bringer, 'POST', `/projects/${project.projectId}/vouchers`, {
        applicationId: id,
        kind: 'purchase',
        amount: '800.00',
        clientUuid: randomUUID(),
      }),
      201,
      'the voucher again',
      withId,
    ).data;
    await upload({ kind: 'voucher', entityType: 'voucher', entityId: again.id, slot: 'voucher' });
    await decide(`${read.placard!.activityId}/verify`);
    const ready = await decide(`${again.id}/verify`);
    expect(ready).toMatchObject({ mayComplete: true, locked: false });
    const done = await decide('complete');
    expect(done).toMatchObject({ locked: true, mayComplete: false });
    const own = expectContract(
      await call(bringer, 'GET', `/applications/${id}/evidence`),
      200,
      applicationEvidenceSchema,
    );
    expect(own).toMatchObject({ locked: true, maySubmit: false });
  });

  it('records a follow-up on the profile and reads it first', async () => {
    const made = expectContract(
      await call(rpm, 'POST', `/beneficiaries/${beneficiaryId}/follow-ups`, {
        clientUuid: randomUUID(),
        remarks: 'দোকান চলছে',
      }),
      201,
      followUpSchema,
    );
    const page = expectEnvelope(
      await call(rpm, 'GET', `/beneficiaries/${beneficiaryId}/follow-ups?page=1&limit=10`),
      200,
      followUpPageSchema,
    );
    expect(page.data[0]?.id).toBe(made.id);
    expect(page.meta.total).toBe(1);
  });
});
