import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  use: {
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node scripts/serve-static.mjs dist 4321',
      url: 'http://127.0.0.1:4321',
      reuseExistingServer: false,
    },
    {
      command: 'node scripts/serve-static.mjs .test-site 4322',
      url: 'http://127.0.0.1:4322',
      reuseExistingServer: false,
    },
    {
      command: 'node scripts/serve-static.mjs storybook-static 6006',
      url: 'http://127.0.0.1:6006',
      reuseExistingServer: false,
    },
  ],
});
