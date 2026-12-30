import { randomUUID } from 'node:crypto';
import { SHEET_COLUMNS } from '@css/shared/qurbani';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  allocationSchema,
  animalPageSchema,
  animalPhotosSchema,
  animalSchema,
  donorImportResultSchema,
  donorMessagesResultSchema,
  donorPageSchema,
  donorPreviewSchema,
  donorSchema,
  placementSchema,
  projectSeriesCardSchema,
} from '../../src/api/schemas';
import { expectContract, expectEnvelope, expectStatus } from './support/expect';
import { type Caller, call, contractBase, signIn } from './support/session';
import { must, PM_HUM, RPM_DHAKA } from './support/world';

/** The demo volunteer who holds the demo Qurbani animals. */
const HOLDER_MOBILE = '01700000113';

// The office's Qurbani screens on the demo session "কুরবানি 2026": the donor tab (the list, a
// sheet imported and one of its donors cancelled, a donor by hand and its counts, the placement
// press) and the animal tab (the list, one animal and its photos, a volunteer's animals, a goat
// given to the volunteer who holds the demo cow, its donor told, and the allocation cancelled).
// The demo's own animals keep their steps (docs/testing/DEMO_ACCOUNTS.md).
describe.skipIf(!contractBase())('the Qurbani screens', () => {
  let rpm: Caller;
  let projectId: string;
  const tag = randomUUID().slice(0, 8);

  beforeAll(async () => {
    const pm = await signIn(PM_HUM);
    const series = expectContract(
      await call(pm, 'GET', '/project-series'),
      200,
      z.array(projectSeriesCardSchema),
    ).find((s) => s.name.bn === 'কুরবানি');
    expect(series?.current?.id, 'the Qurbani session of the demo seed').toBeDefined();
    projectId = series!.current!.id;
    rpm = await signIn(RPM_DHAKA);
  });

  it('reads the donors, imports a sheet and cancels one of its donors', async () => {
    const page = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/donors?limit=25`),
      200,
      donorPageSchema,
    );
    expect(page.data.length).toBeGreaterThan(0);

    const name = `ডোনার আমদানি ${tag}`;
    const sheet = [
      SHEET_COLUMNS.ssl_sheet.map((c) => c.header).join(','),
      [`QRBCT${tag}`, name, '01719990001', `import.${tag}@example.org`, '28000', '2', '0'].join(
        ',',
      ),
    ].join('\r\n');
    const preview = expectContract(
      await call(
        rpm,
        'POST',
        `/projects/${projectId}/donor-imports?kind=ssl_sheet&fileName=sheet.csv`,
        new TextEncoder().encode(`${sheet}\r\n`),
        { 'Content-Type': 'text/csv' },
      ),
      201,
      donorPreviewSchema,
    );
    const chosen = expectContract(
      await call(rpm, 'PUT', `/donor-imports/${preview.id}/columns`, { columns: {} }),
      200,
      donorPreviewSchema,
    );
    expect(chosen.id).toBe(preview.id);
    expectContract(
      await call(
        rpm,
        'POST',
        `/donor-imports/${preview.id}/confirm`,
        { newLines: [] },
        { 'Idempotency-Key': randomUUID() },
      ),
      200,
      donorImportResultSchema,
    );
    const [imported] = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/donors?q=${encodeURIComponent(name)}`),
      200,
      donorPageSchema,
    ).data;
    expect(imported, 'the imported donor').toBeDefined();
    const cancelled = expectContract(
      await call(rpm, 'POST', `/donors/${imported!.id}/cancel`, {
        reason: 'ভুল সংখ্যা, আবার লেখা হবে',
      }),
      200,
      donorSchema,
    );
    expect(cancelled.cancelled).not.toBeNull();
  });

  it('enters a donor by hand, changes the counts, places and tells the donor', async () => {
    const created = expectContract(
      await call(
        rpm,
        'POST',
        `/projects/${projectId}/donors`,
        {
          name: `ডোনার হাতে ${tag}`,
          email: `hand.${tag}@example.org`,
          amount: '32000',
          cowShares: 0,
          goats: 2,
        },
        { 'Idempotency-Key': randomUUID() },
      ),
      201,
      donorSchema,
    );
    const changed = expectContract(
      await call(
        rpm,
        'PATCH',
        `/donors/${created.id}/shares`,
        { cowShares: 0, goats: 1 },
        { 'If-Match': created.version },
      ),
      200,
      donorSchema,
    );
    expect(changed.goats).toBe(1);
    const placed = expectContract(
      await call(
        rpm,
        'POST',
        `/projects/${projectId}/animal-placement`,
        {},
        { 'Idempotency-Key': randomUUID() },
      ),
      200,
      placementSchema,
    );
    expect(placed.placedDonors).toBeGreaterThan(0);

    const animals = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/animals?limit=100`),
      200,
      animalPageSchema,
    ).data;
    const goat = animals.find((a) => a.shares.some((s) => s.donorId === created.id));
    const held = animals.find((a) => a.state === 'animal_allocated' && a.volunteer && a.spot);
    expect(goat, 'the goat of the hand donor').toBeDefined();
    expect(held, 'the demo cow given to the volunteer').toBeDefined();
    expect(
      expectContract(await call(rpm, 'GET', `/animals/${goat!.id}`), 200, animalSchema).id,
    ).toBe(goat!.id);
    expect(
      expectContract(await call(rpm, 'GET', `/animals/${held!.id}/photos`), 200, animalPhotosSchema)
        .missing,
    ).toHaveLength(3);

    // the animal names its volunteer's record; the profile's calls take the volunteer's user id
    const holder = must(
      await call(rpm, 'GET', `/volunteers?q=${HOLDER_MOBILE}`),
      200,
      'the volunteer who holds the demo animals',
      z.array(z.object({ id: z.uuid(), userId: z.uuid() })),
    ).data.find((v) => v.id === held!.volunteer!.id)!.userId;
    const holds = expectContract(
      await call(rpm, 'GET', `/projects/${projectId}/volunteers/${holder}/animals`),
      200,
      z.array(animalSchema),
    );
    expect(holds.some((a) => a.id === held!.id)).toBe(true);
    const given = expectContract(
      await call(rpm, 'PUT', `/projects/${projectId}/volunteers/${holder}/animals`, {
        animalIds: [goat!.id],
        spot: {
          districtId: held!.spot!.district!.id,
          upazilaId: held!.spot!.upazila!.id,
          unionId: held!.spot!.union!.id,
        },
      }),
      200,
      allocationSchema,
    );
    expect(given.animals.map((a) => a.id)).toContain(goat!.id);
    const told = expectContract(
      await call(
        rpm,
        'POST',
        `/projects/${projectId}/donor-messages`,
        { kind: 'pre_notification', animalIds: [goat!.id] },
        { 'Idempotency-Key': randomUUID() },
      ),
      200,
      donorMessagesResultSchema,
    );
    expect(told.animals).toBe(1);

    // a message that went out is not a failed one, so it is not sent again
    const [sent] = expectEnvelope(
      await call(rpm, 'GET', `/projects/${projectId}/donors?q=${encodeURIComponent(created.name)}`),
      200,
      donorPageSchema,
    ).data;
    const message = sent!.messages[0];
    expect(message, 'the donor message just queued').toBeDefined();
    expectStatus(await call(rpm, 'POST', `/donor-messages/${message!.id}/resend`, {}), 409);

    // a placed donor whose photos have not gone yet takes the office's reason, which the close counts
    expect(sent!.photoState).toBe('pending');
    const noted = expectContract(
      await call(
        rpm,
        'PUT',
        `/donors/${sent!.id}/photo-note`,
        { text: `ইমেইল ঠিকানা নেই ${tag}` },
        { 'If-Match': sent!.version },
      ),
      200,
      donorSchema,
    );
    expect(noted.photoState).toBe('noted');
    expect(noted.photoNote?.text).toBe(`ইমেইল ঠিকানা নেই ${tag}`);

    const freed = expectContract(
      await call(rpm, 'POST', `/animals/${goat!.id}/deallocate`, {
        reason: 'অন্য স্বেচ্ছাসেবককে দেওয়া হবে',
      }),
      200,
      animalSchema,
    );
    expect(freed.volunteer).toBeNull();
  });
});
