import { expect, type Page, test } from '@playwright/test';
import { CONTENT_SECURITY_POLICY, PERMISSIONS_POLICY } from '../security-headers.mjs';
import { apiAs, signIn } from './support/admin';

// The deployment's content security policy and permissions policy, which `vite preview` sends as
// Caddy does: every page keeps its styles and meets no refusal, and the field app keeps its camera.

const HEAD = 'head@example.org';
const HOLDER = '01700000113';

/** Collects every refusal of the policy from the first script of each page on. */
async function watchRefusals(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { refusals: string[] }).refusals = seen;
    document.addEventListener('securitypolicyviolation', (event) =>
      seen.push(`${event.effectiveDirective} ${event.blockedURI}`),
    );
  });
}

const refusals = (page: Page) =>
  page.evaluate(() => (window as unknown as { refusals?: string[] }).refusals ?? []);

test.describe('the security headers', () => {
  test('the page carries both policies and keeps its styles under them', async ({ page }) => {
    await watchRefusals(page);
    const answer = await page.goto('/login');
    expect(answer!.headers()['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
    expect(answer!.headers()['permissions-policy']).toBe(PERMISSIONS_POLICY);
    const button = page.getByRole('button', { name: 'লগইন', exact: true });
    await expect(button).toBeVisible();
    // the UI writes its styles at run time: a refused style would leave the button square
    await expect(button).not.toHaveCSS('border-radius', '0px');
    expect(await refusals(page)).toEqual([]);
  });

  test("an official's pages meet no refusal", async ({ page }) => {
    await watchRefusals(page);
    await signIn(page, HEAD);
    for (const path of [
      '/',
      '/admin/projects',
      '/admin/volunteers',
      '/admin/beneficiaries',
      '/notifications',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      expect(await refusals(page), path).toEqual([]);
    }
    // the offline app's service worker is the app's own script, which the policy allows
    expect(await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))).toBe(true);
  });

  test("the volunteer's camera works, and the microphone stays closed", async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'the fake camera is set up on the phone project');
    await watchRefusals(page);
    // the demo Qurbani session's cow given to the Dhaka volunteer
    const head = await apiAs(request, HEAD);
    const active = await head.get('/projects?status=active&limit=100');
    const qurbani = ((await active.json()) as { data: { id: string; code: string }[] }).data.find(
      (p) => p.code === 'QRB',
    );
    expect(qurbani, 'the demo Qurbani session').toBeDefined();
    const rpm = await apiAs(request, 'rpm.dhaka@example.org');
    const listed = await rpm.get(`/projects/${qurbani!.id}/animals?limit=10`);
    const animals = ((await listed.json()) as { data: { id: string; state: string }[] }).data;
    const given = animals.find((a) => a.state === 'animal_allocated');
    expect(given, 'the demo cow given to the volunteer').toBeDefined();

    await signIn(page, HOLDER);
    expect(
      await page.evaluate(() => {
        const policy = (
          document as unknown as {
            featurePolicy: { allowsFeature: (name: string) => boolean };
          }
        ).featurePolicy;
        return ['camera', 'geolocation', 'microphone'].map((name) => policy.allowsFeature(name));
      }),
    ).toEqual([true, true, false]);
    await page.goto(`/my-projects/${qurbani!.id}/animals/${given!.id}`);
    const main = page.getByRole('main');
    await main.getByRole('button', { name: 'ছবি তুলুন' }).first().click();
    // the shutter turns on once the camera's picture plays
    const camera = page.getByRole('dialog').last();
    await expect(camera.getByRole('button', { name: 'ছবি তুলুন' })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(camera).toBeHidden();
    expect(await refusals(page)).toEqual([]);
  });
});
