// Écrit les réglages LOCAUX de l'API et du front saas à partir du Supabase local en marche.
// Les deux fichiers sont ignorés par git. Refuse toute adresse qui n'est pas locale.
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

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
// Les lignes ajoutées à la main (clé Resend, expéditeur) sont conservées : seules les nôtres sont réécrites.
const managed = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'ALLOWED_ORIGINS', 'WEB_APP_URL', 'API_PUBLIC_URL'];
const kept = existsSync('apps/api/.dev.vars')
  ? readFileSync('apps/api/.dev.vars', 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '' && !managed.includes(line.split('=')[0].trim()))
  : [];
// Import de fichiers : le secret de signature des liens est tiré au hasard une fois, puis conservé.
// Le convertisseur est simulé tant qu'on n'a pas choisi autre chose (voir `.dev.vars.example`).
const has = (name) => kept.some((line) => line.split('=')[0].trim() === name);
const added = [
  ...(has('FILES_SIGNING_SECRET') ? [] : [`FILES_SIGNING_SECRET=${randomBytes(32).toString('hex')}`]),
  ...(has('JOBS_MODE') ? [] : ['JOBS_MODE=mock']),
  // Assistant de cotes : réponses enregistrées, sans appel ni dépense, tant qu'on n'a pas choisi `claude`.
  ...(has('ASSISTANT_MODE') ? [] : ['ASSISTANT_MODE=mock']),
  // Rendu photoréaliste : simulé (aucun calcul) tant qu'on n'a pas choisi `http` et un worker.
  ...(has('RENDER_MODE') ? [] : ['RENDER_MODE=mock']),
];
writeFileSync(
  'apps/api/.dev.vars',
  [
    `SUPABASE_URL=${status.API_URL}`,
    `SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}`,
    `ALLOWED_ORIGINS=${origins}`,
    'WEB_APP_URL=http://localhost:5173',
    'API_PUBLIC_URL=http://127.0.0.1:8787',
    ...kept,
    ...added,
    '',
  ].join('\n'),
);
writeFileSync('apps/web/.env.saas.local', `VITE_SUPABASE_URL=${status.API_URL}\nVITE_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}\nVITE_API_URL=http://127.0.0.1:8787\n`);
console.log('Réglages locaux écrits : apps/api/.dev.vars et apps/web/.env.saas.local');
