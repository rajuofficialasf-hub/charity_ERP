import { expect, type Page, test } from '@playwright/test';
import { choose, signIn } from './support/admin';
import { onDesk } from './support/applications';
import {
  accountOf,
  DISTRIBUTION_PM,
  distributionProject,
  RPM,
  VOLUNTEER,
  VOLUNTEER_NAME,
} from './support/distribution';
import { dataSetArrives, freshPng, goOffline, goOnline } from './support/offline';
import { lifecycleMove, state } from './support/projects';
import { pickFrom } from './support/select';

// The distribution of a package project end to end: the region's RPM sends a volunteer three
// packages to a courier office typed on the spot; the volunteer confirms them on the phone, gives
// one person their package with the day's group photo taken in the app, and writes one package
// left, and reports that the second person died; the RPM sees the account, verifies the figure,
// confirms the death on the application, and the PM closes the project only with the reason the
// unbalanced account asks, then closes the alert the difference opened on the session's summary
// and finds it among the closed ones of the alerts page. One project of this run with volunteer
// 15 assigned and consenting through the API, as the application journeys do
// (docs/testing/DEMO_ACCOUNTS.md).

/**
 * Opens today's distribution and waits for the pull that starts with the page: its strip under the
 * header moves the whole page when it goes, and a press on a moving button is lost.
 */
async function openToday(page: Page, projectId: string): Promise<void> {
  const pull = page.waitForResponse((r) => r.url().includes('/api/v1/sync/snapshot'));
  await page.goto(`/my-projects/${projectId}/distribution`);
  await pull;
  await expect(page.getByText('সিঙ্ক হচ্ছে')).toHaveCount(0);
}

test('packages go out, are received, given and counted, and the close asks why the account differs', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the fake camera of the group photo is the phone’s');
  test.setTimeout(240_000);
  const { projectId, title, names, ids } = await distributionProject(browser, request, [
    'রহিমা',
    'করিমন',
  ]);

  // the RPM sends three packages; the volunteer keeps no courier office yet, so one is typed
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    await desk.getByRole('button', { name: 'মাল পাঠান' }).click();
    const dialog = desk.getByRole('dialog', { name: 'মাল পাঠান' });
    await choose(desk, 'স্বেচ্ছাসেবক', VOLUNTEER_NAME);
    await expect(
      dialog.getByText('স্বেচ্ছাসেবকের প্রোফাইলে কুরিয়ারের ঠিকানা নেই। ঠিকানা লিখুন।'),
    ).toBeVisible();
    await dialog.getByRole('textbox', { name: /প্যাকেটের সংখ্যা/ }).fill('3');
    await dialog.getByRole('textbox', { name: /কুরিয়ার অফিস/ }).fill('সুন্দরবন কুরিয়ার, সাভার');
    await dialog.getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ }).fill('বাজার রোড, সাভার');
    await dialog.getByRole('button', { name: 'পাঠান', exact: true }).click();
    await expect(desk.getByText(`${VOLUNTEER_NAME}-কে 3টি প্যাকেট পাঠানো হয়েছে।`)).toBeVisible();
    const sent = desk.getByRole('table', { name: 'পাঠানো মাল' });
    await expect(sent.getByText('রিসিভের অপেক্ষায়')).toBeVisible();
  });

  // the volunteer confirms the three on the phone, with the day of distribution today
  const arrives = dataSetArrives(page);
  await signIn(page, VOLUNTEER);
  await arrives;
  await page.goto(`/my-projects/${projectId}/receive`);
  await expect(page.getByRole('heading', { level: 1, name: 'প্যাকেট রিসিভ' })).toBeVisible();
  await expect(page.getByText(/3টি প্যাকেট পাঠানো হয়েছে/)).toBeVisible();
  await expect(page.getByText('সুন্দরবন কুরিয়ার, সাভার')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /কয়টি প্যাকেট পেয়েছেন/ })).toHaveValue('3');
  await page.getByRole('button', { name: 'রিসিভ নিশ্চিত করুন' }).click();
  await expect(page.getByText('রিসিভ নিশ্চিত হয়েছে।')).toBeVisible();

  // today's list: one person gets the package, the day's group photo goes with the save
  await openToday(page, projectId);
  await expect(page.getByRole('heading', { level: 1, name: 'আজকের বিতরণ' })).toBeVisible();
  const waiting = page.getByRole('list', { name: 'প্যাকেটের অপেক্ষায়' });
  await expect(waiting.getByText(names[0])).toBeVisible();
  await expect(waiting.getByText(names[1])).toBeVisible();
  await waiting.getByRole('checkbox', { name: names[0] }).check();
  await page.getByRole('button', { name: 'বাছাই করা সবাই পেয়েছেন' }).click();
  await page.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  await expect(page.getByText('আজকের দলীয় ছবি তুলুন, তারপর সংরক্ষণ করুন।')).toBeVisible();
  await page.getByRole('button', { name: 'দলীয় ছবি তুলুন' }).click();
  const camera = page.getByRole('dialog', { name: 'আজকের দলীয় ছবি' });
  const shutter = camera.getByRole('button', { name: 'ছবি তুলুন' });
  await expect(shutter).toBeEnabled();
  await shutter.click();
  await expect(page.getByText('দলীয় ছবিটি এই সংরক্ষণের সঙ্গে যাবে')).toBeVisible();
  await page.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  await expect(page.getByText('সংরক্ষণ হয়েছে। অফিসে পাঠানো হচ্ছে।')).toBeVisible();
  const kept = page.getByRole('list', { name: 'এই ফোনে সংরক্ষিত' });
  await expect(kept.getByText(names[0])).toBeVisible();
  await expect(kept.getByText('পাঠানো হয়েছে')).toBeVisible({ timeout: 30_000 });
  await expect(waiting.getByText(names[0])).toHaveCount(0);

  // the second person died: the report goes to the office, which decides it
  await waiting.getByRole('button', { name: new RegExp(names[1]) }).click();
  await page.getByRole('menuitem', { name: 'মারা গেছেন বা এলাকা ছেড়েছেন' }).click();
  await page.getByRole('radio', { name: 'মারা গেছেন' }).check();
  await page.getByRole('textbox', { name: /^কারণ/ }).fill('প্রতিবেশী জানালেন');
  await page.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  await expect(kept.getByText(names[1])).toBeVisible();
  await expect(kept.getByText('পাঠানো হয়েছে')).toHaveCount(2, { timeout: 30_000 });

  // one package left, written on the receive page, while the account says two
  await page.goto(`/my-projects/${projectId}/receive`);
  const left = page.getByRole('form', { name: 'অবশিষ্ট প্যাকেট' });
  await left.getByRole('textbox', { name: /অবশিষ্ট প্যাকেট/ }).fill('1');
  await left.getByRole('textbox', { name: /সেগুলো কী করেছেন/ }).fill('অফিসে ফেরত দিয়েছি');
  await left.getByRole('button', { name: 'অবশিষ্ট জমা দিন' }).click();
  await expect(page.getByText('অবশিষ্টের হিসাব জমা হয়েছে।')).toBeVisible();
  await expect(page.getByText('অফিসের যাচাইয়ের অপেক্ষায়')).toBeVisible();

  // the RPM reads the account, one package unaccounted, and verifies the figure
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    const row = accountOf(desk);
    await expect(row.getByText('1 · যাচাই বাকি')).toBeVisible();
    await expect(row.getByText('হিসাব মেলেনি · 1')).toBeVisible();
    await expect(
      desk.getByRole('table', { name: 'পাঠানো মাল' }).getByText('3টি পেয়েছেন'),
    ).toBeVisible();
    await row.getByRole('button', { name: `${VOLUNTEER_NAME}-এর অবশিষ্ট যাচাই করুন` }).click();
    const verify = desk.getByRole('alertdialog', { name: `${VOLUNTEER_NAME}-এর অবশিষ্ট যাচাই` });
    await expect(verify.getByText('1টি প্যাকেট অবশিষ্ট')).toBeVisible();
    await verify.getByRole('button', { name: 'যাচাই করুন' }).click();
    await expect(
      desk.getByText(`${VOLUNTEER_NAME}-এর অবশিষ্টের হিসাব যাচাই হয়েছে।`),
    ).toBeVisible();
    await expect(row.getByText('1 · যাচাই হয়েছে')).toBeVisible();

    // the reported death waits on the application, where the RPM confirms it
    await desk.goto(`/admin/applications/${ids[1]}`);
    await expect(desk.getByRole('heading', { name: 'মৃত্যু বা এলাকা ছাড়ার খবর' })).toBeVisible();
    await expect(desk.getByText('সিদ্ধান্তের অপেক্ষায়')).toBeVisible();
    await expect(desk.getByText('প্রতিবেশী জানালেন')).toBeVisible();
    await desk.getByRole('button', { name: 'খবর নিশ্চিত করুন' }).click();
    const confirm = desk.getByRole('dialog', { name: 'খবরটি নিশ্চিত করবেন?' });
    await confirm.getByRole('textbox', { name: /^অফিসের কারণ/ }).fill('ইউপি সদস্য নিশ্চিত করেছেন');
    await confirm.getByRole('button', { name: 'খবর নিশ্চিত করুন' }).click();
    await expect(desk.getByText('খবরটি নিশ্চিত হয়েছে।')).toBeVisible();
    await expect(desk.getByText('নিশ্চিত হয়েছে', { exact: true })).toBeVisible();
  });

  // the PM closes: the server refuses the unbalanced account until its reason is written
  await onDesk(browser, async (desk) => {
    await signIn(desk, DISTRIBUTION_PM);
    await desk.goto(`/admin/projects/${projectId}`);
    const closing = await lifecycleMove(desk, 'বন্ধ শুরু করুন');
    await expect(closing).toHaveCount(0);
    await expect(state(desk, 'বন্ধ হচ্ছে')).toBeVisible();
    const close = await lifecycleMove(desk, 'প্রকল্প বন্ধ করুন');
    const why = close.getByRole('textbox', { name: /হিসাব না মেলার কারণ/ });
    await expect(why).toBeVisible();
    await expect(close.getByText(/মালের হিসাব মেলেনি: 1টি/)).toBeVisible();
    await why.fill('একটি প্যাকেট পথে খোয়া গেছে');
    await close.getByRole('button', { name: 'প্রকল্প বন্ধ করুন', exact: true }).click();
    await expect(close).toHaveCount(0);
    await expect(state(desk, 'বন্ধ')).toBeVisible();

    // the difference stands as an alert on the summary, which the PM closes with a comment
    const alerts = desk.getByRole('region', { name: 'সতর্কবার্তা', exact: true });
    const unbalanced = alerts.getByRole('listitem').filter({ hasText: 'মালের হিসাব মেলেনি' });
    await expect(
      unbalanced.getByText('প্রকল্প বন্ধের সময় মালের হিসাব মেলেনি। গরমিল 1।'),
    ).toBeVisible();
    await unbalanced.getByRole('button', { name: 'বন্ধ করুন' }).click();
    const comment = desk.getByRole('alertdialog', { name: 'সতর্কবার্তা বন্ধ করুন' });
    await expect(comment.getByRole('button', { name: 'বন্ধ করুন' })).toBeDisabled();
    await comment.getByRole('textbox', { name: /^মন্তব্য/ }).fill('কুরিয়ারের সঙ্গে মিটমাট হয়েছে');
    await comment.getByRole('button', { name: 'বন্ধ করুন' }).click();
    await expect(alerts.getByText('সতর্কবার্তা বন্ধ হয়েছে')).toBeVisible();
    await expect(unbalanced).toHaveCount(0);

    // it now stands among the closed alerts of the list across the sessions
    await alerts.getByRole('link', { name: 'সব সতর্কবার্তা' }).click();
    await expect(desk.getByRole('heading', { level: 1, name: 'সতর্কবার্তা' })).toBeVisible();
    await desk.getByRole('tab', { name: 'বন্ধ', exact: true }).click();
    await expect(desk).toHaveURL(/status=resolved/);
    const closed = desk
      .getByRole('table', { name: 'সতর্কবার্তার তালিকা' })
      .getByRole('row')
      .filter({ hasText: 'মালের হিসাব মেলেনি' });
    await expect(closed.getByText('মন্তব্য: কুরিয়ারের সঙ্গে মিটমাট হয়েছে')).toBeVisible();
    await expect(closed.getByRole('button', { name: 'বন্ধ করুন' })).toHaveCount(0);
  });

  // the closed project stays on the volunteer's phone list, to read only
  await page.goto('/my-projects');
  const card = page
    .getByRole('list', { name: 'আমার প্রকল্পের তালিকা' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: title }) });
  await expect(card.getByText('বন্ধ', { exact: true })).toBeVisible();
  await page.goto(`/my-projects/${projectId}`);
  await expect(page.getByText('প্রকল্পটি বন্ধ হয়ে গেছে। এখানে শুধু দেখা যাবে।')).toBeVisible();
  await expect(page.getByRole('link', { name: 'নতুন আবেদন' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'আজকের বিতরণ' })).toHaveCount(0);
  await page.getByRole('link', { name: 'প্যাকেট রিসিভ' }).click();
  await expect(page.getByText('3টি পেয়েছেন', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'রিসিভ নিশ্চিত করুন' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'অবশিষ্ট জমা দিন' })).toHaveCount(0);
});

test("today's distribution given offline reaches the office, and a balanced account closes with no reason", async ({
  page,
  context,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the fake camera of the group photo is the phone’s');
  test.setTimeout(240_000);
  const { projectId, names } = await distributionProject(browser, request, ['রহিমা', 'করিমন']);

  // the RPM sends two packages, one for each person, to a courier office typed on the spot
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    await desk.getByRole('button', { name: 'মাল পাঠান' }).click();
    const dialog = desk.getByRole('dialog', { name: 'মাল পাঠান' });
    await choose(desk, 'স্বেচ্ছাসেবক', VOLUNTEER_NAME);
    await dialog.getByRole('textbox', { name: /প্যাকেটের সংখ্যা/ }).fill('2');
    // the fields always show, filled from the profile when it keeps an office; typing replaces it
    await dialog.getByRole('textbox', { name: /কুরিয়ার অফিস/ }).fill('সুন্দরবন কুরিয়ার, সাভার');
    await dialog.getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ }).fill('বাজার রোড, সাভার');
    await dialog.getByRole('button', { name: 'পাঠান', exact: true }).click();
    await expect(desk.getByText(`${VOLUNTEER_NAME}-কে 2টি প্যাকেট পাঠানো হয়েছে।`)).toBeVisible();
  });

  // the volunteer confirms both with the network on
  const arrives = dataSetArrives(page);
  await signIn(page, VOLUNTEER);
  await arrives;
  await page.goto(`/my-projects/${projectId}/receive`);
  await expect(page.getByText(/2টি প্যাকেট পাঠানো হয়েছে/)).toBeVisible();
  await page.getByRole('button', { name: 'রিসিভ নিশ্চিত করুন' }).click();
  await expect(page.getByText('রিসিভ নিশ্চিত হয়েছে।')).toBeVisible();

  // at the gathering the network is gone: both get their package, with the day's group photo
  await openToday(page, projectId);
  const waiting = page.getByRole('list', { name: 'প্যাকেটের অপেক্ষায়' });
  await expect(waiting.getByText(names[1])).toBeVisible();
  await goOffline(context);
  for (const name of names) await waiting.getByRole('checkbox', { name }).check();
  await page.getByRole('button', { name: 'বাছাই করা সবাই পেয়েছেন' }).click();
  await page.getByRole('button', { name: 'দলীয় ছবি তুলুন' }).click();
  const camera = page.getByRole('dialog', { name: 'আজকের দলীয় ছবি' });
  const shutter = camera.getByRole('button', { name: 'ছবি তুলুন' });
  await expect(shutter).toBeEnabled();
  await shutter.click();
  await expect(page.getByText('দলীয় ছবিটি এই সংরক্ষণের সঙ্গে যাবে')).toBeVisible();
  await page.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  const kept = page.getByRole('list', { name: 'এই ফোনে সংরক্ষিত' });
  for (const name of names) await expect(kept.getByText(name)).toBeVisible();
  await expect(kept.getByText('পাঠানো হয়েছে')).toHaveCount(0);

  // the network returns and both rows reach the office
  await goOnline(context);
  await expect(kept.getByText('পাঠানো হয়েছে')).toHaveCount(2, { timeout: 30_000 });

  // nothing is left in hand
  await page.goto(`/my-projects/${projectId}/receive`);
  const left = page.getByRole('form', { name: 'অবশিষ্ট প্যাকেট' });
  await left.getByRole('textbox', { name: /অবশিষ্ট প্যাকেট/ }).fill('0');
  await left.getByRole('button', { name: 'অবশিষ্ট জমা দিন' }).click();
  await expect(page.getByText('অবশিষ্টের হিসাব জমা হয়েছে।')).toBeVisible();

  // the RPM finds the account balanced and verifies it
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    const row = accountOf(desk);
    await expect(row.getByText('0 · যাচাই বাকি')).toBeVisible();
    await expect(row.getByText('হিসাব মিলেছে')).toBeVisible();
    await row.getByRole('button', { name: `${VOLUNTEER_NAME}-এর অবশিষ্ট যাচাই করুন` }).click();
    const verify = desk.getByRole('alertdialog', { name: `${VOLUNTEER_NAME}-এর অবশিষ্ট যাচাই` });
    await verify.getByRole('button', { name: 'যাচাই করুন' }).click();
    await expect(row.getByText('0 · যাচাই হয়েছে')).toBeVisible();
  });

  // the PM closes the balanced project, and no reason for a difference is asked
  await onDesk(browser, async (desk) => {
    await signIn(desk, DISTRIBUTION_PM);
    await desk.goto(`/admin/projects/${projectId}`);
    await expect(await lifecycleMove(desk, 'বন্ধ শুরু করুন')).toHaveCount(0);
    await expect(state(desk, 'বন্ধ হচ্ছে')).toBeVisible();
    // the reason field shows only after the server refuses an unbalanced account, so the first
    // confirm closing the dialog is the proof that none was asked
    const close = await lifecycleMove(desk, 'প্রকল্প বন্ধ করুন');
    await expect(close).toHaveCount(0);
    await expect(state(desk, 'বন্ধ')).toBeVisible();
    // and the close leaves the session with no open alert, an unbalanced account's among them
    const alerts = desk.getByRole('region', { name: 'সতর্কবার্তা', exact: true });
    await expect(alerts.getByText('খোলা সতর্কবার্তা নেই')).toBeVisible();
  });
});

test('a photo the office refuses waits in the sync centre with its reason, and a new one takes its place', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the fake camera of the row photo is the phone’s');
  test.setTimeout(240_000);
  const { projectId, names } = await distributionProject(browser, request, ['জমিলা']);
  const [name] = names;

  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    await desk.getByRole('button', { name: 'মাল পাঠান' }).click();
    const dialog = desk.getByRole('dialog', { name: 'মাল পাঠান' });
    await choose(desk, 'স্বেচ্ছাসেবক', VOLUNTEER_NAME);
    await dialog.getByRole('textbox', { name: /প্যাকেটের সংখ্যা/ }).fill('1');
    await dialog.getByRole('textbox', { name: /কুরিয়ার অফিস/ }).fill('সুন্দরবন কুরিয়ার, সাভার');
    await dialog.getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ }).fill('বাজার রোড, সাভার');
    await dialog.getByRole('button', { name: 'পাঠান', exact: true }).click();
    await expect(desk.getByText(`${VOLUNTEER_NAME}-কে 1টি প্যাকেট পাঠানো হয়েছে।`)).toBeVisible();
  });
  const arrives = dataSetArrives(page);
  await signIn(page, VOLUNTEER);
  await arrives;
  await page.goto(`/my-projects/${projectId}/receive`);
  await page.getByRole('button', { name: 'রিসিভ নিশ্চিত করুন' }).click();
  await expect(page.getByText('রিসিভ নিশ্চিত হয়েছে।')).toBeVisible();

  // the office answers the row's first photo as a copy of one it already holds
  let refuse = true;
  await page.route('**/api/v1/upload-sessions/*/finalize', async (route) => {
    if (!refuse) return route.continue();
    refuse = false;
    await route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          code: 'file.duplicate',
          messageKey: 'errors.file.duplicate',
          message: 'একই ফাইল এই প্রকল্পে আগেই আছে।',
          requestId: 'req_e2e_duplicate',
        },
      }),
    });
  });
  await openToday(page, projectId);
  const waiting = page.getByRole('list', { name: 'প্যাকেটের অপেক্ষায়' });
  await waiting.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByRole('menuitem', { name: 'নষ্ট বা হারানো' }).click();
  await page.getByRole('textbox', { name: /^কারণ/ }).fill('বৃষ্টিতে ভিজে গেছে');
  await waiting.getByRole('button', { name: 'ছবি তুলুন' }).click();
  const camera = page.getByRole('dialog', { name: `প্রমাণের ছবি: ${name}` });
  const shutter = camera.getByRole('button', { name: 'ছবি তুলুন' });
  await expect(shutter).toBeEnabled();
  await shutter.click();
  // the camera closes before the save, so the press reaches the page
  await expect(camera).toBeHidden();
  await page.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  await expect(page.getByText('সংরক্ষণ হয়েছে। অফিসে পাঠানো হচ্ছে।')).toBeVisible();
  // damaged goods leave the person waiting for a package, with today's outcome beside the name
  await expect(waiting.getByText('আজ: নষ্ট বা হারানো')).toBeVisible({ timeout: 30_000 });
  await expect(waiting.getByText('পাঠানো হয়েছে')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByRole('list', { name: 'এই ফোনে সংরক্ষিত' })).toHaveCount(0);

  // the refused photo waits for the person, with the office's reason
  await page.goto('/sync');
  const refused = page.getByRole('region', { name: /ফেরত আসা ছবি/ });
  await expect(refused.getByText('একই ফাইল এই প্রকল্পে আগেই আছে।')).toBeVisible({
    timeout: 60_000,
  });
  await refused.getByRole('link', { name: 'আবার ছবি তুলুন' }).click();
  const again = page.getByRole('dialog', { name: `প্রমাণের ছবি: ${name}` });
  await expect(again.getByRole('button', { name: 'ছবি তুলুন' })).toBeEnabled();
  await again.getByRole('button', { name: 'ছবি তুলুন' }).click();
  await expect(page.getByText('নতুন ছবি রাখা হয়েছে। নেট এলে অফিসে যাবে।')).toBeVisible();

  // the new photo reaches the office, and nothing is left refused
  await expect(async () => {
    await page.goto('/sync');
    await expect(page.getByText(/1টি ছবি পাঠানো হয়েছে/)).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.getByRole('region', { name: /ফেরত আসা ছবি/ })).toHaveCount(0);

  // the office sends a new package, and the same person gets it later the same day; only then
  // do they leave the waiting list
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    await desk.getByRole('button', { name: 'মাল পাঠান' }).click();
    const dialog = desk.getByRole('dialog', { name: 'মাল পাঠান' });
    await choose(desk, 'স্বেচ্ছাসেবক', VOLUNTEER_NAME);
    await dialog.getByRole('textbox', { name: /প্যাকেটের সংখ্যা/ }).fill('1');
    await dialog.getByRole('textbox', { name: /কুরিয়ার অফিস/ }).fill('সুন্দরবন কুরিয়ার, সাভার');
    await dialog.getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ }).fill('বাজার রোড, সাভার');
    await dialog.getByRole('button', { name: 'পাঠান', exact: true }).click();
    await expect(desk.getByText(`${VOLUNTEER_NAME}-কে 1টি প্যাকেট পাঠানো হয়েছে।`)).toBeVisible();
  });
  await page.goto(`/my-projects/${projectId}/receive`);
  await page.getByRole('button', { name: 'রিসিভ নিশ্চিত করুন' }).click();
  await expect(page.getByText('রিসিভ নিশ্চিত হয়েছে।')).toBeVisible();
  await openToday(page, projectId);
  await expect(waiting.getByText('আজ: নষ্ট বা হারানো')).toBeVisible();
  await waiting.getByRole('button', { name: 'পেয়েছেন' }).click();
  await page.getByRole('button', { name: 'দলীয় ছবি তুলুন' }).click();
  const group = page.getByRole('dialog', { name: 'আজকের দলীয় ছবি' });
  await expect(group.getByRole('button', { name: 'ছবি তুলুন' })).toBeEnabled();
  await group.getByRole('button', { name: 'ছবি তুলুন' }).click();
  await expect(group).toBeHidden();
  await page.getByRole('button', { name: 'সংরক্ষণ করুন' }).click();
  const kept = page.getByRole('list', { name: 'এই ফোনে সংরক্ষিত' });
  await expect(kept.getByText(name)).toBeVisible();
  await expect(kept.getByText('পাঠানো হয়েছে')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('এই প্রকল্পে প্যাকেটের অপেক্ষায় কেউ নেই।')).toBeVisible();
});

test('the office records damaged goods for the volunteer with their photo, and the alert says it came', async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the receipt is confirmed on the phone');
  test.setTimeout(240_000);
  const { projectId, names } = await distributionProject(browser, request, ['সালমা']);
  const [name] = names;

  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    await desk.getByRole('button', { name: 'মাল পাঠান' }).click();
    const dialog = desk.getByRole('dialog', { name: 'মাল পাঠান' });
    await choose(desk, 'স্বেচ্ছাসেবক', VOLUNTEER_NAME);
    await dialog.getByRole('textbox', { name: /প্যাকেটের সংখ্যা/ }).fill('1');
    await dialog.getByRole('textbox', { name: /কুরিয়ার অফিস/ }).fill('সুন্দরবন কুরিয়ার, সাভার');
    await dialog.getByRole('textbox', { name: /কুরিয়ারের ঠিকানা/ }).fill('বাজার রোড, সাভার');
    await dialog.getByRole('button', { name: 'পাঠান', exact: true }).click();
    await expect(desk.getByText(`${VOLUNTEER_NAME}-কে 1টি প্যাকেট পাঠানো হয়েছে।`)).toBeVisible();
  });
  const arrives = dataSetArrives(page);
  await signIn(page, VOLUNTEER);
  await arrives;
  await page.goto(`/my-projects/${projectId}/receive`);
  await page.getByRole('button', { name: 'রিসিভ নিশ্চিত করুন' }).click();
  await expect(page.getByText('রিসিভ নিশ্চিত হয়েছে।')).toBeVisible();

  // the package was spoiled in the volunteer's hands; the RPM writes it with its photo
  await onDesk(browser, async (desk) => {
    await signIn(desk, RPM);
    await desk.goto(`/admin/projects/${projectId}/distribution`);
    await accountOf(desk)
      .getByRole('button', { name: `${VOLUNTEER_NAME}-এর হয়ে বিতরণ লিখুন` })
      .click();
    const dialog = desk.getByRole('dialog', { name: `${VOLUNTEER_NAME}-এর হয়ে বিতরণ লিখুন` });
    await pickFrom(desk, dialog.getByRole('combobox', { name: /আবেদন/ }));
    await expect(dialog.getByRole('combobox', { name: /আবেদন/ })).toContainText(name);
    await pickFrom(desk, dialog.getByRole('combobox', { name: /ফলাফল/ }), 'নষ্ট বা হারানো');
    await dialog.getByRole('textbox', { name: /কারণ/ }).fill('বৃষ্টিতে ভিজে নষ্ট');
    await dialog
      .getByLabel('গ্যালারি থেকে নিন')
      .setInputFiles({ name: 'damage.png', mimeType: 'image/png', buffer: freshPng() });
    await expect(dialog.getByText('damage.png')).toBeVisible();
    await dialog.getByRole('button', { name: 'লিখুন' }).click();
    await expect(desk.getByText(`${VOLUNTEER_NAME}-এর আবেদনের বিতরণ লেখা হয়েছে।`)).toBeVisible();

    // the alert the damage raised tells that its photo came
    await desk.goto(`/admin/alerts?kind=damaged_goods&projectId=${projectId}`);
    await expect(desk.getByText('ছবি এসেছে').first()).toBeVisible();
    await expect(desk.getByRole('button', { name: 'ছবি যোগ করুন' })).toHaveCount(0);
  });
});
