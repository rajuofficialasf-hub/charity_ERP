import { defineConfig, devices } from '@playwright/test';
import { e2eServers } from './e2e-servers';

// Bangladesh's day and year, as the app counts them: the tests' own dates, the servers they start
// and the browsers all use it, so a run that crosses midnight there (18:00 UTC) agrees with itself
process.env.TZ = 'Asia/Dhaka';

const PORT = 3100;
const baseURL = `http://127.0.0.1:${PORT}`;

// E2E tests run against the E2E build served by `vite preview` (`pnpm e2e` builds first). Every spec
// runs on Chromium as a phone and a desktop; the sign-in, registration and home specs also run on
// WebKit as an iPhone (some volunteers use iPhones). Offline emulation comes with the offline
// PWA, which is not built yet.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0, // one reported retry in E2E only
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // a browser sends its page's origin with every write; Playwright's own API requests (the
  // helpers' seeding and sign-in) carry the same one, so the API's origin check lets them through
  use: {
    baseURL,
    trace: 'on-first-retry',
    extraHTTPHeaders: { Origin: baseURL },
    timezoneId: 'Asia/Dhaka',
  },
  projects: [
    {
      name: 'mobile',
      use: {
        ...devices['Pixel 7'],
        // the in-app camera on the phone: Chromium's own test picture, the camera and the position
        // allowed, and a place in Dhaka
        launchOptions: {
          args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
        },
        permissions: ['camera', 'geolocation'],
        geolocation: { latitude: 23.8103, longitude: 90.4125, accuracy: 15 },
      },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'iphone',
      use: { ...devices['iPhone 13'] },
      testMatch: [
        '**/auth.spec.ts',
        '**/registration.spec.ts',
        '**/home.spec.ts',
        '**/shell.spec.ts',
      ],
    },
  ],
  // The projects share the API's database, so specs that change data use different accounts per
  // project.
  webServer: e2eServers(PORT, { reusePreview: !process.env.CI }),
});
