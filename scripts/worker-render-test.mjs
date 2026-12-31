// Tests du worker de rendu (workers/blender), sans Blender : cadrage, lecture de la demande,
// enchaînement du job. Ils tournent dans l'environnement Python du convertisseur CAO
// (`npm run worker:cad:setup`), qui fournit pytest.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const python = resolve('workers', 'cad', '.venv', process.platform === 'win32' ? join('Scripts', 'python.exe') : join('bin', 'python'));
if (!existsSync(python)) {
  console.error('Python n’est pas installé pour les workers. Lancez d’abord : npm run worker:cad:setup');
  process.exit(1);
}
process.exit(spawnSync(python, ['-m', 'pytest', '-q', 'tests'], { stdio: 'inherit', cwd: join('workers', 'blender') }).status ?? 1);
