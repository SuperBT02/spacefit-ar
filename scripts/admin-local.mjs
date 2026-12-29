// Désigne l'administrateur de la plateforme sur la base LOCALE (`npm run admin:local -- vous@exemple.com`).
// Deux temps, parce qu'un compte ne se crée qu'à la première connexion :
//   1. l'adresse est autorisée à créer son compte malgré l'inscription fermée ;
//   2. une fois ce compte créé, il est inscrit dans `platform_admins`.
// Relancez la commande après votre première connexion. Sur une base distante, les deux mêmes
// instructions SQL se passent à la main : aucun écran ne permet de nommer un administrateur.
import { execSync, spawnSync } from 'node:child_process';

const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(email)) {
  console.error('Usage : npm run admin:local -- vous@exemple.com');
  process.exit(1);
}
let status;
try {
  status = JSON.parse(execSync('npx supabase status --workdir infra/db -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
} catch {
  console.error('Supabase local est arrêté. Lancez d’abord : npm run db:start:full');
  process.exit(1);
}
if (!/^postgresql:\/\/[^@]+@(127\.0\.0\.1|localhost):/.test(status.DB_URL ?? '')) {
  console.error('Refus : cette commande ne touche que la base locale.');
  process.exit(1);
}

// L'adresse a été validée ci-dessus (ni espace ni apostrophe) : elle peut entrer dans le SQL.
const sql = `
insert into private.signup_allowlist (email, note) values ('${email}', 'administrateur de la plateforme') on conflict (email) do nothing;
insert into public.platform_admins (user_id) select id from auth.users where lower(email) = '${email}' on conflict (user_id) do nothing;
select case when exists (select 1 from public.platform_admins a join auth.users u on u.id = a.user_id where lower(u.email) = '${email}')
  then 'admin' else 'attente' end;
`;
const run = spawnSync('docker', ['exec', '-i', 'supabase_db_db', 'psql', '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8' });
if (run.status !== 0) {
  console.error(run.stderr || 'La base locale n’a pas répondu.');
  process.exit(1);
}
console.log(
  run.stdout.trim().endsWith('admin')
    ? `${email} est administrateur de la plateforme. Ouvrez /#/admin : un code d’application vous sera demandé.`
    : `${email} peut maintenant créer son compte. Connectez-vous une fois sur /#/connexion, puis relancez cette commande.`,
);
