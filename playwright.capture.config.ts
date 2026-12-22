import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * Captures the changelog visuals in public/images/changelog. See capture/README.md.
 *
 * Like the E2E tests, this resets the local Supabase database before running.
 */
export default defineConfig({
  ...base,
  globalSetup: './capture/utils/global-setup',
  testDir: './capture',
  testMatch: '**/*.capture.ts',
  timeout: 120_000,
  retries: 0,
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // The sidebar (200px) and the content column (600px) fill the width.
        viewport: { width: 860, height: 600 },
        deviceScaleFactor: 2,
        launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
      },
    },
  ],
});
