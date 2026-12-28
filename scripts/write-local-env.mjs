// Écrit les réglages LOCAUX de l'API et du front saas à partir du Supabase local en marche.
// Les deux fichiers sont ignorés par git. Refuse toute adresse qui n'est pas locale.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

let status;
try {
  status = JSON.parse(execSync('npx supabase status --workdir infra/db -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
} catch {
  console.error('Supabase local est arrêté. Lancez d’abord : npm run db:start:full');
  process.exit(1);
}
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(status.API_URL ?? '')) {
  console.error('Refus : ce script ne configure que l’environnement local.');
  process.exit(1);
}

const origins = [5173, 5174, 5183].map((port) => `http://localhost:${port}`).join(',');
writeFileSync('apps/api/.dev.vars', `SUPABASE_URL=${status.API_URL}\nSUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}\nALLOWED_ORIGINS=${origins}\n`);
writeFileSync('apps/web/.env.saas.local', `VITE_SUPABASE_URL=${status.API_URL}\nVITE_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}\nVITE_API_URL=http://127.0.0.1:8787\n`);
console.log('Réglages locaux écrits : apps/api/.dev.vars et apps/web/.env.saas.local');
