import type { ProjectDetail } from '@spacefit/contracts';

/** Ce que reçoit chaque panneau de la page d'un projet. */
export interface PanelProps {
  orgId: string;
  project: ProjectDetail;
  /**
   * Lance une action sur le projet : affiche l'erreur éventuelle, puis remplace le projet par
   * l'état rendu par l'API (ou le recharge si l'action ne rend rien). `true` si elle a réussi.
   */
  run: (action: () => Promise<ProjectDetail | void>) => Promise<boolean>;
}

/** Vrai tant que le projet peut encore changer (il est verrouillé une fois en fabrication). */
export const isOpen = (project: ProjectDetail): boolean => project.status !== 'in_production';

export const GHOST_BUTTON = 'sf-glass inline-flex min-h-11.5 items-center justify-center gap-2 rounded-full px-4.5 text-sm font-medium disabled:opacity-60';
export const DARK_BUTTON = 'sf-glass-dark inline-flex min-h-11.5 items-center justify-center gap-2 rounded-full px-4.5 text-sm font-medium disabled:opacity-60';
export const TEXT_FIELD = 'min-h-11.5 w-full min-w-0 rounded-full border border-white/75 bg-white/60 px-4.5 text-sm placeholder:text-[var(--sf-muted)]';
