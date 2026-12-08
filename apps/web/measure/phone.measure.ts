import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  type Request,
  test,
} from '@playwright/test';
import { apiAs, signIn } from '../e2e/support/admin';
import { consent, volunteerId } from '../e2e/support/applications';
import { type LinkProfile, throttle3g } from '../e2e/support/offline';

// How long a slow phone on 3G waits, and what the volunteer's photos weigh, measured on Chromium as
// a phone against the production build. The link is the 3G profile of the non-functional
// requirements (1.6 Mbit/s, 300 ms round trip) with the processor slowed four times, as a low-cost
// Android phone. Each timing is taken three times; the numbers go to test-results/measure/.

const PHONE_3G: LinkProfile = { kbitPerSecond: 1600, latencyMs: 300 };
const CPU_SLOWDOWN = 4;
const RUNS = 3;
const VOLUNTEER = '01700000115';
const PM = 'pm.hum@example.org';
const HEAD = 'head@example.org';

const results: Record<string, unknown> = {
  at: new Date().toISOString(),
  link: PHONE_3G,
  cpuSlowdown: CPU_SLOWDOWN,
};

test.afterAll(() => {
  const folder = join('test-results', 'measure');
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${String(results.at).replaceAll(':', '-')}-phone.json`);
  writeFileSync(file, `${JSON.stringify(results, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
});

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** The checks a page is waited on, each read inside the page. */
const CHECKS = {
  loginReady: () =>
    [...document.querySelectorAll('button')].some(
      (b) => b.textContent?.trim() === 'লগইন' && !b.disabled,
    ),
  homeOnScreen: () =>
    [...document.querySelectorAll('h1')].some((h) => h.textContent?.trim() === 'আমার কাজ'),
  menuOpen: () => document.querySelector('[role="menu"]') !== null,
};

/**
 * The moment, in milliseconds from the start of the page's navigation, that a check first holds,
 * read on every frame inside the page, so no polling of the test runner adds to it.
 */
async function when(page: Page, check: keyof typeof CHECKS): Promise<number> {
  const handle = await page.waitForFunction(
    `(${CHECKS[check].toString()})() && performance.now()`,
    undefined,
    { polling: 'raf', timeout: 120_000 },
  );
  return Math.round((await handle.jsonValue()) as number);
}

/** The bytes the page's navigation and resources came over the network with, in KB. */
const transferredKb = (page: Page) =>
  page.evaluate(() => {
    const entries = [
      ...performance.getEntriesByType('navigation'),
      ...performance.getEntriesByType('resource'),
    ] as PerformanceResourceTiming[];
    return Math.round(entries.reduce((sum, e) => sum + e.transferSize, 0) / 102.4) / 10;
  });

test('the first visit of the sign-in page on a new phone', async ({ browser }) => {
  const runs: { readyMs: number; transferredKb: number }[] = [];
  // one visit first that is not counted, so the preview server has read its files from the disk
  for (let run = -1; run < RUNS; run += 1) {
    // a new context each time: nothing cached and no service worker yet
    const context = await browser.newContext({ ...test.info().project.use });
    const page = await context.newPage();
    await throttle3g(page, PHONE_3G, CPU_SLOWDOWN);
    await page.goto('/login', { waitUntil: 'commit' });
    const readyMs = await when(page, 'loginReady');
    if (run >= 0) runs.push({ readyMs, transferredKb: await transferredKb(page) });
    await context.close();
  }
  results.firstVisit = { runs, medianMs: median(runs.map((r) => r.readyMs)) };
});

test("the installed app's home, opened again from the service worker's cache", async ({ page }) => {
  const snapshot = page.waitForResponse((r) => r.url().includes('/api/v1/sync/snapshot'), {
    timeout: 60_000,
  });
  await signIn(page, VOLUNTEER);
  await snapshot;
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const lift = await throttle3g(page, PHONE_3G, CPU_SLOWDOWN);
  const runs: { homeMs: number; tapMs: number; transferredKb: number }[] = [];
  try {
    for (let run = 0; run < RUNS; run += 1) {
      await page.reload({ waitUntil: 'commit' });
      const homeMs = await when(page, 'homeOnScreen');
      // the first control answers a tap: the profile menu opens
      await page.getByRole('banner').getByRole('button', { name: 'প্রোফাইল মেনু' }).click();
      const tapMs = await when(page, 'menuOpen');
      runs.push({ homeMs, tapMs, transferredKb: await transferredKb(page) });
    }
  } finally {
    await lift();
  }
  results.installedHome = {
    runs,
    medianHomeMs: median(runs.map((r) => r.homeMs)),
    medianTapMs: median(runs.map((r) => r.tapMs)),
  };
});

/** The id of the demo iftar session, with the volunteer at work on it. */
async function iftarWithVolunteer(request: APIRequestContext): Promise<string> {
  const pm = await apiAs(request, PM);
  const list = await pm.get('/projects?status=active&limit=100');
  expect(list.status(), await list.text()).toBe(200);
  const { data } = (await list.json()) as { data: { id: string; code: string }[] };
  const iftar = data.find((p) => p.code === 'IFT');
  expect(iftar, 'the demo iftar session').toBeDefined();
  const head = await apiAs(request, HEAD);
  const assigned = await head.post(`/projects/${iftar!.id}/volunteers`, {
    volunteers: [{ volunteerId: await volunteerId(head, VOLUNTEER) }],
  });
  expect([201, 409], await assigned.text()).toContain(assigned.status());
  const own = await (await apiAs(request, VOLUNTEER)).get(`/me/projects/${iftar!.id}`);
  expect(own.ok(), await own.text()).toBe(true);
  if (((await own.json()) as { data: { consentStatus: string } }).data.consentStatus !== 'accepted')
    await consent(request, VOLUNTEER, iftar!.id);
  return iftar!.id;
}

/** A 12-megapixel camera-like JPEG drawn in the page: soft light, shapes and a little grain. */
async function bigPhoto(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 4000;
    canvas.height = 3000;
    const g = canvas.getContext('2d')!;
    const light = g.createLinearGradient(0, 0, 0, 3000);
    light.addColorStop(0, '#8fb8de');
    light.addColorStop(1, '#d9c7a3');
    g.fillStyle = light;
    g.fillRect(0, 0, 4000, 3000);
    for (let i = 0; i < 400; i += 1) {
      g.fillStyle = `hsl(${(i * 37) % 360} 40% ${30 + (i % 40)}%)`;
      g.fillRect((i * 997) % 4000, (i * 613) % 3000, 40 + (i % 300), 30 + (i % 200));
    }
    const image = g.getImageData(0, 0, 4000, 3000);
    for (let i = 0; i < image.data.length; i += 4) {
      const grain = (Math.imul(i, 2654435761) >>> 28) - 8;
      image.data[i] = image.data[i]! + grain;
      image.data[i + 1] = image.data[i + 1]! + grain;
      image.data[i + 2] = image.data[i + 2]! + grain;
    }
    g.putImageData(image, 0, 0);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.92),
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  });
  return Buffer.from(base64, 'base64');
}

/** The width and height a JPEG states in its frame header. */
function jpegSize(bytes: Buffer): { width: number; height: number } {
  let at = 2;
  while (at + 9 < bytes.length) {
    const marker = bytes[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xc3)
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  throw new Error('no frame header in the JPEG');
}

/** Opens a page as another person in a context of its own. */
async function as<T>(browser: Browser, loginId: string, work: (page: Page) => Promise<T>) {
  const context = await browser.newContext({ ...test.info().project.use });
  try {
    const page = await context.newPage();
    await signIn(page, loginId);
    return await work(page);
  } finally {
    await context.close();
  }
}

/**
 * The photos a page reads while it settles: each must be a thumbnail (a `variant`), never the whole
 * photo.
 */
async function photoReads(page: Page, path: string, heading: RegExp) {
  const reads: string[] = [];
  const listen = (r: Request) => {
    if (/\/api\/v1\/files\/[^/]+\/content/.test(r.url())) reads.push(r.url());
  };
  page.on('request', listen);
  await page.goto(path);
  await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  page.off('request', listen);
  expect(
    reads.filter((url) => !url.includes('variant=')),
    'whole photos read',
  ).toEqual([]);
  return { photosRead: reads.length };
}

test('a photo from the gallery is made small before its upload, and the lists ask for thumbnails', async ({
  page,
  request,
  browser,
}) => {
  const iftar = await iftarWithVolunteer(request);
  await signIn(page, VOLUNTEER);
  const original = await bigPhoto(page);
  const parts = new Map<number, Buffer>();
  let declared = 0;
  page.on('request', (r) => {
    const url = r.url();
    if (r.method() === 'POST' && url.endsWith('/api/v1/upload-sessions'))
      declared = (r.postDataJSON() as { sizeBytes: number }).sizeBytes;
    const part = /\/upload-sessions\/[^/]+\/parts\/(\d+)$/.exec(url);
    if (r.method() === 'PUT' && part)
      parts.set(Number(part[1]), r.postDataBuffer() ?? Buffer.alloc(0));
  });

  await page.goto(`/my-projects/${iftar}/expenses`);
  await page.getByRole('button', { name: 'নতুন দাবি' }).click();
  const first = page.getByRole('group', { name: 'খাত 1' });
  await first
    .getByLabel('গ্যালারি থেকে নিন')
    .setInputFiles({ name: 'voucher.jpg', mimeType: 'image/jpeg', buffer: original });
  await expect(first.getByText(/^(তৈরি|যাচাই চলছে)$/)).toBeVisible({ timeout: 60_000 });

  const sent = Buffer.concat([...parts.entries()].sort(([a], [b]) => a - b).map(([, b]) => b));
  const size = jpegSize(sent);
  results.photo = {
    originalKb: Math.round(original.length / 1024),
    originalSide: 4000,
    sentKb: Math.round(sent.length / 1024),
    sentSide: Math.max(size.width, size.height),
  };
  expect(sent.length).toBe(declared);
  expect(sent.length).toBeLessThanOrEqual(300 * 1024);
  expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(1600);

  results.thumbnails = {
    distribution: await photoReads(page, `/my-projects/${iftar}/distribution`, /বিতরণ/),
    officeList: await as(browser, PM, (pm) =>
      photoReads(pm, `/admin/projects/${iftar}/applications`, /^আবেদন$/),
    ),
  };
});
