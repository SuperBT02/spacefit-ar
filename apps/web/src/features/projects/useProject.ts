import type { ApiErrorCode, ProjectDetail } from '@spacefit/contracts';
import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@/features/account/api';
import { getProject } from './api';

export type ProjectErrorCode = ApiErrorCode | 'network';

/** Code d'erreur stable d'un appel à l'API, pour choisir le message. */
export const errorCode = (cause: unknown): ProjectErrorCode => (cause instanceof ApiRequestError ? cause.code : 'internal');

interface ProjectState {
  project: ProjectDetail | null;
  /** Renseigné quand le chargement a échoué. */
  loadError: ProjectErrorCode | null;
  /** Remplace le projet par l'état rendu par l'API après une action. */
  setProject: (project: ProjectDetail) => void;
  reload: () => Promise<void>;
}

/** Charge un projet de l'atelier actif et le garde à jour après chaque action. */
export function useProject(orgId: string | undefined, projectId: string | undefined): ProjectState {
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [loadError, setLoadError] = useState<ProjectErrorCode | null>(null);

  const reload = useCallback(async () => {
    if (!orgId || !projectId) return;
    try {
      setProject(await getProject(orgId, projectId));
      setLoadError(null);
    } catch (cause) {
      setLoadError(errorCode(cause));
    }
  }, [orgId, projectId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { project, loadError, setProject, reload };
}
