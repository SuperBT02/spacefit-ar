import type { JobPayload } from '@spacefit/contracts';

/** Ce que l'API remet à un lanceur : la demande pour le convertisseur, et les clés de ses sorties. */
export interface JobRequest {
  payload: JobPayload;
  /** Clés de stockage des sorties attendues. Le convertisseur réel ne les voit pas : il écrit par liens signés. */
  keys: Record<string, string>;
}

/**
 * Lance un job de conversion. Même interface pour le convertisseur local, Modal et le mode
 * simulé : l'API ne fait jamais elle-même de calcul 3D lourd.
 */
export interface JobLauncher {
  /** `false` si le convertisseur est injoignable : le job est alors clos et le quota rendu. */
  launch(request: JobRequest): Promise<boolean>;
}

export interface HttpLauncherConfig {
  /** Adresse du convertisseur : serveur local (`workers/cad`) ou point d'entrée Modal. */
  url: string;
  /** Jeton d'accès au convertisseur (secret). */
  token?: string;
  fetch?: typeof fetch;
}

/** Remet le job par HTTP. Le convertisseur répond aussitôt, travaille, puis rappelle l'API. */
export function httpLauncher(config: HttpLauncherConfig): JobLauncher {
  const send = config.fetch ?? fetch;
  return {
    async launch({ payload }) {
      try {
        const response = await send(config.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(config.token ? { authorization: `Bearer ${config.token}` } : {}) },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10_000),
        });
        return response.ok;
      } catch (error) {
        console.error('cad worker unreachable', error);
        return false;
      }
    },
  };
}
