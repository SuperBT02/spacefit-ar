import type { Render, VersionSummary } from '@spacefit/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError } from '@/features/account/api';
import { Panel } from '@/features/projects/components/Panel';
import { Button } from '@/ui';
import { attachRender, fetchRenders } from './api';
import { recipeLabel, RENDER_TEXT as T, sameDimensions } from './messages';

interface VersionRendersProps {
  orgId: string;
  /** Dernière version figée de la variante affichée : celle que le client voit. */
  version: VersionSummary;
}

/**
 * Rendus de l'atelier que l'artisan peut montrer au client invité pour cette version. Seuls les
 * rendus réussis aux cotes de la version sont proposés : l'image doit montrer ce meuble-là.
 */
export function VersionRenders({ orgId, version }: VersionRendersProps) {
  const [renders, setRenders] = useState<Render[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const load = useCallback(
    () =>
      fetchRenders(orgId).then(
        (data) => {
          if (alive.current) setRenders(data.renders);
        },
        () => undefined,
      ),
    [orgId],
  );
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  if (!renders) return null;
  const candidates = renders.filter((render) => render.state === 'succeeded' && (render.versionId === version.id || (render.versionId === null && sameDimensions(render.dimensions, version.dimensions))));

  const toggle = async (render: Render) => {
    setBusy(render.id);
    setError(null);
    try {
      await attachRender(orgId, render.id, render.versionId === version.id ? null : version.id);
      await load();
    } catch (cause) {
      const code = cause instanceof ApiRequestError ? cause.code : 'internal';
      if (alive.current) setError(code === 'render_mismatch' ? 'Ce rendu n’a pas les cotes de cette version.' : 'La modification n’a pas abouti. Réessayez.');
    }
    if (alive.current) setBusy(null);
  };

  return (
    <Panel title={T.versionTitle} delay={0.54}>
      <p className="max-w-155 text-sm leading-normal text-[var(--sf-soft)]">{T.versionIntro}</p>
      {candidates.length === 0 ? <p className="text-sm text-[var(--sf-muted)]">{T.versionEmpty}</p> : null}
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {candidates.map((render) => {
          const shown = render.versionId === version.id;
          return (
            <li key={render.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[1.125rem] px-3.5 py-3 odd:bg-white/45">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-[0.9375rem] font-medium">{render.label}</span>
                <span className="text-xs text-[var(--sf-muted)]">
                  {recipeLabel(render.recipe)}
                  {shown ? ` · ${T.shown}` : ''}
                </span>
              </span>
              <Button variant="secondary" disabled={busy !== null} aria-pressed={shown} onClick={() => void toggle(render)}>
                {shown ? T.hide : T.show}
              </Button>
            </li>
          );
        })}
      </ul>
      <p role="alert" className="text-sm font-medium text-[var(--sf-signal)] empty:hidden">
        {error}
      </p>
    </Panel>
  );
}
