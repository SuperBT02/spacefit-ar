import type { Decision, GuestProject } from '@spacefit/contracts';
import { Check, ChevronLeft, MessageSquare } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { formatDimensions } from '@spacefit/core/units';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { shortDate, shortHash } from '@/features/projects/format';
import { brandStyle } from '@/features/showcase/brand';
import { renderDocumentCanvas } from '@/three/thumbnails';
import { usePrefsStore } from '@/stores/prefsStore';
import { CLIENT_TEXT as T } from './messages';
import type { ShownVariant } from './shared';

interface ClientDecisionProps {
  project: GuestProject;
  selected: ShownVariant;
  onBack: () => void;
  /** Envoie la décision ; rend le code d'erreur de l'API en cas de refus, `null` si elle est enregistrée. */
  onDecide: (decision: Decision, comment: string) => Promise<string | null>;
  error: string;
}

function Row({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="flex justify-between gap-3 border-t border-black/[0.08] py-2.5 text-sm">
      <dt className="text-[var(--sf-soft)]">{label}</dt>
      <dd className="text-right font-semibold" title={title}>
        {value}
      </dd>
    </div>
  );
}

/**
 * Approbation ou demande de changement (EF-05). Le client voit exactement ce sur quoi porte son
 * accord : la variante, les cotes mesurées, le numéro et l'empreinte de la version figée.
 */
export function ClientDecision({ project, selected, onBack, onDecide, error }: ClientDecisionProps) {
  const unit = usePrefsStore((state) => state.unit);
  const { version } = selected;
  const [image, setImage] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [asking, setAsking] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  // Vue cotée de la version, rendue par le moteur : les cotes affichées sont celles du document figé.
  useEffect(() => {
    try {
      setImage(renderDocumentCanvas(selected.doc, { width: 680, height: 680, azimuth: 24, elevation: 14, dimensions: true, unit }).toDataURL('image/webp', 0.9));
    } catch {
      setImage(null);
    }
  }, [selected.doc, unit]);

  const decide = async (decision: Decision, text: string) => {
    setBusy(true);
    await onDecide(decision, text);
    setBusy(false);
  };

  const submitChange = (event: FormEvent) => {
    event.preventDefault();
    if (comment.trim() !== '') void decide('changes_requested', comment);
  };

  return (
    <AccountScreen className="gap-3 lg:gap-4" style={brandStyle(project.organization.brand)}>
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} aria-label={T.back} className="sf-glass grid size-11.5 place-items-center rounded-2xl">
          <ChevronLeft size={20} aria-hidden />
        </button>
        <span className="text-sm font-medium text-[var(--sf-soft)]">{project.organization.name}</span>
        <span aria-hidden className="size-11.5" />
      </div>
      <h1 className="sf-title text-[2.125rem]">
        <span>
          {T.decisionTitle}
          <span aria-hidden className="sf-brand-star">
            *
          </span>
        </span>
      </h1>

      <section className="sf-glass sf-rise flex flex-col rounded-[1.75rem] px-4 pt-2 pb-2" style={{ animationDelay: '0.15s' }}>
        <div className="grid h-64 place-items-center overflow-hidden">{image ? <img src={image} alt="" className="sf-settle h-full object-contain" /> : null}</div>
        <dl className="m-0">
          <Row label={T.rowFurniture} value={project.project.title} />
          <Row label={T.rowVariant} value={selected.label} />
          <Row label={T.rowSize} value={formatDimensions(version.dimensions, unit)} />
          <Row label={T.rowVersion} value={`${version.number}, du ${shortDate(version.createdAt)} · ${shortHash(version.sha256)}`} title={version.sha256} />
        </dl>
      </section>

      <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
        {error}
      </p>

      {asking ? (
        <form onSubmit={submitChange} className="flex flex-col gap-2.5">
          <textarea
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            aria-label={T.changeLabel}
            placeholder={T.changePlaceholder}
            maxLength={2000}
            rows={4}
            autoFocus
            className="sf-glass w-full rounded-3xl px-4.5 py-3.5 text-[0.9375rem] leading-snug placeholder:text-[var(--sf-muted)]"
          />
          <button type="submit" disabled={busy || comment.trim() === ''} className="sf-brand-solid inline-flex min-h-14 items-center justify-center rounded-full px-6 text-base font-medium disabled:opacity-60">
            {busy ? T.approving : T.sendChange}
          </button>
          <button type="button" onClick={() => setAsking(false)} className="min-h-11 self-center text-[0.8125rem] font-medium underline underline-offset-4">
            {T.back}
          </button>
        </form>
      ) : (
        <>
          <label className="flex min-h-11 items-center gap-2.5 text-sm leading-snug">
            <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} className="size-5.5 shrink-0 accent-[var(--sf-brand)]" />
            <span>{T.checked}</span>
          </label>
          <button type="button" onClick={() => void decide('approved', '')} disabled={!checked || busy} className="sf-brand-solid relative inline-flex min-h-14 items-center justify-center gap-2.5 overflow-hidden rounded-full px-6 text-base font-medium disabled:opacity-60">
            <span aria-hidden className="sf-sheen" />
            <Check size={19} aria-hidden />
            {busy ? T.approving : T.approve}
          </button>
          <button type="button" onClick={() => setAsking(true)} className="sf-glass inline-flex min-h-13 items-center justify-center gap-2.5 rounded-full px-6 text-[0.9375rem] font-medium">
            <MessageSquare size={18} aria-hidden />
            {T.askChange}
          </button>
        </>
      )}
      <p className="text-xs leading-normal text-[var(--sf-soft)]">{T.legal}</p>
    </AccountScreen>
  );
}
