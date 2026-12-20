import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// The asf pieces built for the app (docs/architecture/ADR/ADR-016-asf-ui-system.md, "Decision"), in
// their dev-only gallery: every piece in both languages and both modes, at 360 px on the mobile
// project and 1280 px on the desktop project, with no sideways scroll and no axe violation, the
// colour contrast included, the dialog and the drawer open as well. The desktop's light Bengali run
// leaves a picture of each piece in its output folder; the pictures in docs/ui/asf-pieces/ are
// copied from there by hand when a piece changes.
const PIECES = [
  'buttons',
  'states',
  'fields',
  'choices',
  'table',
  'progress',
  'people',
  'overlays',
  'lists',
  'field',
  'cards',
  'additions',
];

test.beforeEach(async ({ page }, info) => {
  await page.setViewportSize(
    info.project.name === 'mobile' ? { width: 360, height: 640 } : { width: 1280, height: 800 },
  );
});

for (const lang of ['bn', 'en'] as const) {
  for (const mode of ['light', 'dark'] as const) {
    test(`shows every asf piece in ${lang}, ${mode}, readable and within the screen`, async ({
      page,
      baseURL,
    }, info) => {
      test.skip(
        info.project.name === 'iphone',
        'the phone layout is checked on the mobile project',
      );
      await page.context().addCookies([{ name: 'css_locale', value: lang, url: baseURL! }]);
      await page.addInitScript((chosen) => window.localStorage.setItem('asf-mode', chosen), mode);
      await page.goto('/dev/asf');
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('html')).toHaveAttribute('data-color-scheme', mode);
      for (const id of PIECES) await expect(page.getByTestId(`piece-${id}`)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      // the page draws once before the stored mode applies, and the buttons ease their colours
      // into it: axe measures colours, so the eased changes must have ended (the spinner and the
      // loading shapes never end)
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
            .map((animation) => animation.finished),
        ),
      );

      // the widest piece wider than the screen, named, when anything scrolls sideways; what a row
      // that scrolls by itself (the link tabs) holds beyond the screen moves the row, not the page
      const wide = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-testid^="piece-"] *')]
          .filter((element) => {
            const edge = document.documentElement.clientWidth + 1;
            if (element.getBoundingClientRect().right <= edge) return false;
            for (let up = element.parentElement; up; up = up.parentElement) {
              const overflow = getComputedStyle(up).overflowX;
              if (
                (overflow === 'auto' || overflow === 'scroll' || overflow === 'hidden') &&
                up.getBoundingClientRect().right <= edge
              )
                return false;
              if (up.matches('[data-testid^="piece-"]')) break;
            }
            return true;
          })
          .slice(0, 3)
          .map(
            (element) =>
              `${element.closest('[data-testid^="piece-"]')?.getAttribute('data-testid')}: ${element.outerHTML.slice(0, 100)}`,
          ),
      );
      expect(wide).toEqual([]);

      // on a phone a finger needs 44 px: every control of the pieces is at least that tall (a field
      // is measured by its box, a tick box or a radio by the space around it; a link inside a
      // sentence is text, not a control)
      if (info.project.name === 'mobile') {
        const short = await page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLElement>(
              '[data-testid^="piece-"] :is(button, [role="button"], [role="tab"], [role="combobox"], [role="switch"], input, textarea)',
            ),
          ]
            .filter(
              (element) =>
                !element.matches(
                  '[type="hidden"], [type="file"], [aria-hidden="true"], [tabindex="-1"]',
                ),
            )
            .map((element) => ({
              element,
              box: (
                element.closest<HTMLElement>(
                  '.MuiInputBase-root, .MuiCheckbox-root, .MuiRadio-root, .MuiSwitch-root, .MuiFormControlLabel-root',
                ) ?? element
              ).getBoundingClientRect(),
            }))
            .filter(({ box }) => box.width > 0 && box.height > 0 && box.height < 44)
            .slice(0, 12)
            .map(
              ({ element, box }) =>
                `${element.closest('[data-testid^="piece-"]')?.getAttribute('data-testid')} ${Math.round(box.height)}px: ${element.outerHTML.slice(0, 110)}`,
            ),
        );
        expect(short).toEqual([]);
      }

      const results = await new AxeBuilder({ page }).analyze();
      // each failing element with its markup and axe's reason, so the failure says what to fix
      expect(
        results.violations.flatMap((v) =>
          v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 120)} | ${n.failureSummary ?? ''}`),
        ),
      ).toEqual([]);

      // the dialog, the drawer, the photo viewer and the camera open, each checked on its own
      const overlays = page.getByTestId('piece-overlays').getByRole('button');
      for (const index of [0, 2, 3, 4]) {
        await overlays.nth(index).click();
        const panel = page.getByRole('dialog');
        await expect(panel).toBeVisible();
        // axe measures colours: the panel's own slide and fade must have ended (the spinner and
        // the loading shapes elsewhere never end)
        // the photo viewer fades its backdrop and its layers outside the dialog itself, so every
        // finite animation of the page is awaited
        await page.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
              .map((animation) => animation.finished.catch(() => undefined)),
          ),
        );
        const open = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
        expect(
          open.violations.flatMap((v) =>
            v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 120)} | ${n.failureSummary ?? ''}`),
          ),
        ).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(panel).toBeHidden();
      }

      if (info.project.name === 'desktop' && lang === 'bn' && mode === 'light') {
        // the pointer away from the pieces, so no flip card is caught turning in its picture
        await page.mouse.move(0, 0);
        for (const id of PIECES)
          await page
            .getByTestId(`piece-${id}`)
            .screenshot({ path: info.outputPath(`asf-${id}.png`) });
      }
      // the drawn covers in dark mode
      if (info.project.name === 'desktop' && lang === 'bn' && mode === 'dark') {
        await page.mouse.move(0, 0);
        await page
          .getByTestId('piece-cards')
          .screenshot({ path: info.outputPath('asf-cards-dark.png') });
      }
    });
  }
}

test('keeps a form’s actions at the bottom of a phone’s screen while the page scrolls', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the bar stays in place on a phone only');
  await page.goto('/dev/asf');
  const section = page.getByTestId('piece-additions');
  const bar = section.getByRole('group', { name: 'কাজের বোতাম' });
  const save = bar.getByRole('button', { name: 'সংরক্ষণ করুন' });
  // the section's top at the top of the screen: the bar is written far below the fold
  await section.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const screen = page.viewportSize()!;
  await expect(save).toBeInViewport({ ratio: 1 });
  const box = (await bar.boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(screen.height);
  // its buttons share the bar's width, each tall enough for a thumb
  const saveBox = (await save.boundingBox())!;
  const cancelBox = (await bar.getByRole('button', { name: 'বাতিল' }).boundingBox())!;
  expect(saveBox.width + cancelBox.width).toBeGreaterThanOrEqual(box.width - 48);
  expect(saveBox.height).toBeGreaterThanOrEqual(44);
  expect(cancelBox.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: info.outputPath('asf-form-bar.png') });
  // at the section's end the bar is back where it is written
  await section.evaluate((el) =>
    window.scrollTo(0, el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight / 2),
  );
  const rest = (await bar.boundingBox())!;
  expect(rest.y + rest.height).toBeLessThan(screen.height - 40);
});

test('opens the confirm dialog and asks for the reason before it confirms', async ({
  page,
  baseURL,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project is enough for the overlay flow');
  await page.context().addCookies([{ name: 'css_locale', value: 'en', url: baseURL! }]);
  await page.goto('/dev/asf');
  await page.getByRole('button', { name: 'Reject application (confirmation)' }).click();
  const dialog = page.getByRole('alertdialog', {
    name: 'Reject the application of Rahima Khatun?',
  });
  await expect(dialog.getByRole('button', { name: 'Reject application' })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Income above the limit');
  await expect(dialog.getByRole('button', { name: 'Reject application' })).toBeEnabled();
  const results = await new AxeBuilder({ page }).include('[role="alertdialog"]').analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test('opens a list in the bottom sheet of a phone inside the sheet, where it scrolls with it', async ({
  page,
  baseURL,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the sheet is a phone’s');
  await page.context().addCookies([{ name: 'css_locale', value: 'en', url: baseURL! }]);
  await page.goto('/dev/asf');
  await page.getByRole('button', { name: 'Filters (drawer)' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filters' });
  await expect(sheet).toBeVisible();
  // the sheet slides in: a click meanwhile lands beside a moving field (the spinners never end)
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  await sheet.getByRole('combobox', { name: 'Search a district' }).click();
  const list = page.getByRole('listbox');
  await expect(list).toBeVisible();
  // the list is part of the sheet, not a layer above the page
  expect(
    await sheet.evaluate(
      (el, id) => el.contains(document.getElementById(id)),
      (await list.getAttribute('id')) ?? '',
    ),
  ).toBe(true);
  // the sheet's body scrolls: the list stays visible and keeps its place beside its field
  const field = sheet.getByRole('combobox', { name: 'Search a district' });
  const gap = async () => {
    const [a, b] = await Promise.all([field.boundingBox(), list.boundingBox()]);
    return Math.round((b?.y ?? 0) - (a?.y ?? 0));
  };
  const before = await gap();
  await field.hover();
  await page.mouse.wheel(0, 40);
  await expect(list).toBeVisible();
  await expect.poll(async () => Math.abs((await gap()) - before)).toBeLessThanOrEqual(2);
});

test('turns the flip card by the pointer on a computer and by its buttons on a phone', async ({
  page,
  baseURL,
}, info) => {
  test.skip(info.project.name === 'iphone', 'the phone is checked on the mobile project');
  await page.context().addCookies([{ name: 'css_locale', value: 'bn', url: baseURL! }]);
  await page.goto('/dev/asf');
  const cards = page.getByTestId('piece-cards');
  await expect(cards).toBeVisible();
  const card = cards.getByRole('article', { name: 'স্বাবলম্বী প্রকল্প' });
  const back = card.getByRole('link', { name: 'সব প্রকল্প দেখুন' });
  await card.scrollIntoViewIfNeeded();
  await expect(back).toBeHidden();
  if (info.project.name === 'desktop') {
    // a computer: resting the pointer turns it, leaving turns it back
    await card.hover();
    await expect(card).toHaveAttribute('data-turned', 'true');
    await expect(back).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(card).toHaveAttribute('data-turned', 'false');
    await expect(back).toBeHidden();
  } else {
    // a phone at 360 px: the buttons turn it, and nothing runs past the screen's edge
    await card.getByRole('button', { name: 'স্বাবলম্বী প্রকল্প: বিস্তারিত দেখুন' }).click();
    await expect(card).toHaveAttribute('data-turned', 'true');
    await expect(back).toBeVisible();
    await card.getByRole('button', { name: 'সামনের দিকে ফিরুন' }).click();
    await expect(card).toHaveAttribute('data-turned', 'false');
    await expect(back).toBeHidden();
    const box = await card.boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(360);
  }
});

test('takes a photo with the in-app camera on a phone, with its position', async ({
  page,
  baseURL,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'the fake camera and position are the phone’s');
  await page.context().addCookies([{ name: 'css_locale', value: 'en', url: baseURL! }]);
  await page.goto('/dev/asf');
  await page.getByRole('button', { name: 'Camera (0 taken)' }).click();
  const camera = page.getByRole('dialog', { name: 'Proof photo' });
  const shutter = camera.getByRole('button', { name: 'Take photo' });
  await expect(shutter).toBeEnabled();
  await expect(camera.getByText('Location found')).toBeVisible();
  await camera.screenshot({ path: info.outputPath('asf-camera.png') });
  await shutter.click();
  await expect(camera.getByRole('status')).toHaveText('Photo taken');
  await camera.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Camera (1 taken)' })).toBeVisible();
});
