import { defineConfig, devices } from '@playwright/test';
import { e2eServers } from './e2e-servers';

const PORT = 3200;
const baseURL = `http://127.0.0.1:${PORT}`;

// The phone's measurements (`pnpm measure:phone`): the production build served by `vite preview` on
// a port of its own, against the E2E API with the demo accounts, on Chromium as a phone, one test at
// a time so the timings do not share the processor. The numbers are written to
// test-results/measure/; Playwright's own output goes beside them and is emptied on each run.
export default defineConfig({
  testDir: 'measure',
  testMatch: '**/*.measure.ts',
  outputDir: 'test-results/measure-run',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 600_000,
  reporter: 'list',
  use: { baseURL, extraHTTPHeaders: { Origin: baseURL } },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
  webServer: e2eServers(PORT, { reusePreview: false }),
});
