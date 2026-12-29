import { defineConfig, devices } from '@playwright/test';

/**
 * Parcours de bout en bout de la cible saas, sur la pile LOCALE :
 *   npm run db:start:full && npm run env:local && npm run test:e2e
 * En local, le Chrome installé sert de navigateur (rien à télécharger) ; en CI, Chromium.
 *
 * Vite refuse un second serveur de développement pour le même projet : si le front saas tourne
 * déjà, `E2E_WEB_URL=http://localhost:5173 npm run test:e2e` s'y branche au lieu d'en lancer un.
 */
const RUNNING = process.env.E2E_WEB_URL;
const WEB = RUNNING ?? 'http://localhost:5183';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: WEB,
    trace: 'off',
    // Le guide de première connexion est coupé sur cet « appareil » : les parcours n'ont pas à le
    // fermer à chaque page. Son propre parcours (`account.spec.ts`) ouvre un contexte sans ce réglage.
    storageState: { cookies: [], origins: [{ origin: WEB, localStorage: [{ name: 'spacefit.guide', value: 'off' }] }] },
  },
  projects: [{ name: 'mobile', use: { ...devices['Pixel 7'], ...(process.env.CI ? {} : { channel: 'chrome' }) } }],
  webServer: [
    { command: 'npm run dev -w @spacefit/api', url: 'http://127.0.0.1:8787/v1/health', reuseExistingServer: true, timeout: 90_000 },
    ...(RUNNING ? [] : [{ command: 'npm run dev:saas -w @spacefit/web -- --port 5183 --strictPort', url: WEB, reuseExistingServer: true, timeout: 90_000 }]),
  ],
});
