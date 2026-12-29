import type { ApiErrorCode } from '@spacefit/contracts';
import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '@/features/account/api';

export type AdminErrorCode = ApiErrorCode | 'network';

export function errorCode(cause: unknown): AdminErrorCode {
  return cause instanceof ApiRequestError ? cause.code : 'internal';
}

interface Loaded<T> {
  data: T | null;
  error: AdminErrorCode | null;
  /** Relance le chargement, par exemple après une modification. */
  reload: () => void;
  /** Remplace la valeur affichée sans repasser par le serveur. */
  set: (value: T) => void;
}

/** Charge une valeur auprès de l'API à l'affichage et à chaque changement de `key`. */
export function useLoad<T>(load: () => Promise<T>, key: string): Loaded<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: AdminErrorCode | null }>({ key, data: null, error: null });
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let cancelled = false;
    load().then(
      (data) => !cancelled && setState({ key, data, error: null }),
      (cause: unknown) => !cancelled && setState({ key, data: null, error: errorCode(cause) }),
    );
    return () => {
      cancelled = true;
    };
    // `load` change à chaque rendu : c'est `key` qui dit quand recharger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, turn]);

  const reload = useCallback(() => setTurn((value) => value + 1), []);
  const set = useCallback((value: T) => setState({ key, data: value, error: null }), [key]);
  // Tant que la réponse de la clé courante n'est pas arrivée, on n'affiche pas celle d'une autre.
  const current = state.key === key ? state : { data: null, error: null };
  return { data: current.data, error: current.error, reload, set };
}
