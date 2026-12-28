// Lance les tests d'intégration de l'API contre le Supabase LOCAL (`npm run db:start:full`).
// Les clés sont lues dans `supabase status` : rien n'est écrit sur le disque ni dans le dépôt.
import { execSync, spawnSync } from 'node:child_process';

let status;
try {
  status = JSON.parse(execSync('npx supabase status --workdir infra/db -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
} catch {
  console.error('Supabase local est arrêté. Lancez d’abord : npm run db:start:full');
  process.exit(1);
}
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(status.API_URL ?? '')) {
  console.error('Refus : ces tests créent des comptes et ne tournent que sur une base locale.');
  process.exit(1);
}

const result = spawnSync('npx vitest run --config vitest.integration.config.ts', {
  cwd: 'apps/api',
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    SUPABASE_TEST_URL: status.API_URL,
    SUPABASE_TEST_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
    SUPABASE_TEST_SECRET_KEY: status.SECRET_KEY,
  },
});
process.exit(result.status ?? 1);
