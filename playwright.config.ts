import { defineConfig, devices } from '@playwright/test';

/**
 * Parcours de bout en bout de la cible saas, sur la pile LOCALE :
 *   npm run db:start:full && npm run env:local && npm run test:e2e
 * En local, le Chrome installé sert de navigateur (rien à télécharger) ; en CI, Chromium.
 */
const WEB = 'http://localhost:5183';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: WEB, trace: 'off' },
  projects: [{ name: 'mobile', use: { ...devices['Pixel 7'], ...(process.env.CI ? {} : { channel: 'chrome' }) } }],
  webServer: [
    { command: 'npm run dev -w @spacefit/api', url: 'http://127.0.0.1:8787/v1/health', reuseExistingServer: true, timeout: 90_000 },
    { command: 'npm run dev:saas -w @spacefit/web -- --port 5183 --strictPort', url: WEB, reuseExistingServer: true, timeout: 90_000 },
  ],
});
