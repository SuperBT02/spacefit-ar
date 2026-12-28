import type { Variant } from '@spacefit/contracts';
import { Check, Clock, PencilRuler, Plus, Share2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { formatDimensions } from '@spacefit/core/units';
import { cn } from '@/lib/cn';
import { listCreations } from '@/lib/persistence/creations';
import { usePrefsStore } from '@/stores/prefsStore';
import { addVariant, shareVersion } from '../api';
import { PROJECT_TEXT as T } from '../messages';
import { projectVerdict } from '../verdict';
import { CreationCover } from './CreationCover';
import { DARK_BUTTON, GHOST_BUTTON, isOpen, TEXT_FIELD, type PanelProps } from './panelProps';
import { VerdictPill } from './VerdictPill';

interface VariantsSectionProps extends PanelProps {
  selectedId: string | null;
  onSelect: (variantId: string) => void;
}

interface Choice {
  id: string;
  name: string;
}

/** Les variantes du projet (EF-02), chacune avec son verdict calculé sur l'emplacement saisi une fois (EF-01). */
export function VariantsSection({ orgId, project, run, selectedId, onSelect }: VariantsSectionProps) {
  const unit = usePrefsStore((state) => state.unit);
  const [adding, setAdding] = useState(false);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [label, setLabel] = useState('');
  const [creationId, setCreationId] = useState('');
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const open = isOpen(project);

  useEffect(() => {
    if (!adding) return;
    let cancelled = false;
    listCreations().then(
      (creations) => {
        if (cancelled) return;
        const usable = creations.filter((creation) => creation.doc.rootIds.length > 0).map((creation) => ({ id: creation.doc.id, name: creation.doc.name }));
        setChoices(usable);
        setCreationId((current) => current || (usable[0]?.id ?? ''));
      },
      () => !cancelled && setChoices([]),
    );
    return () => {
      cancelled = true;
    };
  }, [adding]);

  const submitVariant = async (event: FormEvent) => {
    event.preventDefault();
    if (label.trim() === '' || creationId === '') return;
    setBusy(true);
    if (await run(() => addVariant(orgId, project.id, { label, creationId }))) {
      setAdding(false);
      setLabel('');
    }
    setBusy(false);
  };

  const submitShare = async (event: FormEvent, variant: Variant) => {
    event.preventDefault();
    setBusy(true);
    if (await run(async () => void (await shareVersion(orgId, project.id, variant.id, note)))) {
      setSharingId(null);
      setNote('');
    }
    setBusy(false);
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold tracking-[-0.035em]">{T.variantsTitle}</h2>
        {open ? (
          <button type="button" onClick={() => setAdding((value) => !value)} aria-expanded={adding} className={GHOST_BUTTON}>
            <Plus size={17} aria-hidden />
            {T.addVariant}
          </button>
        ) : null}
      </div>

      {adding ? (
        <form onSubmit={(event) => void submitVariant(event)} aria-label={T.addVariantTitle} className="sf-glass sf-rise flex flex-wrap items-end gap-2.5 rounded-3xl p-3.5">
          {choices?.length === 0 ? (
            <p className="text-sm text-[var(--sf-soft)]">{T.noCreations}</p>
          ) : (
            <>
              <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs font-medium text-[var(--sf-soft)]">
                {T.variantLabel}
                <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder={T.variantLabelPlaceholder} maxLength={80} required className={TEXT_FIELD} />
              </label>
              <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs font-medium text-[var(--sf-soft)]">
                {T.variantCreation}
                <select value={creationId} onChange={(event) => setCreationId(event.target.value)} className={TEXT_FIELD}>
                  {(choices ?? []).map((choice) => (
                    <option key={choice.id} value={choice.id}>
                      {choice.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={busy || label.trim() === '' || creationId === ''} className={DARK_BUTTON}>
                {T.add}
              </button>
            </>
          )}
        </form>
      ) : null}

      <ul className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
        {project.variants.map((variant, index) => {
          const [latest] = variant.versions;
          const approved = variant.versions.some((version) => version.id === project.approvedVersionId);
          const verdict = latest ? projectVerdict(latest.dimensions, project.space, project.door, unit) : null;
          const selected = variant.id === selectedId;
          return (
            <li key={variant.id} className={cn('sf-card sf-rise flex flex-col gap-3 rounded-[1.75rem] p-2 pb-4', selected && 'outline-2 -outline-offset-2 outline-[var(--sf-ink)]')} style={{ animationDelay: `${0.3 + 0.07 * Math.min(index, 6)}s` }}>
              <div className="relative grid h-52 place-items-center overflow-hidden rounded-[1.375rem] bg-white/45">
                <CreationCover creationId={variant.creationId} className="h-[94%] w-[90%] object-contain" />
                <span className={cn('absolute top-2.5 left-2.5 inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold', approved ? 'sf-glass-dark' : 'bg-white/88')}>
                  {approved ? <Check size={13} strokeWidth={2.2} aria-hidden /> : latest ? <Clock size={13} strokeWidth={2.2} aria-hidden /> : null}
                  {approved ? 'Approuvée' : latest ? 'Partagée' : 'Brouillon'}
                </span>
              </div>
              <div className="flex flex-col gap-2 px-2.5">
                <button type="button" onClick={() => onSelect(variant.id)} aria-pressed={selected} className="self-start text-left text-[1.1875rem] leading-tight font-semibold tracking-[-0.03em]">
                  {variant.label}
                </button>
                <span className="text-sm text-[var(--sf-soft)]">{latest ? `${formatDimensions(latest.dimensions, unit)} · ${T.versionLine(latest.number)}` : T.draft}</span>
                {verdict ? <VerdictPill verdict={verdict} withMargin className="self-start" /> : null}
                {open ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button type="button" onClick={() => setSharingId(sharingId === variant.id ? null : variant.id)} aria-expanded={sharingId === variant.id} className={cn(latest ? GHOST_BUTTON : DARK_BUTTON, 'px-3.5 text-[0.8125rem]')}>
                      <Share2 size={15} aria-hidden />
                      {latest ? T.shareAgain : T.shareFirst}
                    </button>
                    <Link to={`/studio?id=${encodeURIComponent(variant.creationId)}`} aria-label={`${T.retouch} : ${variant.label}`} title={T.retouch} className={cn(GHOST_BUTTON, 'px-3.5')}>
                      <PencilRuler size={16} aria-hidden />
                    </Link>
                  </div>
                ) : null}
                {sharingId === variant.id ? (
                  <form onSubmit={(event) => void submitShare(event, variant)} className="flex flex-col gap-2 pt-1">
                    <input value={note} onChange={(event) => setNote(event.target.value)} aria-label={T.shareNote} placeholder={latest ? T.shareNotePlaceholder : T.firstVersion} maxLength={200} className={TEXT_FIELD} />
                    <button type="submit" disabled={busy} className={DARK_BUTTON}>
                      {busy ? T.sharing : T.shareConfirm}
                    </button>
                  </form>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
