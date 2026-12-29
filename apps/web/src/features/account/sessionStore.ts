import type { AdminStatus, Organization } from '@spacefit/contracts';
import { create } from 'zustand';
import { useAccessStore } from '@/stores/accessStore';
import { ApiRequestError, fetchMe } from './api';
import { getSupabase } from './supabase';

export type SessionStatus = 'loading' | 'signed-out' | 'signed-in';

interface SessionState {
  status: SessionStatus;
  email: string | null;
  /** Ateliers ACTIFS de l'utilisateur : ceux où il peut travailler. */
  organizations: Organization[];
  /** Tous ses ateliers, y compris en attente d'activation ou suspendus. */
  allOrganizations: Organization[];
  /** Administrateur de la plateforme : `none` pour tout le monde sauf lui. */
  admin: AdminStatus;
  /** Charge la session enregistrée et suit ses changements. Sans effet au second appel. */
  start: () => void;
  /** Relit le profil et les ateliers auprès de l'API. Rend tous les ateliers, quel que soit leur état. */
  refresh: () => Promise<Organization[]>;
  signOut: () => Promise<void>;
}

let started = false;

/** Session de la cible saas : qui est connecté, et dans quels ateliers. État non persistant. */
export const useSessionStore = create<SessionState>((set, get) => ({
  status: 'loading',
  email: null,
  organizations: [],
  allOrganizations: [],
  admin: 'none',

  start: () => {
    if (started) return;
    started = true;
    const supabase = getSupabase();
    if (!supabase) {
      set({ status: 'signed-out' });
      useAccessStore.getState().set('visitor', true);
      return;
    }
    supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        set({ status: 'signed-out', email: null, organizations: [], allOrganizations: [], admin: 'none' });
        useAccessStore.getState().set('visitor', true);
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
      const active = me.organizations.some((organization) => organization.status === 'active');
      // Sans atelier actif, une session est celle d'un client invité (ou de l'administrateur).
      useAccessStore.getState().set(active ? 'member' : 'guest', true);
      set({
        status: 'signed-in',
        email: me.email,
        organizations: me.organizations.filter((organization) => organization.status === 'active'),
        allOrganizations: me.organizations,
        admin: me.admin,
      });
      return me.organizations;
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'unauthenticated') {
        set({ status: 'signed-out', email: null, organizations: [], allOrganizations: [], admin: 'none' });
        useAccessStore.getState().set('visitor', true);
      } else if (!useAccessStore.getState().ready) {
        // API injoignable : la session existe, on accorde au moins l'accès d'un invité.
        useAccessStore.getState().set('guest', true);
      }
      throw error;
    }
  },

  signOut: async () => {
    await getSupabase()?.auth.signOut();
    useAccessStore.getState().set('visitor', true);
    set({ status: 'signed-out', email: null, organizations: [], allOrganizations: [], admin: 'none' });
  },
}));
