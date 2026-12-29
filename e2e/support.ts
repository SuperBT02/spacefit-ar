import { execSync } from 'node:child_process';

/**
 * Jeu d'essai des parcours : l'inscription libre est fermée (phase 4), donc un atelier
 * n'existe que si l'administrateur l'a créé. Ici, on le pose comme il le ferait : un atelier
 * actif et son propriétaire invité, rattaché à sa première connexion.
 * La clé secrète est lue dans `supabase status`, sur la pile LOCALE uniquement.
 */
interface Status {
  API_URL: string;
  SECRET_KEY: string;
}

let status: Status | undefined;

function local(): Status {
  if (!status) {
    const read = JSON.parse(execSync('npx supabase status --workdir infra/db -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString()) as Status;
    if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(read.API_URL)) throw new Error('Ces parcours ne tournent que sur une base locale.');
    status = read;
  }
  return status;
}

async function insert(table: string, row: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { API_URL, SECRET_KEY } = local();
  const response = await fetch(`${API_URL}/rest/v1/${table}`, {
    method: 'POST',
    headers: { apikey: SECRET_KEY, authorization: `Bearer ${SECRET_KEY}`, 'content-type': 'application/json', prefer: 'return=representation' },
    body: JSON.stringify(row),
  });
  if (!response.ok) throw new Error(`${table}: ${response.status} ${await response.text()}`);
  const [created] = (await response.json()) as Record<string, unknown>[];
  return created ?? {};
}

const slugOf = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/** Atelier actif dont `email` est le propriétaire invité. Rend son identifiant. */
export async function inviteWorkshop(email: string, name: string): Promise<string> {
  const organization = await insert('organizations', { name, slug: slugOf(name) });
  await insert('organization_invites', { org_id: organization.id, email: email.toLowerCase(), role: 'owner' });
  return String(organization.id);
}
