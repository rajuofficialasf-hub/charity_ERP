import { randomBytes } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { type BrowserContext, expect, type Locator, type Page } from '@playwright/test';

// Shared steps of the offline specs (offline.spec.ts; docs/architecture/OFFLINE_SYNC.md, the test
// strategy): the network switched off and on, a slow link, and the moment the phone has its data
// set.

/** A one-pixel PNG, enough for the photo field and the server's type check. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * A one-pixel PNG of a random colour: a new file each time, for a journey that runs again on the
 * same project, where the server refuses a photo it already holds there.
 */
export function freshPng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0); // width
  header.writeUInt32BE(1, 4); // height
  header.writeUInt8(8, 8); // bits per channel
  header.writeUInt8(2, 9); // colour type: RGB
  // one row: the filter byte, then the pixel
  const pixels = deflateSync(Buffer.concat([Buffer.from([0]), randomBytes(3)]));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The phone loses its connection; every request fails on the way. */
export async function goOffline(context: BrowserContext): Promise<void> {
  await context.setOffline(true);
}

/** The connection returns. */
export async function goOnline(context: BrowserContext): Promise<void> {
  await context.setOffline(false);
}

/** A network profile for a Chromium page: its speed both ways and its round-trip time. */
export interface LinkProfile {
  kbitPerSecond: number;
  latencyMs: number;
}

/** The slow 3G link the offline journeys use: 400 kbit/s both ways and 400 ms of latency. */
export const SLOW_3G: LinkProfile = { kbitPerSecond: 400, latencyMs: 400 };

/**
 * A slow link on a Chromium page (the mobile project), by default `SLOW_3G`, and the processor
 * slowed by `cpuSlowdown` times (1 leaves it as it is), until the returned function lifts both. A
 * page of another engine is left as it is.
 */
export async function throttle3g(
  page: Page,
  profile: LinkProfile = SLOW_3G,
  cpuSlowdown = 1,
): Promise<() => Promise<void>> {
  if (page.context().browser()?.browserType().name() !== 'chromium') return async () => undefined;
  const cdp = await page.context().newCDPSession(page);
  const bytesPerSecond = (profile.kbitPerSecond * 1024) / 8;
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: profile.latencyMs,
    downloadThroughput: bytesPerSecond,
    uploadThroughput: bytesPerSecond,
  });
  if (cpuSlowdown !== 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuSlowdown });
  return async () => {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    if (cpuSlowdown !== 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cdp.detach();
  };
}

/**
 * Waits until the signed-in phone has pulled its data set and the locations master, so the
 * project, its form and the address lists are on the phone before the network goes away.
 * Register before the sign-in: the pull starts the moment the session is known.
 */
export function dataSetArrives(page: Page): Promise<void> {
  const snapshot = page.waitForResponse(
    (r) => r.url().includes('/api/v1/sync/snapshot') && r.ok(),
    { timeout: 30_000 },
  );
  const locations = page.waitForResponse(
    (r) => r.url().includes('/api/v1/locations/all') && r.ok(),
    { timeout: 30_000 },
  );
  return Promise.all([snapshot, locations]).then(() => locationsStored(page));
}

/**
 * Waits until the locations master is written to the phone's store: the rows arrive in one
 * response but are stored a moment later, and a navigation in between would cut the write. The
 * store is asked through a poll of the test: page.waitForFunction reads the promise an
 * IndexedDB read answers with as a yes and returns at once.
 */
export async function locationsStored(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<boolean>((resolve) => {
              const open = indexedDB.open('css-offline');
              open.onerror = () => resolve(false);
              open.onsuccess = () => {
                const db = open.result;
                try {
                  const read = db
                    .transaction('meta', 'readonly')
                    .objectStore('meta')
                    .get('locations.version');
                  read.onsuccess = () => {
                    db.close();
                    resolve(read.result !== undefined);
                  };
                  read.onerror = () => {
                    db.close();
                    resolve(false);
                  };
                } catch {
                  db.close();
                  resolve(false);
                }
              };
            }),
        ),
      { message: 'the locations master on the phone', timeout: 60_000, intervals: [250, 500] },
    )
    .toBe(true);
}

/** The application number inside the page or the row, as the list and the detail print it. */
export async function syncedNumber(where: Page | Locator): Promise<string> {
  const text = await where
    .getByText(/[A-Z0-9]+-\d{4}-\d{5}/)
    .first()
    .textContent();
  const appNo = /([A-Z0-9]+-\d{4}-\d{5})/.exec(text ?? '')?.[1];
  expect(appNo, text ?? '').toBeTruthy();
  return appNo!;
}
