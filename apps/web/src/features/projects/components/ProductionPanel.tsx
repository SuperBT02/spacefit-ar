import { List, Lock, Ruler } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { getAssetNodes, isShareable, packDocument } from '@spacefit/core/scene';
import { isSceneDocument } from '@spacefit/core/scene/validate';
import { cn } from '@/lib/cn';
import { getVersion, startProduction } from '../api';
import { longDate } from '../format';
import { PROJECT_TEXT as T } from '../messages';
import { Panel } from './Panel';
import { GHOST_BUTTON, type PanelProps } from './panelProps';

/**
 * Fabrication (EF-06, EF-07). Le bouton reste verrouillé tant qu'il manque l'accord du client ou
 * le relevé sur place ; la base refuse de toute façon. La fiche de débit vient de la version approuvée.
 */
export function ProductionPanel({ orgId, project, run }: PanelProps) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const approved = project.variants.flatMap((variant) => variant.versions).find((version) => version.id === project.approvedVersionId);
  const ready = project.status === 'survey_confirmed';
  const started = project.status === 'in_production';

  const start = async () => {
    setBusy(true);
    await run(() => startProduction(orgId, project.id));
    setBusy(false);
  };

  const openCutList = () =>
    run(async () => {
      if (!approved) return;
      const version = await getVersion(orgId, project.id, approved.id);
      if (!isSceneDocument(version.document)) return;
      // Un meuble importé n'a pas de fiche de débit calculée : sa référence de fabrication est
      // l'original, à télécharger depuis son rapport (EF-24).
      const [imported] = getAssetNodes(version.document);
      if (imported && !isShareable(version.document)) navigate(`/import/${imported.assetId}`);
      else navigate(`/debit?doc=${packDocument(version.document)}`);
    });

  return (
    <Panel title={T.productionTitle} delay={0.56}>
      {started ? null : (
        <button
          type="button"
          onClick={() => void start()}
          disabled={!ready || busy}
          className={cn('inline-flex min-h-14 items-center justify-center gap-2.5 rounded-full px-6 text-base font-medium', ready ? 'sf-glass-dark' : 'border border-dashed border-black/30 bg-black/[0.07] text-[var(--sf-muted)]')}
        >
          {ready ? null : <Lock size={18} aria-hidden />}
          {T.startProduction}
        </button>
      )}
      <p className="text-[0.8125rem] leading-normal text-[var(--sf-muted)]">
        {started && project.productionStartedAt ? T.productionDone(longDate(project.productionStartedAt)) : ready ? T.productionReady : T.productionLocked}
      </p>
      {project.status === 'approved' || ready ? (
        <Link to={`/projets/${project.id}/releve`} className={`${GHOST_BUTTON} self-start`}>
          <Ruler size={17} aria-hidden />
          {ready ? T.redoSurvey : T.doSurvey}
        </Link>
      ) : null}
      {approved ? (
        <button type="button" onClick={() => void openCutList()} className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium underline underline-offset-4">
          <List size={18} aria-hidden />
          {T.cutList(approved.number)}
        </button>
      ) : null}
    </Panel>
  );
}
