import AxeBuilder from '@axe-core/playwright';
import { devices, expect, type Page, test } from '@playwright/test';
import { scan, signIn, switchLanguage } from './support/admin';
import { openRecord } from './support/applications';
import { DEMO_FINISHED, demoReadyForm } from './support/demo-form';
import {
  dayFromToday,
  digits,
  openFixList,
  ownQuestion,
  pick,
  publish,
  questionTexts,
  saved,
  settled,
} from './support/forms';
import {
  chooseIn,
  code,
  finishSetup,
  newDraft,
  projectIdOf,
  section,
  UCD,
} from './support/projects';

// The form journey against the demo seed (docs/testing/DEMO_ACCOUNTS.md): the Monitoring Team
// builds a ready form with the seven identity marks, a calculation and a condition, and publishes
// it; the PM places it on a project and switches the public link on; an applicant sends it on a
// phone; the Monitoring Team publishes version 2, the PM takes it, and the same link then opens
// it. The entry sent on version 1 keeps its answers as they were, and the project's RPM opens its
// verification from the office's list.
const MONITORING = 'monitoring@example.org';
const PM = 'pm.ucd@example.org';
const RPM = 'rpm.dhaka@example.org';

// a step that cannot happen fails on its own line instead of at the end of the journey
test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

/** Marks the chosen question with an identity role in the settings pane. */
async function mark(page: Page, role: string) {
  await chooseIn(page, page.locator('main'), 'এটি পরিচয়ের কোন প্রশ্ন', role);
  const tag = role.replace(/ \(.*\)$/, '');
  await expect(page.locator('main').getByText(`পরিচয়: ${tag}`).first()).toBeVisible();
}

/**
 * A new ready form for beneficiary applications, empty, open in the builder. Its key comes from
 * the English name and the moment it is made, so tests that start together give different names.
 */
async function newReadyForm(page: Page, title: string, english: string) {
  await page.goto('/admin/ready-forms');
  await page.getByRole('button', { name: 'নতুন তৈরি ফর্ম' }).click();
  const create = page.getByRole('dialog', { name: 'নতুন তৈরি ফর্ম' });
  await create.getByRole('textbox', { name: /ফর্মের নাম \(বাংলা\)/ }).fill(title);
  await create.getByRole('textbox', { name: /ফর্মের নাম \(ইংরেজি\)/ }).fill(english);
  await expect(create.getByRole('radio', { name: 'উপকারভোগীর আবেদন' })).toBeChecked();
  await create.getByRole('button', { name: 'তৈরি করুন' }).click();
  await expect(page).toHaveURL(/\/admin\/ready-forms\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('form-head').getByText('সংস্করণ 1: খসড়া')).toBeVisible();
  await expect(page.getByTestId('form-head').getByText('1টি অংশ · 0টি প্রশ্ন')).toBeVisible();
}

test('the Monitoring Team builds a ready form, the PM places it, an applicant sends it, and version 2 follows', async ({
  page,
  browser,
}, info) => {
  test.skip(
    info.project.name !== 'desktop',
    'the builders work on a computer; the applicant gets a phone page of its own',
  );
  test.setTimeout(420_000);

  // the Monitoring Team: a new ready form for beneficiary applications, empty
  await signIn(page, MONITORING);
  const title = `স্বাবলম্বী আবেদন ${code()}`;
  await newReadyForm(page, title, 'Self-reliance application');
  const readyUrl = page.url();

  // the identity questions, written by the builder and marked one by one
  const identity: [string, [string, string], string, [string, string][]?][] = [
    ['ছোট লেখা', ['জাতীয় পরিচয়পত্র নম্বর', 'NID number'], 'এনআইডি বা জন্মনিবন্ধন নম্বর'],
    ['ছোট লেখা', ['উপকারভোগীর নাম', "Beneficiary's name"], 'নাম'],
    ['ছোট লেখা', ['পিতা/স্বামীর নাম', "Father's or husband's name"], 'পিতা বা স্বামীর নাম'],
    ['মোবাইল নম্বর', ['মোবাইল নম্বর', 'Mobile number'], 'মোবাইল নম্বর'],
    [
      'তালিকা থেকে একটি',
      ['লিঙ্গ', 'Gender'],
      'লিঙ্গ',
      [
        ['পুরুষ', 'Male'],
        ['নারী', 'Female'],
      ],
    ],
    ['ঠিকানা', ['ঠিকানা', 'Address'], 'ঠিকানা (বিভাগ থেকে ইউনিয়ন)'],
    ['ছোট লেখা', ['গ্রাম', 'Village'], 'গ্রাম'],
  ];
  // the first six only: a publish without the village names the missing role
  for (const [type, label, role, options] of identity.slice(0, 6)) {
    await ownQuestion(page, 'অংশ 1', type, label, options);
    await mark(page, role);
  }
  await saved(page);
  // the save state stays in view while the form scrolls under it, the page title gone above
  // (from the top, a short way: the shell's menu makes the page longer than the form)
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(640, 500);
  await page.mouse.wheel(0, 600);
  await expect(page.getByRole('heading', { level: 1 })).not.toBeInViewport();
  await expect(
    page.getByTestId('form-head').getByText('সংরক্ষিত', { exact: true }),
  ).toBeInViewport();
  await page.mouse.wheel(0, -600);
  // Publish does not ask while something is left: it opens the list, which names the role
  await page.getByRole('button', { name: 'প্রকাশ করুন', exact: true }).click();
  const fixes = page.getByRole('dialog', { name: 'প্রকাশের আগে ঠিক করুন' });
  await expect(fixes.getByText('পরিচয়ের প্রশ্ন বাকি: গ্রাম', { exact: true })).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(fixes).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'প্রকাশের আগে ঠিক করুন (1)', exact: true }),
  ).toBeVisible();
  const [vType, vLabel, vRole] = identity[6]!;
  await ownQuestion(page, 'অংশ 1', vType, vLabel);
  await mark(page, vRole);

  // a second section: two numbers of the form's own with their total, and a question shown only
  // when the first number is above zero
  await page.getByRole('button', { name: 'নতুন অংশ' }).click();
  // the new section is chosen, its title a button on the canvas; its question list is empty yet
  await expect(page.getByRole('button', { name: 'অংশ 2', exact: true })).toBeVisible();
  await ownQuestion(page, 'অংশ 2', 'সংখ্যা', ['পুরুষ সদস্য', 'Male members']);
  await ownQuestion(page, 'অংশ 2', 'সংখ্যা', ['নারী সদস্য', 'Female members']);
  await ownQuestion(page, 'অংশ 2', 'নিজে থেকে হিসাব', ['মোট সদস্য', 'All members']);
  await page.getByRole('button', { name: 'হিসাবের নিয়ম দিন' }).click();
  const calc = page.getByRole('dialog', { name: 'হিসাবের নিয়ম' });
  await chooseIn(page, calc, 'হিসাব: ধরন', 'হিসাব (+ − × ÷)');
  // a sum starts with one part
  await calc.getByRole('button', { name: 'অংশ যোগ করুন' }).click();
  for (const [n, label] of [
    ['1', 'পুরুষ সদস্য'],
    ['2', 'নারী সদস্য'],
  ] as const) {
    await chooseIn(page, calc, `হিসাব › অংশ ${n}: ধরন`, 'একটি প্রশ্নের উত্তর');
    await chooseIn(page, calc, `হিসাব › অংশ ${n}: প্রশ্ন`, label);
  }
  await calc.getByRole('button', { name: 'ঠিক আছে' }).click();
  await expect(page.getByText('মোট সদস্য = “পুরুষ সদস্য” + “নারী সদস্য”')).toBeVisible();
  // the keyboard drags too: the second number moves one place up by its handle
  const list = page.getByRole('list', { name: 'অংশ 2', exact: true });
  // dnd-kit measures the rows after the pick-up, so each key waits for what the drag says, in
  // Bengali here, with the question's text, its part and the place
  const announced = page.locator('[id^="DndLiveRegion"]');
  await page.getByRole('button', { name: 'নারী সদস্য টেনে সরান' }).focus();
  await page.keyboard.press('Space');
  await expect(announced).toHaveText('নারী সদস্য তুলেছেন।');
  await page.keyboard.press('ArrowUp');
  await expect(announced).toHaveText('নারী সদস্য অংশ 2-এ প্রথম স্থানে বসবে।');
  // the line is drawn where it will land, so the screen has caught up with the move
  await expect(list.getByRole('listitem').filter({ hasText: 'পুরুষ সদস্য' })).toHaveAttribute(
    'data-landing',
    'before',
  );
  await page.keyboard.press('Space');
  await expect(announced).toHaveText('নারী সদস্য অংশ 2-এ প্রথম স্থানে বসেছে।');
  await expect
    .poll(async () => (await list.getByRole('listitem').allInnerTexts()).slice(-3).join('|'))
    // a field's label also sits in its border, so an item's text runs over lines
    .toMatch(/নারী সদস্য[\s\S]*\|[\s\S]*পুরুষ সদস্য[\s\S]*\|[\s\S]*মোট সদস্য/);
  await saved(page);
  await ownQuestion(
    page,
    'অংশ 2',
    'একটি বেছে নিন',
    ['আপনার কি নিজের ঘর আছে?', 'Do you own a house?'],
    [
      ['হ্যাঁ', 'Yes'],
      ['না', 'No'],
    ],
  );
  // in the narrow settings pane an option's two languages stand one under the other, uncut
  const optionBn = page.getByRole('textbox', { name: 'অপশন 1 (বাংলা)' });
  const optionEn = page.getByRole('textbox', { name: 'অপশন 1 (ইংরেজি)' });
  expect((await optionEn.boundingBox())!.y).toBeGreaterThan((await optionBn.boundingBox())!.y);
  await page.getByRole('button', { name: 'শর্ত দিন' }).click();
  const show = page.getByRole('dialog', { name: 'প্রশ্নটি কখন দেখাবে' });
  // a row with nothing chosen is not kept when the dialog closes
  await show.getByRole('button', { name: 'শর্ত যোগ করুন' }).click();
  await show.getByRole('button', { name: 'ঠিক আছে' }).click();
  await expect(page.getByText('সব সময় দেখাবে।')).toBeVisible();
  await page.getByRole('button', { name: 'শর্ত দিন' }).click();
  await show.getByRole('button', { name: 'শর্ত যোগ করুন' }).click();
  await chooseIn(page, show, 'শর্ত 1: কোন প্রশ্নের উত্তর', 'পুরুষ সদস্য');
  await chooseIn(page, show, 'শর্ত 1: উত্তরটি কেমন হলে', 'বেশি');
  await show.getByRole('textbox', { name: 'শর্ত 1: কোন উত্তরের সঙ্গে তুলনা' }).fill('0');
  await show.getByRole('button', { name: 'ঠিক আছে' }).click();
  await expect(page.getByText('দেখাবে যখন “পুরুষ সদস্য” 0-এর বেশি।')).toBeVisible();

  await publish(page, 1);
  await expect(page.getByTestId('form-head').getByText('সংস্করণ 1: প্রকাশিত')).toBeVisible();

  // the PM, on a computer of their own: a new project places the ready form
  const desk = await browser.newContext({
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
  });
  // the applicant: a phone of the mobile project (touch, its user agent) at 360 × 640
  const phone = await browser.newContext({
    ...devices['Pixel 7'],
    viewport: { width: 360, height: 640 },
  });
  try {
    const pm = await desk.newPage();
    await signIn(pm, PM);
    await pm.goto('/admin/projects');
    const name = `ফর্ম ${code()}`;
    await newDraft(pm, code(), name, UCD);
    const projectId = projectIdOf(pm);
    // the activation review leads the missing form to the placement of a ready form
    await pm.goto(`/admin/projects/${projectId}/setup?step=review`);
    const review = section(pm, 'পর্যালোচনা');
    await expect(review.getByText('প্রকাশিত আবেদন ফর্ম')).toBeVisible();
    await review.getByRole('link', { name: 'ফর্ম বিল্ডার খুলুন' }).click();
    const place = pm.getByRole('dialog', { name: 'তৈরি ফর্ম বসান' });
    // the radio's input is visually hidden; its text chooses it
    const option = `${title} · উপকারভোগীর আবেদন · সংস্করণ 1`;
    await place.getByText(option, { exact: true }).click();
    await expect(place.getByRole('radio', { name: option })).toBeChecked();
    await place.getByRole('button', { name: 'বসান', exact: true }).click();
    await expect(pm).toHaveURL(/\/forms\/[0-9a-f-]{36}$/);
    const placedUrl = pm.url();
    await expect(pm.getByTestId('form-head').getByText('সংস্করণ 1: প্রকাশিত')).toBeVisible();
    await expect(
      pm.getByText('এই ফর্মটি একটি তৈরি ফর্ম থেকে বসানো, তাই এখানে বদলানো যায় না।'),
    ).toBeVisible();
    await expect(pm.getByRole('button', { name: 'প্রকাশ করুন', exact: true })).toHaveCount(0);

    // the public link, switched on with this form, in a closed group of the form-settings tab
    await pm.getByRole('tab', { name: 'ফর্মের সেটিং' }).click();
    await pm.getByRole('button', { name: 'পাবলিক আবেদনের লিংক', exact: true }).click();
    const link = section(pm, 'পাবলিক আবেদনের লিংক');
    // the switch's input is visually hidden behind its track, like the checkbox's
    await link
      .getByRole('switch', { name: 'এই ফর্মের জন্য পাবলিক লিংক চালু' })
      .click({ force: true });
    // it shows as on once the server has issued the link
    await expect(link.getByText('লিংক চালু; এই ফর্মটি খোলে।')).toBeVisible();
    const url = await link.getByRole('textbox', { name: 'আবেদনের লিংক' }).inputValue();
    expect(url).toMatch(/\/apply\/[A-Za-z0-9_-]{20,}$/);

    // the rest of the setup, with a window open from yesterday, then the activation
    await pm.goto(`/admin/projects/${projectId}/setup?step=components`);
    await finishSetup(pm, { window: { from: dayFromToday(-1), to: dayFromToday(60) } });

    // the applicant, signed out, on the phone
    const applicant = await phone.newPage();
    await applicant.goto(new URL(url).pathname);
    await expect(applicant.getByRole('heading', { level: 1, name })).toBeVisible();
    // the open form passes axe in both languages on the phone
    await settled(applicant);
    expect((await scan(applicant)).violations, 'the public form (bn)').toEqual([]);
    await switchLanguage(applicant, 'en');
    await expect(applicant.getByRole('heading', { level: 1, name: `${name} EN` })).toBeVisible();
    await settled(applicant);
    expect((await scan(applicant)).violations, 'the public form (en)').toEqual([]);
    await switchLanguage(applicant, 'bn');
    await expect(applicant.getByRole('heading', { level: 1, name })).toBeVisible();
    const form = applicant.locator('main');
    await form.getByRole('textbox', { name: /জাতীয় পরিচয়পত্র/ }).fill(`1${digits(9)}`);
    await form.getByRole('textbox', { name: /মোবাইল/ }).fill(`017${digits(8)}`);
    await form.getByRole('textbox', { name: /^উপকারভোগীর নাম/ }).fill('নমুনা আবেদনকারী');
    await form.getByRole('textbox', { name: /^পিতা\/স্বামীর নাম/ }).fill('নমুনা পিতা');
    await pick(applicant, form, /(^|\s)লিঙ্গ/);
    // the parts come one per screen on a phone: next until the own questions show
    const nextPart = form.getByRole('button', { name: 'পরের অংশ' });
    const male = form.getByRole('textbox', { name: /পুরুষ সদস্য/ });
    for (let i = 0; i < 12 && !(await male.isVisible()); i += 1) {
      const division = form
        .getByRole('button', { name: /(^|\s)বিভাগ/ })
        .or(form.getByRole('combobox', { name: /(^|\s)বিভাগ/ }));
      if (await division.isVisible()) {
        await pick(applicant, form, /(^|\s)বিভাগ/, 'ঢাকা');
        await pick(applicant, form, /(^|\s)জেলা/, 'ঢাকা');
        await pick(applicant, form, /(^|\s)উপজেলা/, 'সাভার');
        await pick(applicant, form, /(^|\s)ইউনিয়ন/, 'সাভার');
        await form.getByRole('textbox', { name: /গ্রাম/ }).first().fill('নমুনা গ্রাম');
      }
      await nextPart.click();
    }
    await male.fill('2');
    await form.getByRole('textbox', { name: /নারী সদস্য/ }).fill('1');
    await expect(form.getByRole('textbox', { name: /মোট সদস্য/ })).toHaveValue('3');
    // shown because the first number is above zero
    await form
      .getByRole('radiogroup', { name: 'আপনার কি নিজের ঘর আছে?' })
      .getByText('হ্যাঁ', { exact: true })
      .click();
    const send = form.getByRole('button', { name: 'আবেদন জমা দিন' });
    for (let i = 0; i < 12 && !(await send.isVisible()); i += 1) await nextPart.click();
    await send.click();
    await expect(applicant.getByRole('heading', { name: 'আবেদন জমা হয়েছে' })).toBeVisible();
    // no horizontal scrolling at 360 px
    expect(
      await applicant.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);

    // version 2 of the ready form: one option changes
    await page.goto(readyUrl);
    await page.getByRole('button', { name: 'নতুন সংস্করণ তৈরি করুন' }).click();
    await expect(page.getByTestId('form-head').getByText('সংস্করণ 2: খসড়া')).toBeVisible();
    await page.getByRole('button', { name: 'আপনার কি নিজের ঘর আছে? বদলান' }).click();
    await page.getByRole('textbox', { name: /^অপশন 2 \(বাংলা\)/ }).fill('না, ভাড়া থাকি');
    await publish(page, 2);
    await page.getByRole('tab', { name: 'ফর্মের সেটিং' }).click();
    const versions = section(page, 'সংস্করণগুলো');
    await expect(versions.getByText('সংস্করণ 2: প্রকাশিত')).toBeVisible();
    await expect(versions.getByText(/প্রশ্নে বদল: আপনার কি নিজের ঘর আছে\? \(অপশন\)/)).toBeVisible();

    // the PM sees the newer version and takes it; the same link then opens version 2
    await pm.goto(placedUrl);
    await expect(pm.getByText(/এই ফর্মের নতুন সংস্করণ আছে \(সংস্করণ 2\)/)).toBeVisible();
    await pm.getByRole('button', { name: 'নতুন সংস্করণ নিন' }).click();
    await expect(pm.getByTestId('form-head').getByText('সংস্করণ 2: প্রকাশিত')).toBeVisible();
    await expect(pm.getByRole('button', { name: 'নতুন সংস্করণ নিন' })).toHaveCount(0);
    const token = new URL(url).pathname.split('/').at(-1)!;
    const opened = await applicant.request.get(`/api/v1/public/forms/${token}`);
    expect(opened.ok()).toBe(true);
    expect(
      ((await opened.json()) as { data: { form: { versionNo: number } } }).data.form.versionNo,
    ).toBe(2);

    // the office: the entry sent on version 1 waits for verification with its answers as they
    // were, and the project's RPM opens its verification
    const office = await browser.newContext({ ...devices['Desktop Chrome'] });
    try {
      const rpm = await office.newPage();
      await signIn(rpm, RPM);
      await rpm.goto(`/admin/projects/${projectId}/applications`);
      await rpm.getByRole('radio', { name: 'যাচাইয়ের অপেক্ষায়' }).click();
      await openRecord(rpm, 'নমুনা আবেদনকারী');
      await expect(rpm.getByRole('heading', { level: 1, name: 'নমুনা আবেদনকারী' })).toBeVisible();
      await expect(rpm.getByText('আপনার কি নিজের ঘর আছে?').first()).toBeVisible();
      await expect(rpm.getByText('হ্যাঁ', { exact: true }).first()).toBeVisible();
      await expect(rpm.getByText('না, ভাড়া থাকি')).toHaveCount(0);
      await rpm.getByRole('button', { name: 'যাচাই করুন' }).click();
      // a new number: the dialog offers a new profile from the entry, which the profile takes,
      // since the form's gender question carries the gender list's own codes
      const verify = rpm.getByRole('dialog', { name: 'এন্ট্রি যাচাই করুন' });
      await expect(verify.getByText('এন্ট্রির তথ্য দিয়ে নতুন প্রোফাইল তৈরি হবে।')).toBeVisible();
      await verify.getByRole('button', { name: 'তৈরি করুন' }).click();
      await expect(verify).toBeHidden();
      await expect(rpm.getByRole('button', { name: 'যাচাই করুন' })).toHaveCount(0);
      await expect(rpm.getByRole('alert')).toHaveCount(0);
    } finally {
      await office.close();
    }
  } finally {
    await phone.close();
    await desk.close();
  }
});

// A form built in Bengali first: what stands between it and its publishing is listed beside the
// Publish button, each line leads to its place, the identity questions come in one press, and the
// translations take every missing text, after which the form publishes.
test('a new application form lists what to fix, gets its identity questions in one press, is worded in the translations, takes a fixed part and publishes', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the builders work on a computer');
  test.setTimeout(180_000);
  await signIn(page, MONITORING);
  await newReadyForm(page, `প্রকাশের তালিকা ${code()}`, `Publish list ${code()}`);
  // nothing to list yet but the identity questions
  await expect(
    page.getByRole('button', { name: 'প্রকাশের আগে ঠিক করুন (1)', exact: true }),
  ).toBeVisible();

  // one question, then its English text emptied in the right pane: the draft still saves
  await ownQuestion(page, 'অংশ 1', 'ছোট লেখা', ['পরিবারের সদস্য', 'Family members']);
  const question = page.getByRole('button', { name: 'পরিবারের সদস্য বদলান' });
  await page.getByRole('textbox', { name: /^প্রশ্নের লেখা \(ইংরেজি\)/ }).fill('');
  await saved(page);
  // the question carries the mark, by an icon with a name
  await expect(
    page
      .getByRole('list', { name: 'অংশ 1', exact: true })
      .getByRole('img', { name: 'ঠিক করতে হবে' }),
  ).toBeVisible();

  // another place is chosen, so the way back to the question shows
  await page.getByRole('button', { name: 'অংশ 1', exact: true }).click();
  await expect(question).toHaveAttribute('aria-pressed', 'false');
  const list = await openFixList(page, 2);
  await expect(
    list.getByText(
      'পরিচয়ের প্রশ্ন বাকি: এনআইডি বা জন্মনিবন্ধন নম্বর, নাম, পিতা বা স্বামীর নাম, মোবাইল নম্বর, লিঙ্গ, ঠিকানা (বিভাগ থেকে ইউনিয়ন), গ্রাম',
      { exact: true },
    ),
  ).toBeVisible();
  await settled(page);
  expect((await scan(page)).violations, 'the list of what to fix').toEqual([]);
  await list.getByRole('button', { name: 'পরিবারের সদস্য: প্রশ্নের ইংরেজি লেখা বাকি' }).click();
  // the list closes, the question is chosen with the focus, and its settings are in the right pane
  await expect(list).toHaveCount(0);
  await expect(question).toHaveAttribute('aria-pressed', 'true');
  await expect(question).toBeFocused();
  await expect(question).toBeInViewport();
  await expect(page.getByRole('textbox', { name: /^প্রশ্নের লেখা \(বাংলা\)/ })).toHaveValue(
    'পরিবারের সদস্য',
  );
  await expect(page.getByRole('textbox', { name: /^প্রশ্নের লেখা \(ইংরেজি\)/ })).toHaveValue('');

  // Publish says the same instead of asking
  await page.getByRole('button', { name: 'প্রকাশ করুন', exact: true }).click();
  await expect(list).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // the identity questions come in one press, from the list, each marked; the seeded library
  // holds no question yet, so each comes with a wording of its own in both languages
  await list.getByRole('button', { name: 'পরিচয়ের প্রশ্নগুলো যোগ করুন' }).click();
  await expect(list).toHaveCount(0);
  // the press adds ten questions to the form's one, eleven in all: the seven identity questions,
  // after the father's or husband's name the question whose name it is, and after the mobile the
  // two on whose number it is
  await expect(page.getByTestId('form-head').getByText('1টি অংশ · 11টি প্রশ্ন')).toBeVisible();
  const part = page.getByRole('list', { name: 'অংশ 1', exact: true });
  const identity: [string, string][] = [
    ['এনআইডি বা জন্মনিবন্ধন নম্বর', 'জাতীয় পরিচয়পত্র বা জন্মনিবন্ধন নম্বর'],
    ['নাম', 'উপকারভোগীর নাম'],
    ['পিতা বা স্বামীর নাম', 'পিতা বা স্বামীর নাম'],
    ['মোবাইল নম্বর', 'মোবাইল নম্বর'],
    ['লিঙ্গ', 'লিঙ্গ'],
    ['ঠিকানা (বিভাগ থেকে ইউনিয়ন)', 'ঠিকানা'],
    ['গ্রাম', 'গ্রাম'],
  ];
  for (const [role, wording] of identity) {
    await expect(part.getByText(`পরিচয়: ${role}`, { exact: true })).toBeVisible();
    await expect(part.getByRole('button', { name: `${wording} বদলান`, exact: true })).toBeVisible();
  }
  for (const wording of ['এটি পিতার নাম নাকি স্বামীর নাম?', 'নম্বরটি কার?', 'যাঁর নম্বর, তাঁর নাম'])
    await expect(part.getByRole('button', { name: `${wording} বদলান`, exact: true })).toBeVisible();
  await expect(part.getByRole('button', { name: 'লেখা ছাড়া প্রশ্ন বদলান' })).toHaveCount(0);
  // the first of them is in view; their part is chosen, so a question added next follows them
  const first = part.getByRole('button', { name: / বদলান$/ }).nth(1);
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(first).toBeInViewport();
  await first.click();
  await expect(questionTexts(page).bn).toHaveValue('জাতীয় পরিচয়পত্র বা জন্মনিবন্ধন নম্বর');
  await expect(questionTexts(page).en).toHaveValue('NID or birth registration number');
  await saved(page);
  // the identity line has left the list: what remains is the earlier question's English text
  const left = await openFixList(page, 1);
  await expect(left.getByText(/^পরিচয়ের প্রশ্ন বাকি/)).toHaveCount(0);
  await expect(left.getByRole('button', { name: 'পরিচয়ের প্রশ্নগুলো যোগ করুন' })).toHaveCount(0);
  await expect(left.getByRole('button', { name: /^লেখা ছাড়া প্রশ্ন/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(left).toHaveCount(0);

  // every text of the form in one place: the header's button carries the same number
  await page.getByRole('button', { name: 'অনুবাদ: 1টি লেখা বাকি', exact: true }).click();
  const texts = page.getByRole('dialog', { name: 'অনুবাদ' });
  await expect(texts.getByRole('status')).toHaveText('1টি লেখা বাকি');
  await expect(texts.getByRole('img', { name: 'বাকি' })).toHaveCount(1);
  // an identity question's wording is changed here like any other text, named by its role
  const nameRow = texts.getByRole('listitem').filter({ hasText: 'পরিচয়: নাম' });
  await nameRow.getByRole('textbox', { name: 'প্রশ্ন 3 (বাংলা)' }).fill('আবেদনকারীর নাম');
  await nameRow.getByRole('textbox', { name: 'প্রশ্ন 3 (ইংরেজি)' }).fill("Applicant's name");
  // the rows that lack nothing step aside (the part's name and the identity questions here)
  await expect(texts.getByRole('textbox', { name: 'অংশের নাম (বাংলা)' })).toHaveValue('অংশ 1');
  await texts.getByRole('switch', { name: 'শুধু বাকি' }).check();
  await expect(texts.getByRole('textbox', { name: 'অংশের নাম (বাংলা)' })).toHaveCount(0);
  await expect(texts.getByRole('textbox')).toHaveCount(2);
  await settled(page);
  expect((await scan(page)).violations, 'the translations').toEqual([]);
  await texts.getByRole('textbox', { name: 'প্রশ্ন 1 (ইংরেজি)' }).fill('Family members');
  // a written row stays where it is until the view is closed; nothing is left to write
  await expect(texts.getByRole('status')).toHaveText('সব লেখা দুই ভাষাতেই আছে');
  await expect(texts.getByRole('img', { name: 'বাকি' })).toHaveCount(0);
  await texts.getByRole('button', { name: 'ঠিক আছে' }).click();
  await expect(texts).toHaveCount(0);
  // the canvas names the questions, the list has nothing left, and the form publishes
  await expect(
    part.getByRole('button', { name: 'আবেদনকারীর নাম বদলান', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^প্রকাশের আগে ঠিক করুন/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'অনুবাদ', exact: true })).toBeVisible();

  // the fixed questions of a tree planting application come whole from the library tab, though
  // the seeded library is empty, with their texts in both languages, and the form still publishes
  await page.getByRole('tab', { name: 'লাইব্রেরি' }).click();
  await expect(page.getByText('নির্দিষ্ট প্রশ্ন', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^বৃক্ষরোপণের আবেদন/ }).click();
  await page.getByRole('button', { name: 'বৃক্ষরোপণের আবেদন: পুরো অংশটি যোগ করুন' }).click();
  await expect(page.getByTestId('form-head').getByText('2টি অংশ · 14টি প্রশ্ন')).toBeVisible();
  await expect(
    page
      .getByRole('list', { name: 'বৃক্ষরোপণের আবেদন', exact: true })
      .getByRole('button', { name: 'কয়টি চারা চান? বদলান', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('অংশটি ফর্মে আছে।')).toBeVisible();
  await saved(page);
  await expect(page.getByRole('button', { name: /^প্রকাশের আগে ঠিক করুন/ })).toHaveCount(0);
  await publish(page, 1);
  await expect(page.getByTestId('form-head').getByText('সংস্করণ 1: প্রকাশিত')).toBeVisible();
});

// A question is added where the person works, with no dialog, and moved to another part by a
// button of its bar.
test('a question is added in place and typed at once, and a button moves it to another part', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the builders work on a computer');
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, MONITORING);
  await newReadyForm(page, `জায়গায় যোগ ${code()}`, `Add in place ${code()}`);
  const head = page.getByTestId('form-head');
  const firstPart = page.getByRole('list', { name: 'অংশ 1', exact: true });

  // a press on a type: the question is there, chosen, and the cursor is in its Bengali text
  await page.getByRole('button', { name: 'ছোট লেখা প্রশ্ন যোগ করুন', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const unnamed = firstPart.getByRole('button', { name: 'লেখা ছাড়া প্রশ্ন বদলান' });
  await expect(unnamed).toHaveAttribute('aria-pressed', 'true');
  await expect(unnamed).toBeInViewport();
  const texts = questionTexts(page);
  await expect(texts.bn).toBeFocused();
  await page.keyboard.type('পেশা');
  const question = page.getByRole('button', { name: 'পেশা বদলান', exact: true });
  await expect(firstPart.getByRole('button', { name: 'পেশা বদলান' })).toBeVisible();
  await expect(unnamed).toHaveCount(0);
  await expect(head.getByText('1টি অংশ · 1টি প্রশ্ন')).toBeVisible();
  // the draft saves with the English text still to come
  await saved(page);

  // the types open at the end of the part too, by the keyboard, and the chosen one is added there
  await page.getByRole('button', { name: 'এই অংশে প্রশ্ন যোগ করুন' }).focus();
  await page.keyboard.press('Enter');
  const types = page.getByRole('menu', { name: 'এই অংশে প্রশ্ন যোগ করুন' });
  await expect(types.getByRole('menuitem')).toHaveCount(23);
  await settled(page);
  // the open list with the page under it; a menu of the kit opens outside the page's landmarks,
  // as its other menus do, so that one page-level rule is left out here
  const open = await new AxeBuilder({ page }).disableRules(['region']).analyze();
  expect(open.violations, 'the question types at the end of a part').toEqual([]);
  await types.getByRole('menuitem', { name: 'সংখ্যা', exact: true }).click();
  await expect(types).toHaveCount(0);
  await expect(texts.bn).toBeFocused();
  await page.keyboard.type('পরিবারের সদস্য');
  // the new question stands after the first
  await expect
    .poll(async () =>
      firstPart
        .getByRole('button', { name: / বদলান$/ })
        .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label'))),
    )
    .toEqual(['পেশা বদলান', 'পরিবারের সদস্য বদলান']);

  // a second part, and the first question sent to it from its bar
  await page.getByRole('button', { name: 'নতুন অংশ' }).click();
  await expect(page.getByRole('button', { name: 'অংশ 2', exact: true })).toBeVisible();
  await question.click();
  await page.getByRole('button', { name: 'পেশা অন্য অংশে নিন' }).click();
  const parts = page.getByRole('menu', { name: 'পেশা অন্য অংশে নিন' });
  await expect(parts.getByRole('menuitem')).toHaveText(['অংশ 2']);
  await parts.getByRole('menuitem', { name: 'অংশ 2', exact: true }).click();
  const secondPart = page.getByRole('list', { name: 'অংশ 2', exact: true });
  await expect(secondPart.getByRole('button', { name: 'পেশা বদলান' })).toBeVisible();
  await expect(firstPart.getByRole('button', { name: 'পেশা বদলান' })).toHaveCount(0);
  // still the chosen question, with the focus, in view
  await expect(question).toHaveAttribute('aria-pressed', 'true');
  await expect(question).toBeFocused();
  await expect(question).toBeInViewport();
  await saved(page);

  // what was saved: the question in the second part, the other in the first
  await page.reload();
  await expect(head.getByText('2টি অংশ · 2টি প্রশ্ন')).toBeVisible();
  await expect(secondPart.getByRole('button', { name: 'পেশা বদলান' })).toBeVisible();
  await expect(firstPart.getByRole('button', { name: 'পরিবারের সদস্য বদলান' })).toBeVisible();
});

test('a removed question and a removed part come back with the undo of the form head, and the draft saves', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the builders work on a computer');
  test.setTimeout(120_000);
  await signIn(page, MONITORING);
  await newReadyForm(page, `ফিরিয়ে আনা ${code()}`, `Undo check ${code()}`);
  const head = page.getByTestId('form-head');
  const undo = head.getByRole('button', { name: 'ফিরিয়ে আনুন' });
  const redo = head.getByRole('button', { name: 'আবার করুন' });
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();

  await ownQuestion(page, 'অংশ 1', 'ছোট লেখা', ['পেশা', 'Occupation']);
  await ownQuestion(page, 'অংশ 1', 'সংখ্যা', ['পরিবারের সদস্য', 'Family members']);
  const first = page.getByRole('button', { name: 'পেশা বদলান' });
  const second = page.getByRole('button', { name: 'পরিবারের সদস্য বদলান' });
  await expect(head.getByText('1টি অংশ · 2টি প্রশ্ন')).toBeVisible();

  // the question added last is the chosen one, so its bar is open
  await page.getByRole('button', { name: 'পরিবারের সদস্য সরান' }).click();
  await expect(second).toHaveCount(0);
  await expect(
    page.getByText(
      '“পরিবারের সদস্য” সরানো হয়েছে। ফিরিয়ে আনতে উপরের “ফিরিয়ে আনুন” বোতামে চাপুন।',
    ),
  ).toBeVisible();
  await undo.click();
  await expect(second).toBeVisible();
  await expect(first).toBeVisible();
  await expect(redo).toBeEnabled();
  await saved(page);

  // the keys do the same from the canvas: the removal again, and back
  await second.focus();
  await page.keyboard.press('Control+y');
  await expect(second).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(second).toBeVisible();
  await saved(page);

  // a whole part comes back the same way: a second part with a question, removed from its menu
  await page.getByRole('button', { name: 'নতুন অংশ' }).click();
  await expect(page.getByRole('button', { name: 'অংশ 2', exact: true })).toBeVisible();
  await ownQuestion(page, 'অংশ 2', 'ছোট লেখা', ['গ্রামের নাম', 'Village name']);
  const third = page.getByRole('button', { name: 'গ্রামের নাম বদলান' });
  const secondPart = page.getByRole('list', { name: 'অংশ 2', exact: true });
  await expect(head.getByText('2টি অংশ · 3টি প্রশ্ন')).toBeVisible();
  await page.getByRole('button', { name: 'অংশ 2: আরও কাজ' }).click();
  await page.getByRole('menuitem', { name: 'অংশ 2 সরান' }).click();
  await expect(secondPart).toHaveCount(0);
  await expect(third).toHaveCount(0);
  await expect(head.getByText('1টি অংশ · 2টি প্রশ্ন')).toBeVisible();
  await expect(
    page.getByText('“অংশ 2” সরানো হয়েছে। ফিরিয়ে আনতে উপরের “ফিরিয়ে আনুন” বোতামে চাপুন।'),
  ).toBeVisible();
  await undo.click();
  await expect(secondPart).toBeVisible();
  await expect(secondPart.getByRole('button', { name: 'গ্রামের নাম বদলান' })).toBeVisible();
  await expect(head.getByText('2টি অংশ · 3টি প্রশ্ন')).toBeVisible();
  await saved(page);

  // what was saved is the form with both parts and their questions
  await page.reload();
  await expect(head.getByText('2টি অংশ · 3টি প্রশ্ন')).toBeVisible();
  await expect(second).toBeVisible();
  await expect(third).toBeVisible();
  await expect(undo).toBeDisabled();
});

// The form has the most room of the three panes, a side pane folds away and stays so, the chosen
// question's bar keeps its buttons clear of its type's name at the narrowest three-pane width, and
// under that width the settings come over the form in a drawer.
test('the form has the most room, a pane folds away, the bar of a question overlaps nothing at 1024 px, and a narrower screen opens the settings as a drawer', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the builders work on a computer');
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, MONITORING);
  const form = await demoReadyForm(page, MONITORING, `জায়গা ${code()}`, DEMO_FINISHED);
  await page.goto(`/admin/ready-forms/${form}`);
  const canvas = page.getByRole('region', { name: 'ফর্মের প্রশ্নগুলো', exact: true });
  const add = page.getByRole('complementary', { name: 'প্রশ্ন যোগ করার জায়গা' });
  const settings = page.getByRole('complementary', { name: 'প্রশ্ন ও ফর্মের সেটিং' });
  const widthOf = async (pane: typeof canvas) => (await pane.boundingBox())!.width;
  await expect(add.getByRole('tab', { name: 'লাইব্রেরি' })).toBeVisible();
  // a laptop's width keeps each type's name on one line
  const gps = add.getByText('অবস্থান (GPS)', { exact: true });
  const lineOf = async (name: typeof gps) =>
    name.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  expect((await gps.boundingBox())!.height).toBeLessThan((await lineOf(gps)) * 1.5);
  const wide = await widthOf(canvas);
  expect(wide).toBeGreaterThan(await widthOf(add));
  expect(wide).toBeGreaterThan(await widthOf(settings));

  // the left pane folds away to a strip, the form takes its room, and the device remembers
  await add.getByRole('button', { name: 'প্রশ্ন যোগের তালিকা লুকান' }).click();
  await expect(add.getByRole('tab', { name: 'লাইব্রেরি' })).toBeHidden();
  expect(await widthOf(canvas)).toBeGreaterThan(wide + 100);
  await page.reload();
  const unfold = add.getByRole('button', { name: 'প্রশ্ন যোগের তালিকা দেখান' });
  await expect(unfold).toBeVisible();
  await expect(add.getByRole('tab', { name: 'লাইব্রেরি' })).toBeHidden();
  await unfold.click();
  await expect(add.getByRole('tab', { name: 'লাইব্রেরি' })).toBeVisible();

  // three panes at their narrowest: the bar of a question with a long type name and every button
  await page.setViewportSize({ width: 1024, height: 800 });
  const gender = page.getByRole('button', { name: 'লিঙ্গ বদলান', exact: true });
  await gender.click();
  await expect(settings.getByRole('textbox', { name: /^প্রশ্নের লেখা \(বাংলা\)/ })).toHaveValue(
    'লিঙ্গ',
  );
  expect(await widthOf(canvas)).toBeGreaterThan(await widthOf(settings));
  const bar = page.getByRole('group', { name: 'লিঙ্গ: কাজ' });
  const type = bar.getByText('তালিকা থেকে একটি', { exact: true });
  await expect(type).toBeVisible();
  const name = (await type.boundingBox())!;
  // the whole name shows, none of it cut
  expect(await type.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const buttons = bar.getByRole('button');
  await expect(buttons).toHaveCount(5);
  const question = (await page.getByTestId('question-q_gender').boundingBox())!;
  for (const button of await buttons.all()) {
    const box = (await button.boundingBox())!;
    const apart =
      box.x >= name.x + name.width ||
      box.x + box.width <= name.x ||
      box.y >= name.y + name.height ||
      box.y + box.height <= name.y;
    expect(apart, `${await button.getAttribute('aria-label')} stands clear of the type`).toBe(true);
    // and the bar stays inside its question
    expect(box.x).toBeGreaterThanOrEqual(question.x);
    expect(box.x + box.width).toBeLessThanOrEqual(question.x + question.width);
  }

  // under a computer's width the settings have no column: choosing a question opens them over
  // the form, and closing them leaves the question chosen
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(settings).toHaveCount(0);
  await page.getByRole('button', { name: 'গ্রাম বদলান', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'প্রশ্ন ও ফর্মের সেটিং' });
  await expect(drawer.getByRole('textbox', { name: /^প্রশ্নের লেখা \(বাংলা\)/ })).toHaveValue(
    'গ্রাম',
  );
  await settled(page);
  expect((await scan(page)).violations, 'the settings in a drawer').toEqual([]);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'গ্রাম বদলান', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // the form's own settings open from the form head
  await page.getByTestId('form-head').getByRole('button', { name: 'ফর্মের সেটিং' }).click();
  await expect(drawer.getByRole('tab', { name: 'ফর্মের সেটিং' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

  // a line of the list beside Publish opens the settings over its question: they keep the focus,
  // and the question, in view behind them, takes it when they close
  const fixes = await openFixList(page, 1);
  await fixes.getByRole('button', { name: /^প্রতি আনার দাম:/ }).click();
  await expect(fixes).toHaveCount(0);
  await expect(drawer.getByRole('textbox', { name: /^প্রশ্নের লেখা \(বাংলা\)/ })).toHaveValue(
    'প্রতি আনার দাম',
  );
  const price = page.getByRole('button', { name: 'প্রতি আনার দাম বদলান', exact: true });
  await settled(page);
  await expect.poll(() => drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(price).toBeFocused();
  await expect(price).toBeInViewport();

  // a question added from the left is typed at once in the settings that open, without a click
  await page.getByRole('button', { name: 'ছোট লেখা প্রশ্ন যোগ করুন', exact: true }).click();
  const text = drawer.getByRole('textbox', { name: /^প্রশ্নের লেখা \(বাংলা\)/ });
  await expect(text).toBeFocused();
  await page.keyboard.type('পেশা');
  await expect(text).toHaveValue('পেশা');
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'পেশা বদলান', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

// A drag shows where it lands: a line before or after the question under the pointer, by the half
// of it the pointer is in, or under a part's last question; the place is said aloud with the names
// of the question and its part, and the drop puts the question exactly there.
test('a dragged question shows the line of its landing, says the place, and lands there', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the builders work on a computer');
  test.setTimeout(120_000);
  // tall enough for the whole first part, so no drag has to scroll
  await page.setViewportSize({ width: 1280, height: 1700 });
  await signIn(page, MONITORING);
  const form = await demoReadyForm(page, MONITORING, `টানা ${code()}`, DEMO_FINISHED);
  await page.goto(`/admin/ready-forms/${form}`);
  const head = page.getByTestId('form-head');
  await expect(head.getByText('5টি অংশ · 23টি প্রশ্ন')).toBeVisible();
  const row = (key: string) => page.getByTestId(`question-${key}`);
  const said = page.locator('[id^="DndLiveRegion"]');
  const ghost = page.getByTestId('drag-name');
  const identity = page.getByTestId('part-identity');
  const firstPart = page.getByRole('list', { name: 'পরিচয়', exact: true });
  const middle = async (target: ReturnType<typeof row>, share: number) => {
    const box = (await target.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height * share };
  };

  // the fourth question taken by its handle: it stays in its place, its name goes with the pointer
  const grip = await middle(page.getByRole('button', { name: 'মোবাইল নম্বর টেনে সরান' }), 0.5);
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  // the lower half of the first question: after it
  const lower = await middle(row('q_id'), 0.75);
  await page.mouse.move(lower.x, lower.y, { steps: 10 });
  await expect(ghost).toHaveText('মোবাইল নম্বর');
  await expect(row('q_id')).toHaveAttribute('data-landing', 'after');
  await expect(row('q_name')).not.toHaveAttribute('data-landing');
  await expect(said).toHaveText('মোবাইল নম্বর পরিচয়-এ দ্বিতীয় স্থানে বসবে।');
  // its upper half: before it
  const upper = await middle(row('q_id'), 0.25);
  await page.mouse.move(upper.x, upper.y, { steps: 5 });
  await expect(row('q_id')).toHaveAttribute('data-landing', 'before');
  await expect(said).toHaveText('মোবাইল নম্বর পরিচয়-এ প্রথম স্থানে বসবে।');
  // over its own place nothing would change, and no line says otherwise
  const own = await middle(row('q_mobile'), 0.5);
  await page.mouse.move(own.x, own.y, { steps: 5 });
  await expect(row('q_id')).not.toHaveAttribute('data-landing');
  await expect(row('q_father')).not.toHaveAttribute('data-landing');
  await expect(row('q_mobile')).not.toHaveAttribute('data-landing');
  await expect(said).toHaveText('এখানে ছাড়লে মোবাইল নম্বর আগের জায়গাতেই থাকবে।');
  // dropped on the upper half of the first question, it is the first
  await page.mouse.move(upper.x, upper.y, { steps: 5 });
  await expect(row('q_id')).toHaveAttribute('data-landing', 'before');
  await page.mouse.up();
  await expect(said).toHaveText('মোবাইল নম্বর পরিচয়-এ প্রথম স্থানে বসেছে।');
  await expect(row('q_id')).not.toHaveAttribute('data-landing');
  await expect(ghost).toHaveCount(0);
  await expect
    .poll(async () =>
      firstPart
        .getByRole('button', { name: / বদলান$/ })
        .evaluateAll((buttons) => buttons.slice(0, 3).map((b) => b.getAttribute('aria-label'))),
    )
    .toEqual(['মোবাইল নম্বর বদলান', 'জাতীয় পরিচয়পত্র নম্বর বদলান', 'উপকারভোগীর নাম বদলান']);
  await saved(page);

  // a type from the left pane, dropped under the last question of the part: a new question at its end
  const type = await middle(
    page.getByRole('button', { name: 'ছোট লেখা প্রশ্ন যোগ করুন', exact: true }),
    0.5,
  );
  await page.mouse.move(type.x, type.y);
  await page.mouse.down();
  const part = (await identity.boundingBox())!;
  await page.mouse.move(part.x + part.width / 2, part.y + part.height - 16, { steps: 10 });
  await expect(ghost).toHaveText('ছোট লেখা');
  await expect(identity).toHaveAttribute('data-landing', 'end');
  await expect(said).toHaveText('নতুন ছোট লেখা প্রশ্ন পরিচয়-এ দশম স্থানে বসবে।');
  await page.mouse.up();
  await expect(said).toHaveText('নতুন ছোট লেখা প্রশ্ন পরিচয়-এ দশম স্থানে বসেছে।');
  await expect(head.getByText('5টি অংশ · 24টি প্রশ্ন')).toBeVisible();
  await expect(firstPart.getByRole('button', { name: / বদলান$/ }).last()).toHaveAttribute(
    'aria-label',
    'লেখা ছাড়া প্রশ্ন বদলান',
  );
  await expect(questionTexts(page).bn).toBeFocused();
});

// A drag that makes the page scroll: the question is taken at the top of a long form and held at
// the lower edge of an ordinary screen until the page has scrolled to its end, then put on a
// question of the last part. The line and the drop are at the question under the pointer.
test('a question dragged down a long form, the page scrolling under it, lands at the question under the pointer', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the builders work on a computer');
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, MONITORING);
  const form = await demoReadyForm(page, MONITORING, `লম্বা টানা ${code()}`, DEMO_FINISHED);
  await page.goto(`/admin/ready-forms/${form}`);
  await expect(page.getByTestId('form-head').getByText('5টি অংশ · 23টি প্রশ্ন')).toBeVisible();
  const row = (key: string) => page.getByTestId(`question-${key}`);
  const said = page.locator('[id^="DndLiveRegion"]');
  const lastPart = page.getByRole('list', { name: 'খামার', exact: true });
  const target = row('q_farm');
  await expect(target).not.toBeInViewport();
  const scrolledBy = () => page.evaluate(() => window.scrollY);

  // the first question taken by its handle and held at the lower edge: the page scrolls by itself
  const grip = (await page
    .getByRole('button', { name: 'জাতীয় পরিচয়পত্র নম্বর টেনে সরান' })
    .boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, 780, { steps: 12 });
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            Math.ceil(window.scrollY + window.innerHeight) >=
            document.documentElement.scrollHeight - 1,
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
  expect(await scrolledBy()).toBeGreaterThan(1500);
  await expect(target).toBeInViewport();

  // the lower half of a question of the last part: after it
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.75, { steps: 8 });
  await expect(target).toHaveAttribute('data-landing', 'after');
  await expect(said).toHaveText('জাতীয় পরিচয়পত্র নম্বর খামার-এ দ্বিতীয় স্থানে বসবে।');
  // its upper half: before it
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.25, { steps: 4 });
  await expect(target).toHaveAttribute('data-landing', 'before');
  await expect(said).toHaveText('জাতীয় পরিচয়পত্র নম্বর খামার-এ প্রথম স্থানে বসবে।');
  // dropped on the lower half, it is the second question of that part
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.75, { steps: 4 });
  await expect(target).toHaveAttribute('data-landing', 'after');
  await page.mouse.up();
  await expect(said).toHaveText('জাতীয় পরিচয়পত্র নম্বর খামার-এ দ্বিতীয় স্থানে বসেছে।');
  await expect(target).not.toHaveAttribute('data-landing');
  await expect
    .poll(async () =>
      lastPart
        .getByRole('button', { name: / বদলান$/ })
        .evaluateAll((buttons) => buttons.slice(0, 2).map((b) => b.getAttribute('aria-label'))),
    )
    .toEqual(['কী পালন করতে চান? বদলান', 'জাতীয় পরিচয়পত্র নম্বর বদলান']);
  await saved(page);
});
