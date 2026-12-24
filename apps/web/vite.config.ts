import { execSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Chemin de base du site. GitHub Pages sert le projet sous `/<nom-du-dépôt>/` :
 *  - `VITE_BASE` s'il est défini (domaine personnalisé, autre hébergeur) ;
 *  - sinon le nom du dépôt, lu dans `GITHUB_REPOSITORY` (CI) ou `git remote` (build local) ;
 *  - `/` en développement, ou si aucun dépôt n'est encore lié.
 */
function resolveBase(command: 'build' | 'serve', mode: string): string {
  // La cible saas est servie à la racine de son domaine, jamais sous /<dépôt>/.
  if (command !== 'build' || mode === 'saas') return '/';
  if (process.env.VITE_BASE) return process.env.VITE_BASE;
  let repository = process.env.GITHUB_REPOSITORY?.split('/')[1];
  if (!repository) {
    try {
      const remote = execSync('git remote get-url origin', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      repository = /[/:]([^/:]+?)(?:\.git)?$/.exec(remote)?.[1];
    } catch {
      // Pas de dépôt distant : build servi à la racine.
    }
  }
  // Un dépôt `<compte>.github.io` est publié à la racine du domaine.
  return repository && !repository.endsWith('.github.io') ? `/${repository}/` : '/';
}

// `npm run dev:host` lance Vite en mode "https" : certificat auto-signé + exposition LAN,
// indispensable pour la caméra (getUserMedia) et WebXR sur smartphone.
export default defineConfig(({ mode, command }) => ({
  base: resolveBase(command, mode),
  plugins: [react(), tailwindcss(), ...(mode === 'https' ? [basicSsl()] : [])],
  resolve: {
    alias: {
      '@spacefit/core': fileURLToPath(new URL('../../packages/core/src', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
