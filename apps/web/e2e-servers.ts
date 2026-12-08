import type { PlaywrightTestConfig } from '@playwright/test';

/** The E2E API's address; `pnpm --filter @css/api e2e:server` listens there. */
const API_ORIGIN = 'http://127.0.0.1:4100';

/**
 * The two servers a browser run needs: the API on its own E2E database (seeded with the demo
 * accounts, dummy OTP), then the web build served by `vite preview` on `port`, whose /api/v1 proxy
 * points at that API (vite.config.ts reads CSS_API_ORIGIN). The API takes the page's origin as its
 * own app. The API always starts fresh; `reusePreview` lets a local run keep a preview it finds.
 */
export function e2eServers(
  port: number,
  { reusePreview }: { reusePreview: boolean },
): NonNullable<PlaywrightTestConfig['webServer']> {
  const baseURL = `http://127.0.0.1:${port}`;
  return [
    {
      command: 'pnpm --filter @css/api e2e:server',
      env: { E2E_APP_ORIGIN: baseURL },
      url: `${API_ORIGIN}/api/v1/readyz`,
      reuseExistingServer: false,
      timeout: 300_000,
      stdout: 'pipe',
    },
    {
      command: `pnpm exec vite preview --port ${port}`,
      env: { CSS_API_ORIGIN: API_ORIGIN },
      url: baseURL,
      reuseExistingServer: reusePreview,
      timeout: 60_000,
    },
  ];
}
