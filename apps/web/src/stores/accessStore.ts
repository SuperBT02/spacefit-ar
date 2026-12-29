import { create } from 'zustand';

/**
 * Qui regarde l'application, pour décider de ce qu'elle lui montre :
 *   `visitor` : sans compte. Il voit les meubles en 3D, sans caméra ni outils de l'atelier ;
 *   `guest`   : connecté sans atelier actif, donc un client invité. Il a l'essai à taille réelle ;
 *   `member`  : artisan d'un atelier actif. Il a tout.
 *
 * La démo du portfolio n'a pas de compte et garde toutes ses fonctions : tout le monde y est
 * `member`. Dans la cible saas, la session (`features/account`) écrit ici ce qu'elle sait.
 * Ce store ne protège aucune donnée : la base et l'API le font. Il évite seulement de
 * proposer une fonction à quelqu'un qui n'y a pas droit.
 */
export type AccessLevel = 'visitor' | 'guest' | 'member';

const SAAS = import.meta.env.VITE_TARGET === 'saas';
const RANK: Record<AccessLevel, number> = { visitor: 0, guest: 1, member: 2 };

interface AccessState {
  level: AccessLevel;
  /** Faux tant que la session n'a pas dit qui est là : on n'affiche ni refus ni fonction. */
  ready: boolean;
  set: (level: AccessLevel, ready: boolean) => void;
}

export const useAccessStore = create<AccessState>((set) => ({
  level: SAAS ? 'visitor' : 'member',
  ready: !SAAS,
  set: (level, ready) => set({ level, ready }),
}));

export const allows = (level: AccessLevel, need: AccessLevel): boolean => RANK[level] >= RANK[need];

/** Vrai si la personne présente a au moins ce niveau d'accès. */
export function useAllowed(need: AccessLevel): boolean {
  return useAccessStore((state) => allows(state.level, need));
}
