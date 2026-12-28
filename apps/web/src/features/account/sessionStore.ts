import type { Organization } from '@spacefit/contracts';
import { create } from 'zustand';
import { ApiRequestError, fetchMe } from './api';
import { getSupabase } from './supabase';

export type SessionStatus = 'loading' | 'signed-out' | 'signed-in';

interface SessionState {
  status: SessionStatus;
  email: string | null;
  organizations: Organization[];
  /** Charge la session enregistrée et suit ses changements. Sans effet au second appel. */
  start: () => void;
  /** Relit le profil et les ateliers auprès de l'API. */
  refresh: () => Promise<Organization[]>;
  signOut: () => Promise<void>;
}

let started = false;

/** Session de la cible saas : qui est connecté, et dans quels ateliers. État non persistant. */
export const useSessionStore = create<SessionState>((set, get) => ({
  status: 'loading',
  email: null,
  organizations: [],

  start: () => {
    if (started) return;
    started = true;
    const supabase = getSupabase();
    if (!supabase) {
      set({ status: 'signed-out' });
      return;
    }
    supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        set({ status: 'signed-out', email: null, organizations: [] });
        return;
      }
      // Connecté dès que la session existe : une API momentanément injoignable ne déconnecte personne.
      set({ status: 'signed-in', email: session.user.email ?? null });
      // Hors du rappel : supabase-js interdit d'y attendre un autre appel d'authentification.
      setTimeout(() => void get().refresh().catch(() => undefined), 0);
    });
  },

  refresh: async () => {
    try {
      const me = await fetchMe();
      set({ status: 'signed-in', email: me.email, organizations: me.organizations });
      return me.organizations;
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'unauthenticated') {
        set({ status: 'signed-out', email: null, organizations: [] });
      }
      throw error;
    }
  },

  signOut: async () => {
    await getSupabase()?.auth.signOut();
    set({ status: 'signed-out', email: null, organizations: [] });
  },
}));
