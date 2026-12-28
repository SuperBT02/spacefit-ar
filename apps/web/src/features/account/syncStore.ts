import { create } from 'zustand';
import type { SyncReport } from '@/lib/sync/run';
import { ApiRequestError } from './api';
import { syncCreations } from './creationsSync';

export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'error';

interface SyncState {
  phase: SyncPhase;
  /** Augmente après chaque passage : les écrans relisent alors le stockage local. */
  generation: number;
  lastReport: SyncReport | null;
  run: (orgId: string) => Promise<void>;
}

let running: Promise<void> | null = null;

/** État de la synchronisation des créations (non persistant). Un seul passage à la fois. */
export const useSyncStore = create<SyncState>((set) => ({
  phase: 'idle',
  generation: 0,
  lastReport: null,

  run: (orgId) => {
    if (running) return running;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      set({ phase: 'offline' });
      return Promise.resolve();
    }
    set({ phase: 'syncing' });
    running = syncCreations(orgId)
      .then(
        (report) => set((state) => ({ phase: report.failed.length > 0 ? 'error' : 'idle', lastReport: report, generation: state.generation + 1 })),
        (error: unknown) => set((state) => ({ phase: error instanceof ApiRequestError && error.code === 'network' ? 'offline' : 'error', generation: state.generation + 1 })),
      )
      .finally(() => {
        running = null;
      });
    return running;
  },
}));
