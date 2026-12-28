import { DoorOpen, Ruler, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { usePrefsStore } from '@/stores/prefsStore';
import { updateProject } from '../api';
import { formatDoor, formatSpace } from '../format';
import { PROJECT_TEXT as T } from '../messages';
import { readSpaceDraft, spaceDraftOf, type SpaceDraft } from '../spaceDraft';
import { Panel } from './Panel';
import { DARK_BUTTON, GHOST_BUTTON, isOpen, type PanelProps } from './panelProps';
import { SpaceFields } from './SpaceFields';

function Row({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[0.8125rem] bg-white/70">
        <Icon size={18} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs text-[var(--sf-muted)]">{label}</span>
        <span className="text-base font-semibold tracking-tight">{value}</span>
      </span>
    </div>
  );
}

/** Emplacement et porte d'accès du projet : saisis une fois, utilisés pour chaque variante (EF-01). */
export function SpacePanel({ orgId, project, run }: PanelProps) {
  const unit = usePrefsStore((state) => state.unit);
  const [draft, setDraft] = useState<SpaceDraft | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const measures = draft ? readSpaceDraft(draft) : null;
    if (!measures) return;
    setBusy(true);
    if (await run(() => updateProject(orgId, project.id, measures))) setDraft(null);
    setBusy(false);
  };

  return (
    <Panel title={T.spaceTitle} delay={0.35}>
      {draft ? (
        <form onSubmit={(event) => void save(event)} className="flex flex-col gap-3">
          <SpaceFields draft={draft} onChange={(key, value) => setDraft((current) => (current ? { ...current, [key]: value } : current))} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || readSpaceDraft(draft) === null} className={DARK_BUTTON}>
              {busy ? T.saving : T.save}
            </button>
            <button type="button" onClick={() => setDraft(null)} className={GHOST_BUTTON}>
              {T.cancel}
            </button>
          </div>
        </form>
      ) : (
        <>
          <Row icon={Ruler} label={T.spaceRow} value={formatSpace(project.space, unit) ?? T.notSet} />
          <Row icon={DoorOpen} label={T.doorRow} value={formatDoor(project.door, unit) ?? T.notSet} />
          <p className="text-[0.8125rem] leading-normal text-[var(--sf-muted)]">{T.spaceHint}</p>
          {isOpen(project) ? (
            <button type="button" onClick={() => setDraft(spaceDraftOf(project.space, project.door))} className={`${GHOST_BUTTON} self-start`}>
              {T.spaceEdit}
            </button>
          ) : null}
        </>
      )}
    </Panel>
  );
}
