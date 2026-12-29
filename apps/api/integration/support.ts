import { createClient } from '@supabase/supabase-js';

/**
 * Outils communs aux tests d'intégration (Supabase LOCAL uniquement). La clé secrète ne sert
 * qu'ici, à poser le jeu d'essai : l'API testée, elle, n'en reçoit jamais.
 */
declare const process: { env: Record<string, string | undefined> };

export const url = process.env.SUPABASE_TEST_URL ?? '';
export const publishableKey = process.env.SUPABASE_TEST_PUBLISHABLE_KEY ?? '';
export const secretKey = process.env.SUPABASE_TEST_SECRET_KEY ?? '';
export const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

export const service = () => createClient(url, secretKey, { auth: authOptions });

/** Identifiant de l'utilisateur porté par un jeton de session. */
export function userIdOf(token: string): string {
  const payload = token.split('.')[1] ?? '';
  const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
  const sub = (JSON.parse(json) as { sub?: unknown }).sub;
  if (typeof sub !== 'string') throw new Error('token without subject');
  return sub;
}

/**
 * Atelier actif dont le porteur du jeton est propriétaire. L'inscription libre est fermée :
 * le jeu d'essai pose l'atelier directement, comme le ferait l'administrateur.
 */
export async function orgFor(token: string, name: string, slug: string): Promise<string> {
  const client = service();
  const created = await client.from('organizations').insert({ name, slug }).select('id').single();
  if (created.error) throw new Error(`orgFor: ${created.error.code} ${created.error.message}`);
  const orgId = (created.data as { id: string }).id;
  const member = await client.from('memberships').insert({ org_id: orgId, user_id: userIdOf(token), role: 'owner' });
  if (member.error) throw new Error(`orgFor: ${member.error.code} ${member.error.message}`);
  return orgId;
}
