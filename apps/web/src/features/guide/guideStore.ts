import type { GuidePage, GuideState, GuideUpdateRequest } from '@spacefit/contracts';
import { create } from 'zustand';
import { fetchGuide, updateGuide } from './api';

/**
 * `idle` : rien demandé. `loading` : l'état arrive. `ready` : connu. `off` : pas de guide ici
 * (API injoignable, ou appareil qui l'a coupé). Dans le doute, le guide ne s'affiche pas :
 * mieux vaut une aide absente qu'une aide qui revient à tort.
 */
export type GuideStatus = 'idle' | 'loading' | 'ready' | 'off';

/** Coupe le guide sur cet appareil. Sert aux parcours automatisés, qui n'ont pas à le fermer à chaque page. */
export const GUIDE_DEVICE_SWITCH = 'spacefit.guide';

export function guideSwitchedOff(): boolean {
  try {
    return globalThis.localStorage?.getItem(GUIDE_DEVICE_SWITCH) === 'off';
  } catch {
    return false;
  }
}

interface GuideStoreState {
  status: GuideStatus;
  orgId: string | null;
  /** État gardé avec le compte. `null` tant qu'il n'est pas connu. */
  state: GuideState | null;
  /** Lit l'état du guide pour cet atelier. Sans effet s'il est déjà lu ou en cours de lecture. */
  load: (orgId: string) => Promise<void>;
  /** Oublie tout : la session a changé. */
  reset: () => void;
  /** Note un guide vu ou ignoré : il ne reviendra pas. */
  markSeen: (page: GuidePage) => void;
  /** « Ne plus afficher le guide ». */
  stop: () => void;
  /** « Revoir le guide » : tout reprend depuis l'accueil. */
  restart: () => Promise<void>;
}

export const useGuideStore = create<GuideStoreState>((set, get) => {
  /** L'écran change tout de suite ; l'envoi suit. Un échec ne gêne personne : le guide reviendra une fois. */
  const apply = (next: GuideState, body: GuideUpdateRequest): void => {
    const { orgId } = get();
    if (!orgId) return;
    set({ state: next });
    void updateGuide(orgId, body).catch(() => undefined);
  };

  return {
    status: 'idle',
    orgId: null,
    state: null,

    load: async (orgId) => {
      if (get().orgId === orgId && get().status !== 'idle') return;
      if (guideSwitchedOff()) return set({ status: 'off', orgId, state: null });
      set({ status: 'loading', orgId, state: null });
      try {
        const state = await fetchGuide(orgId);
        if (get().orgId === orgId) set({ status: 'ready', state });
      } catch {
        if (get().orgId === orgId) set({ status: 'off', state: null });
      }
    },

    reset: () => set({ status: 'idle', orgId: null, state: null }),

    markSeen: (page) => {
      const { state } = get();
      if (!state || state.seen.includes(page)) return;
      apply({ ...state, seen: [...state.seen, page] }, { action: 'seen', page });
    },

    stop: () => {
      const { state } = get();
      if (state && !state.stopped) apply({ ...state, stopped: true }, { action: 'stop' });
    },

    restart: async () => {
      const { orgId } = get();
      if (!orgId) return;
      const state = await updateGuide(orgId, { action: 'restart' });
      if (get().orgId === orgId) set({ status: 'ready', state });
    },
  };
});
