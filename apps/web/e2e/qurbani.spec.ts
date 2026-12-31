import { expect, test } from '@playwright/test';
import { apiAs, noSideways, signIn } from './support/admin';
import { onDesk, volunteerId } from './support/applications';
import { eachPictureItsOwn } from './support/houses';
import { dataSetArrives, goOffline, goOnline } from './support/offline';
import { code, lifecycleMove, state } from './support/projects';
import {
  OTHER_VOLUNTEER,
  PM,
  qurbaniProject,
  RPM,
  sslSheet,
  takesPart,
  VOLUNTEER,
} from './support/qurbani';

// Qurbani from the donor sheet to the photos the donors receive: the RPM imports the website's
// sheet of two donors whose shares fill one cow, places their shares, gives the cow to the Dhaka
// volunteer on the volunteer's profile and tells the donors in advance; the volunteer takes the
// cow's three photos on the phone without network, and they go once the network is back; the RPM
// then sends the photos to the donors. The PM's close waits for the donors: no email leaves this
// run (no job consumer delivers it), so both donors count as without their photos until the RPM
// writes why for each from the filter "ছবি বাকি", and then the session closes. One session of this run with volunteer 13 assigned through
// the API (docs/testing/DEMO_ACCOUNTS.md).

const COW = 'গরু-1';

interface AnimalRow {
  id: string;
  spot: {
    district: { id: string } | null;
    upazila: { id: string } | null;
    union: { id: string } | null;
  } | null;
}
const SLOTS = ['পশুর ছবি', 'মাংসের ছবি', 'প্যাকেটের ছবি'] as const;

test('a Qurbani session from the donor sheet to the photos the donors receive', async ({
  page,
  context,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the volunteer works on a phone');
  test.setTimeout(600_000);
  await eachPictureItsOwn(page);
  const { projectId, name } = await qurbaniProject(browser, request);
  const tag = code();
  const donors = [
    { transactionId: `QRBE2E${tag}1`, name: `ডোনার ক ${tag}`, amount: 28000, cowShares: 2 },
    { transactionId: `QRBE2E${tag}2`, name: `ডোনার খ ${tag}`, amount: 70000, cowShares: 5 },
  ];

  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    // the website's sheet, checked row by row, then confirmed
    await desk.goto(`/admin/projects/${projectId}/donors`);
    await desk.getByRole('button', { name: 'ডোনার শীট আমদানি' }).click();
    const sheet = desk.getByRole('dialog', { name: 'ডোনার শীট আমদানি' });
    await sheet.getByText('SSL শীট', { exact: true }).click();
    await sheet
      .getByLabel('ফাইল বেছে নিন')
      .setInputFiles({ name: 'ssl.csv', mimeType: 'text/csv', buffer: sslSheet(donors) });
    await expect(sheet.getByText('2টি সারি নেওয়া যাবে')).toBeVisible();
    await sheet.getByRole('button', { name: 'নিশ্চিত করুন' }).click();
    await expect(desk.getByText('2জন ডোনার যোগ হয়েছে।')).toBeVisible();
    for (const d of donors) await expect(desk.getByText(d.name)).toBeVisible();

    // their shares go into one cow
    await desk.getByRole('button', { name: 'ভাগ বসান' }).click();
    await expect(desk.getByText('1টি গরু, 0টি ছাগল তৈরি হয়েছে')).toBeVisible();

    // the cow is given to the volunteer on the profile, at the volunteer's own place
    const office = await apiAs(request, RPM);
    await desk.goto(`/admin/volunteers/${await volunteerId(office, VOLUNTEER)}?tab=work`);
    // the section of this session, through the body its heading's button opens
    const bodyId = await desk
      .getByRole('button', { name: `পশু বরাদ্দ: ${name}` })
      .getAttribute('aria-controls');
    const section = desk.locator(`[id="${bodyId}"]`);
    await section.getByRole('button', { name: 'পশু বরাদ্দ', exact: true }).click();
    const allocate = desk.getByRole('dialog');
    await allocate.getByRole('checkbox', { name: new RegExp(COW) }).check({ force: true });
    await allocate.getByRole('button', { name: 'বরাদ্দ করুন' }).click();
    await expect(desk.getByText(`${COW} দেওয়া হয়েছে।`)).toBeVisible();

    // the cow stays with its volunteer: another volunteer of the session is not offered it, and
    // the server refuses it to them
    await takesPart(request, projectId, OTHER_VOLUNTEER);
    const other = await volunteerId(office, OTHER_VOLUNTEER);
    await desk.goto(`/admin/volunteers/${other}?tab=work`);
    const otherBodyId = await desk
      .getByRole('button', { name: `পশু বরাদ্দ: ${name}` })
      .getAttribute('aria-controls');
    await desk
      .locator(`[id="${otherBodyId}"]`)
      .getByRole('button', { name: 'পশু বরাদ্দ', exact: true })
      .click();
    const none = desk.getByRole('dialog');
    await expect(none.getByText('দেওয়ার মতো কোনো পশু নেই')).toBeVisible();
    await expect(none.getByRole('checkbox', { name: new RegExp(COW) })).toHaveCount(0);
    await none.getByRole('button', { name: 'বাতিল' }).click();
    const listed = await office.get(`/projects/${projectId}/animals?limit=10`);
    const [given] = ((await listed.json()) as { data: AnimalRow[] }).data;
    const profile = await office.get(`/volunteers/${other}`);
    const { userId } = ((await profile.json()) as { data: { userId: string } }).data;
    const taken = await office.put(`/projects/${projectId}/volunteers/${userId}/animals`, {
      animalIds: [given!.id],
      spot: {
        districtId: given!.spot!.district!.id,
        upazilaId: given!.spot!.upazila!.id,
        unionId: given!.spot!.union!.id,
      },
    });
    expect(taken.status(), await taken.text()).toBe(409);
    expect(((await taken.json()) as { error: { code: string } }).error.code).toBe(
      'animal.already_allocated',
    );

    // the donors are told in advance
    await desk.goto(`/admin/projects/${projectId}/animals`);
    await desk.getByRole('checkbox', { name: new RegExp(COW) }).check({ force: true });
    await desk.getByRole('button', { name: 'আগাম বার্তা পাঠান' }).click();
    const tell = desk.getByRole('dialog', { name: 'আগাম বার্তা পাঠান' });
    await expect(tell.getByText('1টি পশুর 2জন ডোনার বার্তা পাবেন।')).toBeVisible();
    await tell.getByRole('button', { name: '1টি পশুর ডোনারদের পাঠান' }).click();
    await expect(desk.getByRole('cell', { name: 'আগাম বার্তা গেছে' })).toBeVisible();
  });

  // the volunteer takes the three photos without network; they go once it is back
  const arrives = dataSetArrives(page);
  await signIn(page, VOLUNTEER);
  await arrives;
  await page.goto(`/my-projects/${projectId}/animals`);
  await expect(page.getByRole('heading', { level: 1, name: 'আমার পশু' })).toBeVisible();
  await page.getByRole('link', { name: 'ছবি তুলুন' }).click();
  await goOffline(context);
  await expect(
    page.getByText('নেটওয়ার্ক নেই। ছবি এই ফোনে থাকবে, নেটওয়ার্ক পেলে পাঠানো হবে।'),
  ).toBeVisible();
  // a slot whose photo is taken offers "আবার তুলুন", so the first "ছবি তুলুন" is the next slot
  const main = page.getByRole('main');
  for (const [i, slot] of SLOTS.entries()) {
    await main.getByRole('button', { name: 'ছবি তুলুন' }).first().click();
    const camera = page.getByRole('dialog', { name: `${COW}: ${slot}` });
    await expect(camera.getByRole('button', { name: 'ছবি তুলুন' })).toBeEnabled();
    await camera.getByRole('button', { name: 'ছবি তুলুন' }).click();
    await expect(camera).toBeHidden();
    await expect(main.getByText('ফোনে আছে, নেট এলে যাবে')).toHaveCount(i + 1);
  }
  expect(await noSideways(page)).toBe(true);
  await goOnline(context);
  await expect(page.getByText('পাঠানো হয়েছে', { exact: true })).toHaveCount(3, {
    timeout: 60_000,
  });

  // the photo email waits until the three photos are stored and their scan cleared
  const rpm = await apiAs(request, RPM);
  const animals = await rpm.get(`/projects/${projectId}/animals?limit=10`);
  expect(animals.ok(), await animals.text()).toBe(true);
  const [cow] = ((await animals.json()) as { data: { id: string }[] }).data;
  await expect
    .poll(
      async () => {
        const read = await rpm.get(`/animals/${cow!.id}/photos`);
        const { data } = (await read.json()) as {
          data: { missing: string[]; photos: { virusScan: string }[] };
        };
        return (
          data.missing.length === 0 &&
          data.photos.every((p) => p.virusScan === 'clean' || p.virusScan === 'skipped')
        );
      },
      { timeout: 60_000 },
    )
    .toBe(true);

  // the RPM sends the three photos to the donors
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/animals`);
    await desk.getByRole('checkbox', { name: new RegExp(COW) }).check({ force: true });
    await desk.getByRole('button', { name: 'ছবি পাঠান' }).click();
    const send = desk.getByRole('dialog', { name: 'ছবি পাঠান' });
    await send.getByRole('button', { name: '1টি পশুর ডোনারদের পাঠান' }).click();
    await expect(desk.getByRole('cell', { name: 'ছবি পাঠানো হয়েছে' })).toBeVisible();
  });

  // the close waits for the donors whose photos did not reach them
  await test.step('the close is refused for the donors without their photos', () =>
    onDesk(browser, async (desk) => {
      await signIn(desk, PM);
      await desk.goto(`/admin/projects/${projectId}`);
      await expect(await lifecycleMove(desk, 'বন্ধ শুরু করুন')).toHaveCount(0);
      await expect(state(desk, 'বন্ধ হচ্ছে')).toBeVisible();
      const dialog = await lifecycleMove(desk, 'প্রকল্প বন্ধ করুন');
      // the refusal names each donor it waits for, by name
      const waiting = dialog.getByRole('region', { name: 'ছবি না যাওয়া ডোনার: 2 জন' });
      for (const d of donors)
        await expect(
          waiting
            .getByRole('listitem')
            .filter({ hasText: `${d.name}: ছবি যায়নি, কারণ লেখা হয়নি।` }),
        ).toBeVisible();
    }));
  await test.step('the RPM writes why for each donor', () =>
    onDesk(browser, async (desk) => {
      await signIn(desk, RPM);
      await desk.goto(`/admin/projects/${projectId}/donors`);
      await desk.getByRole('button', { name: /^ফিল্টার/ }).click();
      await desk.getByRole('combobox', { name: 'ছবি বাকি' }).click();
      await desk.getByRole('option', { name: 'হ্যাঁ' }).click();
      await expect(desk).toHaveURL(/photoPending=yes/);
      for (const d of donors) {
        const row = desk.getByRole('row', { name: new RegExp(d.name) });
        await expect(row.getByText('ছবি যায়নি')).toBeVisible();
        await row.getByRole('button', { name: 'কারণ লিখুন' }).click();
        const note = desk.getByRole('dialog', { name: `${d.name}: ছবি কেন যায়নি` });
        await note.getByRole('textbox', { name: 'কারণ' }).fill('ইমেইল ঠিকানা নেই');
        await note.getByRole('button', { name: 'রাখুন' }).click();
        await expect(desk.getByText(`${d.name}: কারণ লেখা হয়েছে।`)).toBeVisible();
      }
      await expect(desk.getByText('ইমেইল ঠিকানা নেই')).toHaveCount(0);
      expect(await noSideways(desk)).toBe(true);
    }));
  await test.step('the PM closes the session', () =>
    onDesk(browser, async (desk) => {
      await signIn(desk, PM);
      await desk.goto(`/admin/projects/${projectId}`);
      await expect(await lifecycleMove(desk, 'প্রকল্প বন্ধ করুন')).toHaveCount(0);
      await expect(state(desk, 'বন্ধ')).toBeVisible();
    }));
});
