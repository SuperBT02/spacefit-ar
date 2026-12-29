import { execSync } from 'node:child_process';
import { createHmac } from 'node:crypto';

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

/* ── Aides communes aux parcours de la phase 4 (espace admin, vitrine) ───────────────── */

/** Boîte d'e-mails de la pile locale. `E2E_MAILBOX_URL` la déplace si le port est pris sur le poste. */
export const MAILBOX = process.env.E2E_MAILBOX_URL ?? 'http://127.0.0.1:54324';
export const API = 'http://127.0.0.1:8787';

interface Requester {
  request: { get(url: string, options?: { params?: Record<string, string> }): Promise<{ json(): Promise<unknown> }> };
  waitForTimeout(ms: number): Promise<void>;
}

/** Lit dans la boîte de test locale le dernier code à 6 chiffres envoyé à cette adresse. */
export async function readCode(page: Requester, email: string, previous = ''): Promise<string> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const list = await page.request.get(`${MAILBOX}/api/v1/search`, { params: { query: `to:"${email}"` } });
    const [latest] = ((await list.json()) as { messages: Array<{ ID: string }> }).messages;
    if (latest) {
      const message = (await (await page.request.get(`${MAILBOX}/api/v1/message/${latest.ID}`)).json()) as { Text: string; HTML: string };
      const code = /\b\d{6}\b/.exec(message.Text || message.HTML)?.[0];
      if (code && code !== previous) return code;
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`Aucun code reçu pour ${email}`);
}

/**
 * Désigne l'administrateur de la plateforme, par la commande que Rayen utilise lui-même
 * (`npm run admin:local`). À appeler avant la première connexion (l'adresse est autorisée),
 * puis après (le compte est inscrit) : aucun écran ne permet de le faire.
 */
export function nameAdmin(email: string): string {
  return execSync(`node scripts/admin-local.mjs ${email}`, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
}

/** Code TOTP (RFC 6238, SHA-1, 6 chiffres, pas de 30 s) pour une clé en base32 : ce qu'afficherait l'application d'authentification. */
export function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
