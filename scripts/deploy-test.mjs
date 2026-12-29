// Publie la version de TEST en ligne (comptes fictifs, offres gratuites) : `npm run deploy:test`.
// Elle est séparée de la démo publique : rien ici ne touche à GitHub Pages ni à la branche prod.
//   node scripts/deploy-test.mjs        API puis front
//   node scripts/deploy-test.mjs api    l'API seule
//   node scripts/deploy-test.mjs web    le front seul
//
// Le dépôt est public : aucune adresse de l'environnement de test n'y figure. Le front lit les
// siennes dans `apps/web/.env.test.local` (ignoré par git, modèle : `.env.test.local.example`) ou
// dans les variables d'environnement (intégration continue). L'API garde les siennes dans ses
// secrets Cloudflare (voir `apps/api/wrangler.jsonc`). Prérequis, une fois : `npx wrangler login`.
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync } from 'node:fs';

const WEB_KEYS = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_API_URL'];
const LOCAL_FILE = 'apps/web/.env.test.local';

const only = process.argv[2];
if (only !== undefined && only !== 'api' && only !== 'web') {
  console.error('Usage : node scripts/deploy-test.mjs [api|web]');
  process.exit(1);
}

/** Réglages du front : le fichier local d'abord, puis l'environnement du processus. */
function webEnv() {
  const values = {};
  if (existsSync(LOCAL_FILE)) {
    for (const line of readFileSync(LOCAL_FILE, 'utf8').split(/\r?\n/)) {
      const match = /^\s*(VITE_[A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (match) values[match[1]] = match[2];
    }
  }
  for (const key of WEB_KEYS) values[key] ??= process.env[key];
  const missing = WEB_KEYS.filter((key) => !values[key]);
  if (missing.length > 0) {
    console.error(`Réglages manquants : ${missing.join(', ')}. Renseignez ${LOCAL_FILE} (modèle : .env.test.local.example).`);
    process.exit(1);
  }
  // Offre gratuite du stockage Supabase : 50 Mo par fichier. Même valeur que MAX_ASSET_MB de l'API.
  return { VITE_MAX_ASSET_MB: '50', ...values };
}

function run(command, cwd, env = {}) {
  console.log(`\n> ${command}  (${cwd})`);
  execSync(command, { cwd, stdio: 'inherit', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', ...env } });
}

const web = only === 'api' ? null : webEnv();

if (only !== 'web') run('npx wrangler deploy --env test', 'apps/api');

if (web) {
  run('npm run build:saas', 'apps/web', web);
  // En-têtes et robots.txt qui écartent les moteurs de recherche : propres à la version de test.
  cpSync('apps/web/deploy/test', 'apps/web/dist-saas', { recursive: true });
  run('npx wrangler deploy --config wrangler.test.jsonc', 'apps/web');
}
