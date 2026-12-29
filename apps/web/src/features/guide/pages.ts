import type { GuidePage, GuideState } from '@spacefit/contracts';

/** Une page de l'atelier qui a son guide. L'accueil (`welcome`) n'est pas une page. */
export type GuidedPage = Exclude<GuidePage, 'welcome'>;

const EXACT: Readonly<Record<string, GuidedPage>> = {
  '/atelier/creations': 'creations',
  '/creations': 'creations',
  '/projets': 'projects',
  '/sur-mesure': 'configurator',
  '/studio': 'studio',
  '/import': 'import',
  '/ar': 'ar',
  '/vitrine': 'showcase',
  '/atelier/matieres': 'materials',
  '/debit': 'cutlist',
};

/**
 * Guide de la page ouverte, d'après son adresse. `null` pour une page sans guide : connexion,
 * détail d'un projet, pages publiques, espace admin, page du client invité.
 */
export function guidedPageFor(pathname: string): GuidedPage | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  // Un modèle réglable ouvert directement (`/sur-mesure/etagere`) reste la page du sur-mesure.
  if (path.startsWith('/sur-mesure/')) return 'configurator';
  return EXACT[path] ?? null;
}

export type GuideToShow = { kind: 'none' } | { kind: 'welcome' } | { kind: 'page'; page: GuidedPage };

/**
 * Ce que le guide montre sur cette page. Rien tant que l'état n'est pas connu (`null`), rien
 * s'il a été arrêté. L'accueil passe avant le guide d'une page, et seulement sur une page de
 * l'atelier : il ne s'ouvre ni par-dessus la connexion, ni avant l'essai à la caméra.
 */
export function guideToShow(state: GuideState | null, pathname: string): GuideToShow {
  if (!state || state.stopped) return { kind: 'none' };
  const page = guidedPageFor(pathname);
  if (!page) return { kind: 'none' };
  if (!state.seen.includes('welcome') && page !== 'ar') return { kind: 'welcome' };
  return state.seen.includes(page) ? { kind: 'none' } : { kind: 'page', page };
}
