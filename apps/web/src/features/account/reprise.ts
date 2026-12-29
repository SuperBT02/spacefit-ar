import type { AdminStatus, Organization } from '@spacefit/contracts';
import { listCreations } from '@/lib/persistence/creations';
import { isRepriseDone, listForeignIds, listMetas } from '@/lib/sync/syncStorage';

/**
 * Faut-il demander à l'utilisateur quoi faire des créations déjà sur l'appareil ?
 * Oui une seule fois par atelier, s'il en existe qui n'appartiennent encore à aucun atelier.
 */
export async function needsReprise(orgId: string): Promise<boolean> {
  if (await isRepriseDone(orgId)) return false;
  const [creations, metas, foreign] = await Promise.all([listCreations(), listMetas(orgId), listForeignIds(orgId)]);
  if (metas.length > 0) return false;
  return creations.some((creation) => !foreign.has(creation.doc.id));
}

/** Écran qui suit la connexion, selon l'état du compte. */
export async function routeAfterSignIn(organizations: readonly Organization[], admin: AdminStatus = 'none'): Promise<string> {
  // L'administrateur de la plateforme va à son espace, où sa deuxième preuve lui est demandée.
  if (admin !== 'none') return '/admin';
  // Pas d'atelier, ou atelier en attente ou suspendu : l'écran d'état l'explique.
  const first = organizations.find((organization) => organization.status === 'active');
  if (!first) return '/atelier';
  return (await needsReprise(first.id).catch(() => false)) ? '/reprise' : '/atelier/creations';
}
