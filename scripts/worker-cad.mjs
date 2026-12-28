// Convertisseur CAO local (workers/cad, Python). Trois usages :
//   npm run worker:cad:setup   crée l'environnement Python isolé et installe les versions figées
//   npm run worker:cad         lance le convertisseur sur http://127.0.0.1:8790/jobs
//   npm run worker:cad:test    lance ses tests (pytest)
// Rien n'est installé hors de workers/cad/.venv, qui est ignoré par git.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join('workers', 'cad');
const venvPython = process.platform === 'win32' ? join(root, '.venv', 'Scripts', 'python.exe') : join(root, '.venv', 'bin', 'python');
const run = (command, args, options = {}) => spawnSync(command, args, { stdio: 'inherit', ...options }).status ?? 1;
const action = process.argv[2] ?? 'serve';

if (action === 'setup') {
  if (!existsSync(venvPython)) {
    // Python 3.12 : la version pour laquelle les versions figées ont été essayées.
    const created = process.platform === 'win32' ? run('py', ['-3.12', '-m', 'venv', join(root, '.venv')]) : run('python3.12', ['-m', 'venv', join(root, '.venv')]);
    if (created !== 0) {
      console.error('Python 3.12 est introuvable. Installez-le, puis relancez : npm run worker:cad:setup');
      process.exit(1);
    }
  }
  process.exit(run(venvPython, ['-m', 'pip', 'install', '--quiet', '-r', join(root, 'requirements.txt')]));
}

if (!existsSync(venvPython)) {
  console.error('Le convertisseur n’est pas installé. Lancez d’abord : npm run worker:cad:setup');
  process.exit(1);
}
const python = join('.venv', process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python');
process.exit(run(python, action === 'test' ? ['-m', 'pytest', '-q', 'tests'] : ['-m', 'spacefit_cad.serve'], { cwd: root }));
