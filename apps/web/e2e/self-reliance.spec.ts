import { expect, type Page, test } from '@playwright/test';
import { apiAs, noSideways, signIn } from './support/admin';
import { onDesk } from './support/applications';
import { dataSetArrives, freshPng, goOffline, goOnline } from './support/offline';
import {
  approvedSelfReliance,
  card,
  closeProject,
  DAEE,
  DAEE_VOLUNTEER,
  EXECUTIVE,
  passedSelfReliance,
  RPM,
  selfRelianceApplication,
  setGender,
  VOLUNTEER,
} from './support/self-reliance';

// The first part of a self-reliance application at the office: the zakat assessment against the
// nisab with the system's proposal, a zakat-funded project refusing the approval until the
// Official দায়ী decides, the Project Executive's field visit with its photo on a phone, the
// approval, and the volunteer who brought it reading none of the office's part.

test('the zakat decision and the field visit come before the approval of a zakat-funded application', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the officials work this on a phone');
  test.setTimeout(240_000);
  const { id, name } = await selfRelianceApplication(browser, request);
  const record = `/admin/applications/${id}`;

  // the Project Executive on a phone: the assessment, one checklist item that starts the review,
  // the visit with its photo, and the send for approval
  await signIn(page, EXECUTIVE);
  await page.goto(record);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const zakat = card(page, 'যাকাতের হিসাব');
  await expect(zakat.getByText('৳ 42,000')).toBeVisible();
  await expect(zakat.getByText('যাকাত পাওয়ার যোগ্য').first()).toBeVisible();
  await expect(zakat.getByText('এখনো সিদ্ধান্ত হয়নি')).toBeVisible();
  // only the আলেম decides
  await expect(zakat.getByRole('button', { name: 'যাকাতের সিদ্ধান্ত দিন' })).toHaveCount(0);

  const checklist = page.getByRole('radiogroup', { name: 'পরিচয় যাচাই' });
  await checklist.getByRole('radio', { name: 'ঠিক আছে' }).click();
  await expect(checklist.getByRole('radio', { name: 'ঠিক আছে' })).toBeChecked();

  const visits = card(page, 'সরেজমিন পরিদর্শন');
  await visits.getByRole('button', { name: 'পরিদর্শন লিখুন' }).click();
  const dialog = page.getByRole('dialog', { name: 'সরেজমিন পরিদর্শন লিখুন' });
  await dialog.getByRole('radio', { name: 'অনুমোদনের পরামর্শ' }).click();
  await dialog.getByRole('textbox', { name: /যা দেখলেন/ }).fill('ঘর ভাঙা, আয়ের উৎস নেই');
  await dialog.getByRole('button', { name: 'জমা দিন' }).click();
  await expect(page.getByText('পরিদর্শন লেখা হয়েছে। এবার ছবি যোগ করতে পারেন।')).toBeVisible();
  const photos = page.getByRole('dialog', { name: 'পরিদর্শনের ছবি' });
  await photos
    .getByLabel('গ্যালারি থেকে নিন')
    .setInputFiles({ name: 'ghor.png', mimeType: 'image/png', buffer: freshPng() });
  // stored: waiting for the virus scan, or already cleared
  await expect(
    photos
      .getByRole('listitem')
      .filter({ hasText: 'ghor.png' })
      .getByText(/যাচাই চলছে|তৈরি/),
  ).toBeVisible();
  await photos.getByRole('button', { name: 'বন্ধ করুন' }).last().click();
  await expect(photos).toHaveCount(0);
  // the photo is on the visit (still under the scan, so drawn as waiting)
  await expect(visits.getByText('ছবি নেই')).toHaveCount(0);
  await expect(visits.getByText('অনুমোদনের পরামর্শ')).toBeVisible();
  await expect(visits.getByText('ঘর ভাঙা, আয়ের উৎস নেই')).toBeVisible();
  await expect(page.getByRole('list', { name: 'আবেদনের ধাপ' })).toContainText('সরেজমিন পরিদর্শন');
  expect(await noSideways(page)).toBe(true);
  await page.getByRole('button', { name: 'অনুমোদনের জন্য পাঠান' }).click();
  await expect(page.getByText('অনুমোদনের জন্য পাঠানো হয়েছে।')).toBeVisible();

  // the Dhaka RPM: no approval of a zakat-funded application before the আলেম's decision
  const approve = async () =>
    onDesk(browser, async (rpm) => {
      await signIn(rpm, RPM);
      await rpm.goto(record);
      await expect(rpm.getByRole('heading', { level: 1, name })).toBeVisible();
      await rpm.getByRole('button', { name: 'অনুমোদন করুন' }).click();
      await rpm
        .getByRole('dialog', { name: 'আবেদন অনুমোদন করুন' })
        .getByRole('button', { name: 'অনুমোদন করুন' })
        .click();
      const outcome = rpm
        .getByText(/শুধু যাকাতের যোগ্য আবেদন অনুমোদন করা যায়|আবেদন অনুমোদিত হয়েছে।/)
        .first();
      await expect(outcome).toBeVisible();
      return outcome.textContent();
    });
  expect(await approve()).toContain('শুধু যাকাতের যোগ্য আবেদন');

  // the Official দায়ী of the area decides, and the application keeps the nisab of today
  await onDesk(browser, async (desk) => {
    await signIn(desk, DAEE);
    await desk.goto(record);
    const zakatCard = card(desk, 'যাকাতের হিসাব');
    await zakatCard.getByRole('button', { name: 'যাকাতের সিদ্ধান্ত দিন' }).click();
    const decide = desk.getByRole('dialog', { name: 'যাকাতের সিদ্ধান্ত' });
    await decide.getByRole('radio', { name: 'যাকাত পাওয়ার যোগ্য', exact: true }).click();
    await decide.getByRole('button', { name: 'সিদ্ধান্ত দিন' }).click();
    await expect(desk.getByText('যাকাতের সিদ্ধান্ত রাখা হয়েছে।')).toBeVisible();
    await expect(zakatCard.getByRole('button', { name: 'সিদ্ধান্ত বদলান' })).toBeVisible();
  });

  // now the approval goes through
  expect(await approve()).toContain('আবেদন অনুমোদিত হয়েছে।');

  // the volunteer who brought it reads neither the assessment nor the visit
  await onDesk(browser, async (own) => {
    await signIn(own, VOLUNTEER);
    await own.goto(`/my-applications/${id}`);
    await expect(own.getByText(name).first()).toBeVisible();
    await expect(own.getByRole('heading', { name: 'যাকাতের হিসাব' })).toHaveCount(0);
    await expect(own.getByText('সরেজমিন পরিদর্শন')).toHaveCount(0);
  });
});

// The second part: the approved family gets its Local দায়ী (a woman only a female one) and the
// Official দায়ী records the beneficiary's exams. The approval of this run is today, so every result is of today:
// a retake on a later day is proven by the API and component tests, and here the second result of
// one sitting is refused with the reason.
test('a female family takes only a female দায়ী, and the দায়ী records the initial and a failed final', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the officials work this on a phone');
  test.setTimeout(300_000);
  const { projectId, id, name } = await approvedSelfReliance(browser, request);
  const record = `/admin/applications/${id}`;

  // the দায়ী's profile says male: the Dhaka RPM cannot give him to a woman's family
  await setGender(request, DAEE_VOLUNTEER, 'male');
  await signIn(page, RPM);
  await page.goto(record);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const daee = card(page, 'পরিবারের দায়ী');
  await expect(
    daee.getByText('এখনো কোনো দায়ী দেওয়া হয়নি। দায়ী দিলে দাওয়াহ ক্লাস শুরু হবে।'),
  ).toBeVisible();
  await daee.getByRole('button', { name: 'দায়ী দিন' }).click();
  const choose = page.getByRole('dialog', { name: 'পরিবারের দায়ী' });
  await expect(
    choose.getByRole('radio', { name: /মহিলা উপকারভোগীর জন্য মহিলা দায়ী লাগবে/ }),
  ).toBeDisabled();
  await choose.getByRole('button', { name: 'বাতিল' }).click();
  await expect(choose).toHaveCount(0);

  // the office puts the দায়ী's gender right, and the RPM gives her the family
  await setGender(request, DAEE_VOLUNTEER, 'female');
  await daee.getByRole('button', { name: 'দায়ী দিন' }).click();
  const female = choose.getByRole('radio', { name: /দাঈ-স্বেচ্ছাসেবক · মহিলা/ });
  await expect(female).toBeEnabled();
  await female.click();
  await choose.getByRole('button', { name: 'দায়ী দিন' }).click();
  await expect(page.getByText('পরিবারের দায়ী রাখা হয়েছে।')).toBeVisible();
  await expect(daee.getByRole('button', { name: 'দায়ী বদলান' })).toBeVisible();
  await expect(daee.getByText(/থেকে$/)).toBeVisible();
  expect(await noSideways(page)).toBe(true);

  // the Official দায়ী of the area records the exams on a phone
  await onDesk(browser, async (desk) => {
    await signIn(desk, DAEE);
    await desk.goto(record);
    const exams = card(desk, 'পরীক্ষার ফল');
    const enter = async (type: 'প্রাথমিক' | 'সমাপনী', result: 'পাস' | 'ফেল') => {
      await exams.getByRole('button', { name: 'পরীক্ষার ফল লিখুন' }).click();
      const dialog = desk.getByRole('dialog', { name: 'পরীক্ষার ফল লিখুন' });
      // only the beneficiary sits the exams; the family attends the classes
      await expect(dialog.getByText(`উপকারভোগী: ${name}`)).toBeVisible();
      await dialog.getByRole('radio', { name: type }).click();
      await dialog.getByRole('radio', { name: result }).click();
      await dialog.getByRole('button', { name: 'ফল রাখুন' }).click();
      return dialog;
    };
    await enter('প্রাথমিক', 'পাস');
    await expect(desk.getByText('পরীক্ষার ফল লেখা হয়েছে।')).toBeVisible();
    await enter('সমাপনী', 'ফেল');
    await expect(desk.getByText('পরীক্ষার ফল লেখা হয়েছে।')).toBeVisible();
    const table = exams.getByRole('table', { name: 'উপকারভোগীর পরীক্ষার ফল' });
    await expect(table.getByText('পাস')).toBeVisible();
    await expect(table.getByText('ফেল')).toBeVisible();
    await expect(exams.getByRole('definition')).toContainText('ফেল');
    // a retake is a later sitting: a second final of today is refused with the reason
    const again = await enter('সমাপনী', 'পাস');
    await expect(
      again.getByText(
        'এই দিনের এই পরীক্ষায় উপকারভোগীর ফল আগেই লেখা আছে। আবার পরীক্ষা নিলে পরের কোনো দিনের তারিখ দিন।',
      ),
    ).toBeVisible();
    await again.getByRole('button', { name: 'বাতিল' }).click();
    expect(await noSideways(desk)).toBe(true);
  });

  // a failed final leaves the support unpaid: the family waits on no list, and the server refuses it
  await onDesk(browser, async (desk) => {
    await signIn(desk, EXECUTIVE);
    await desk.goto(`/admin/projects/${projectId}/accounts`);
    await expect(desk.getByText('এখন কেউ টাকার অপেক্ষায় নেই।')).toBeVisible();
  });
  const paid = await (
    await apiAs(request, EXECUTIVE)
  ).post(
    `/projects/${projectId}/payments`,
    {
      type: 'beneficiary_support',
      applicationId: id,
      paidOn: new Date().toISOString().slice(0, 10),
      amount: '1000.00',
      methodCode: 'bkash',
      transactionId: `SRF${Date.now()}`,
    },
    { 'Idempotency-Key': crypto.randomUUID() },
  );
  expect(paid.status(), await paid.text()).toBe(409);
  expect(((await paid.json()) as { error: { code: string } }).error.code).toBe(
    'payment.exam_not_passed',
  );
});

// The third part: the passed family's support, its evidence and the follow-up. The Executive pays
// the fixed support from the account tab; the volunteer opens the evidence from their own
// application, keeps the placard and a smaller voucher on the phone without network, and they go
// once it is back; the RPM sends the voucher back with a reason, the volunteer sends only that
// again, and the RPM verifies each item on its own and then completes the evidence; after the PM
// closes the project, the Official দায়ী still writes a follow-up, its photo in the same dialog.
test('the support is paid, the evidence kept offline, sent back once and verified item by item, and a follow-up comes after the close', async ({
  page,
  context,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the volunteer keeps the evidence on a phone');
  test.setTimeout(360_000);
  const { projectId, id, name, beneficiaryId } = await passedSelfReliance(browser, request);

  // the Executive sends the project's cost per beneficiary, never another amount
  await onDesk(browser, async (desk) => {
    await signIn(desk, EXECUTIVE);
    await desk.goto(`/admin/projects/${projectId}/accounts`);
    const due = desk.getByRole('table', { name: 'টাকার অপেক্ষায়' });
    const row = due.getByRole('row', { name: new RegExp(name) });
    await row.getByRole('button', { name: 'টাকা পাঠান' }).click();
    const pay = desk.getByRole('dialog', { name: 'পরিশোধ লিখুন' });
    await expect(pay.getByRole('textbox', { name: /টাকার অঙ্ক/ })).toHaveValue('1000.00');
    await pay.getByRole('combobox', { name: /পদ্ধতি/ }).click();
    await desk.getByRole('option', { name: 'বিকাশ' }).click();
    await pay.getByRole('textbox', { name: /ট্রানজেকশন আইডি/ }).fill(`SR${Date.now()}`);
    await pay.getByRole('button', { name: 'পরিশোধ লিখুন' }).click();
    await expect(desk.getByText('সহায়তার টাকা লেখা হয়েছে।')).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  // the volunteer opens the paid family, then keeps the placard and a voucher without network
  const arrives = dataSetArrives(page);
  await signIn(page, VOLUNTEER);
  await arrives;
  await page.goto(`/my-projects/${projectId}/evidence`);
  await expect(card(page, name).getByText('প্রমাণ বাকি')).toBeVisible();
  // the volunteer's own application leads to the same page
  await page.goto(`/my-applications/${id}`);
  const toEvidence = page.getByRole('link', { name: 'কেনাকাটার প্রমাণ জমা দিন' });
  await expect(toEvidence).toBeVisible();
  await goOffline(context);
  await toEvidence.click();
  // what the office holds is read with network only; the page says so and keeps the new evidence
  await expect(
    page.getByText(/নেটওয়ার্ক নেই, তাই আগে জমা দেওয়া প্রমাণ দেখা যাচ্ছে না/),
  ).toBeVisible();
  const shoot = async (label: string) => {
    const camera = page.getByRole('dialog', { name: `${name}: ${label}` });
    const shutter = camera.getByRole('button', { name: 'ছবি তুলুন' });
    await expect(shutter).toBeEnabled();
    await shutter.click();
    await expect(camera).toHaveCount(0);
  };
  await page.getByRole('button', { name: 'প্লেকার্ডের ছবি তুলুন' }).click();
  await shoot('প্লেকার্ডের ছবি');
  await page.getByRole('button', { name: 'প্লেকার্ড জমা দিন' }).click();
  await expect(
    page.getByText('প্লেকার্ড এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।'),
  ).toBeVisible();
  const addVoucher = async () => {
    await page.getByRole('textbox', { name: /ভাউচারের টাকা/ }).fill('800');
    await page.getByRole('button', { name: 'ভাউচারের ছবি তুলুন' }).click();
    // the browser's camera gives the same still each time, and a project takes a photo only once
    const voucherCamera = page.getByRole('dialog', { name: `${name}: ভাউচারের ছবি` });
    await voucherCamera
      .locator('input[type="file"]')
      .setInputFiles({ name: 'voucher.png', mimeType: 'image/png', buffer: freshPng() });
    await expect(voucherCamera).toHaveCount(0);
    await page.getByRole('button', { name: 'ভাউচার যোগ করুন' }).click();
    await expect(
      page.getByText('ভাউচার এই ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।'),
    ).toBeVisible();
  };
  await addVoucher();
  const chip = page.getByRole('banner').getByRole('link', { name: /সিঙ্কের অবস্থা/ });
  await expect(chip).toHaveAccessibleName(/\dটি বাকি/);
  expect(await noSideways(page)).toBe(true);

  // back online, the records and their photos go, and the chip clears
  await goOnline(context);
  await expect(chip).toHaveAccessibleName('সিঙ্কের অবস্থা', { timeout: 60_000 });
  // the page follows by itself, with no second placard to send
  await expect(page.getByText('প্লেকার্ডের ছবি দেওয়া হয়েছে')).toBeVisible();
  await expect(page.getByText('মোট ভাউচার: ৳ 800')).toBeVisible();
  await expect(page.getByRole('button', { name: 'প্লেকার্ড জমা দিন' })).toHaveCount(0);

  // the RPM reads the difference as the family's own spending, sees the placard large, and sends
  // the voucher back with a reason while the placard is verified on its own
  const decide = async (
    desk: Page,
    item: string,
    action: string,
    done: string,
    reason?: string,
  ) => {
    const evidence = card(desk, 'কেনাকাটার প্রমাণ');
    const button = evidence
      .getByRole('group', { name: item })
      .getByRole('button', { name: action });
    // a photo reaches the server a moment after its record
    await expect(async () => {
      if (!(await button.isVisible())) await desk.reload();
      await expect(button).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    await button.click();
    const confirm = desk.getByRole('alertdialog');
    if (reason) await confirm.getByRole('textbox', { name: /কী ঠিক করতে হবে/ }).fill(reason);
    await confirm.getByRole('button', { name: action }).click();
    await expect(confirm).toHaveCount(0);
    await expect(desk.getByText(done, { exact: true })).toBeVisible();
  };
  const VOUCHER_ITEM = '৳ 800-এর ভাউচার';
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/applications/${id}`);
    const evidence = card(desk, 'কেনাকাটার প্রমাণ');
    await expect(
      evidence.getByText('৳ 200 কম খরচ হয়েছে, এটি উপকারভোগীর ব্যক্তিগত খরচ।'),
    ).toBeVisible();
    await decide(desk, 'প্লেকার্ড', 'যাচাই করুন', 'যাচাই হয়েছে।');
    await evidence.getByRole('button', { name: /প্লেকার্ডের ছবি 1/ }).click();
    const viewer = desk.getByRole('dialog', { name: 'ছবি', exact: true });
    await expect(viewer.getByRole('button', { name: 'ডাউনলোড' })).toBeEnabled();
    await desk.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await decide(desk, VOUCHER_ITEM, 'ফেরত পাঠান', 'ফেরত পাঠানো হয়েছে।', 'ছবি ঝাপসা');
    await expect(evidence.getByText('কারণ: ছবি ঝাপসা')).toBeVisible();
    await expect(evidence.getByText('ফেরত পাঠানোর পর আবার আসেনি: 1টি ভাউচার')).toBeVisible();
    await expect(evidence.getByRole('button', { name: 'প্রমাণ সম্পূর্ণ' })).toHaveCount(0);
  });

  // the volunteer reads why it came back and sends only the voucher again
  await page.reload();
  await expect(page.getByText('ফেরত পাঠানোর কারণ: ছবি ঝাপসা')).toBeVisible();
  await expect(page.getByText(/অফিস ফেরত পাঠিয়েছে: 1টি ভাউচার/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'প্লেকার্ড জমা দিন' })).toHaveCount(0);
  await addVoucher();
  await expect(chip).toHaveAccessibleName('সিঙ্কের অবস্থা', { timeout: 60_000 });
  await expect(page.getByText('মোট ভাউচার: ৳ 800')).toBeVisible();
  expect(await noSideways(page)).toBe(true);

  // the RPM verifies the new voucher and completes the evidence
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/applications/${id}`);
    const evidence = card(desk, 'কেনাকাটার প্রমাণ');
    await expect(evidence).toBeVisible();
    // the voucher sent back has no button any more, so the one left is the new one's
    const waiting = evidence
      .getByRole('group', { name: VOUCHER_ITEM })
      .filter({ hasNotText: 'ছবি ঝাপসা' });
    const verify = waiting.getByRole('button', { name: 'যাচাই করুন' });
    await expect(async () => {
      if (!(await verify.isVisible())) await desk.reload();
      await expect(verify).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    await verify.click();
    await desk.getByRole('alertdialog').getByRole('button', { name: 'যাচাই করুন' }).click();
    await expect(desk.getByText('যাচাই হয়েছে।', { exact: true })).toBeVisible();
    await evidence.getByRole('button', { name: 'প্রমাণ সম্পূর্ণ' }).click();
    const confirm = desk.getByRole('alertdialog', { name: 'প্রমাণ সম্পূর্ণ করবেন?' });
    await expect(
      confirm.getByText('দেওয়া সহায়তার পুরো ৳ 1,000 প্রকল্পের খরচ হিসেবে ধরা হবে।'),
    ).toBeVisible();
    await confirm.getByRole('button', { name: 'প্রমাণ সম্পূর্ণ' }).click();
    await expect(desk.getByText('প্রমাণ সম্পূর্ণ হয়েছে।')).toBeVisible();
    await expect(evidence.getByText(/প্রমাণ সম্পূর্ণ, আর বদলানো যাবে না।/)).toBeVisible();
    await expect(evidence.getByRole('button', { name: 'যাচাই করুন' })).toHaveCount(0);
  });

  // the completed evidence is locked: the server refuses to send a verified voucher back
  const rpm = await apiAs(request, RPM);
  const read = await rpm.get(`/applications/${id}/evidence`);
  expect(read.ok(), await read.text()).toBe(true);
  const [voucher] = ((await read.json()) as { data: { vouchers: { id: string }[] } }).data.vouchers;
  const sentBack = await rpm.post(`/applications/${id}/evidence/${voucher!.id}/return`, {
    reason: 'the amount is wrong',
  });
  expect(sentBack.status(), await sentBack.text()).toBe(409);
  expect(((await sentBack.json()) as { error: { code: string } }).error.code).toBe(
    'evidence.locked',
  );

  // the volunteer finds it complete, with nothing left to add
  await page.reload();
  await expect(page.getByText(/সহায়তা দেওয়া হয়েছে: ৳ 1,000/)).toBeVisible();
  await expect(page.getByText(/প্রমাণ সম্পূর্ণ, আর বদলানো যাবে না।/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'ভাউচার যোগ করুন' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'প্লেকার্ড জমা দিন' })).toHaveCount(0);

  // the PM closes the project; the Official দায়ী still records a follow-up with its photo
  await closeProject(request, projectId);
  await onDesk(browser, async (desk) => {
    await signIn(desk, DAEE);
    await desk.goto(`/admin/beneficiaries/${beneficiaryId}?tab=help`);
    await expect(desk.getByRole('heading', { level: 1, name })).toBeVisible();
    await desk.getByRole('button', { name: 'ফলো-আপ লিখুন' }).click();
    const dialog = desk.getByRole('dialog', { name: 'ফলো-আপ লিখুন' });
    await dialog.getByRole('textbox', { name: /মন্তব্য/ }).fill('দোকান ভালো চলছে');
    await dialog
      .getByLabel('গ্যালারি থেকে নিন')
      .setInputFiles({ name: 'dokan.png', mimeType: 'image/png', buffer: freshPng() });
    await expect(dialog.getByText('dokan.png')).toBeVisible();
    // one press keeps the comment and then its photo, and the dialog closes by itself
    await dialog.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
    await expect(
      desk.getByRole('status').filter({ hasText: 'ফলো-আপ সংরক্ষণ হয়েছে' }).first(),
    ).toBeVisible();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    const entry = desk
      .getByRole('region', { name: 'ফলো-আপ', exact: true })
      .locator('section')
      .first();
    await expect(entry.getByText(/^স্বাবলম্বী/)).toBeVisible();
    await expect(entry.getByText('দোকান ভালো চলছে')).toBeVisible();
    await expect(entry.getByRole('button', { name: /ফলো-আপের ছবি 1/ })).toBeVisible();
    // the photo is in, so nothing more is asked for
    await expect(entry.getByRole('button', { name: 'ছবি যোগ করুন' })).toHaveCount(0);
    expect(await noSideways(desk)).toBe(true);
  });
});
