import type { GuestProject } from '@spacefit/contracts';
import { Ruler, ScanLine } from 'lucide-react';
import { Link } from 'react-router';
import { formatDimensions } from '@spacefit/core/units';
import { arPath } from '@/features/ar/subject';
import { ProductViewer } from '@/features/catalog/components/ProductViewer';
import { CommentThread } from '@/features/projects/components/CommentThread';
import { GuestRenders } from '@/features/render/GuestRenders';
import { VerdictPill } from '@/features/projects/components/VerdictPill';
import { formatSpace, longDate, shortDate } from '@/features/projects/format';
import { brandStyle } from '@/features/showcase/brand';
import { WorkshopMark } from '@/features/showcase/components/WorkshopMark';
import { projectVerdict } from '@/features/projects/verdict';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { Halos } from '@/ui';
import { CLIENT_TEXT as T } from './messages';
import { awaitsDecision, type ShownVariant } from './shared';
import { VersionThumb } from './VersionThumb';

interface ClientFurnitureProps {
  project: GuestProject;
  variants: readonly ShownVariant[];
  selected: ShownVariant;
  onSelect: (variantId: string) => void;
  onAnswer: () => void;
  onComment: (body: string) => Promise<boolean>;
}

/** Où en est le projet du point de vue du client, en une phrase ; vide s'il n'y a rien à signaler. */
function banner(project: GuestProject, selected: ShownVariant): string {
  const { status } = project.project;
  const { decision } = project;
  if (status === 'in_production') return T.lockedBanner;
  if (status === 'survey_confirmed') return T.surveyBanner;
  if (!decision) return '';
  if (status === 'approved') return T.approvedBanner(selected.version.number, shortDate(decision.decidedAt));
  if (status === 'changes_requested') return T.changesBanner(shortDate(decision.decidedAt));
  return T.newVersionBanner;
}

/** Le meuble vu par le client : vue 3D, variantes à comparer (EF-02), verdict (EF-11), essai chez soi. */
export function ClientFurniture({ project, variants, selected, onSelect, onAnswer, onComment }: ClientFurnitureProps) {
  const unit = usePrefsStore((state) => state.unit);
  const { version } = selected;
  const verdict = projectVerdict(version.dimensions, project.project.space, project.project.door, unit);
  const space = formatSpace(project.project.space, unit);
  const numbers = new Map(variants.map((variant) => [variant.version.id, variant.version.number] as const));
  const state = banner(project, selected);
  const { organization } = project;

  return (
    <div className="sf-scene" style={brandStyle(organization.brand)}>
      <Halos />
      <div className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-4 px-4 pt-4 pb-5 lg:gap-6 lg:px-10 lg:pt-7 lg:pb-10">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <WorkshopMark workshop={organization.name} slug={organization.slug} brand={organization.brand} />
            <span className="flex flex-col gap-px">
              <span className="text-[0.9375rem] font-semibold tracking-tight">{project.organization.name}</span>
              <span className="text-xs text-[var(--sf-muted)]">{T.presents}</span>
            </span>
          </div>
          <span className="text-[0.8125rem] text-[var(--sf-soft)]">{T.accessUntil(longDate(project.guest.expiresAt))}</span>
        </header>

        <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-6">
          <div className="sf-card sf-rise relative h-[46dvh] min-h-72 overflow-hidden rounded-[2rem] lg:h-auto lg:min-h-140 lg:flex-[999_1_35rem] lg:rounded-[2.5rem]">
            <ProductViewer doc={selected.doc} showDimensions autoRotate={false} unit={unit} resetSignal={0} context />
            <span className="sf-glass pointer-events-none absolute top-3.5 left-3.5 rounded-[0.625rem] px-2.5 py-1.5 text-xs font-medium">{T.preview}</span>
            <span className="pointer-events-none absolute right-3.5 bottom-3.5 inline-flex h-9 items-center gap-1.5 rounded-full bg-white/88 px-3 text-[0.8125rem] font-semibold">
              <Ruler size={14} aria-hidden />
              {formatDimensions(version.dimensions, unit)}
            </span>
          </div>

          <main className="sf-glass-strong sf-rise flex flex-col gap-3.5 rounded-[2.125rem] p-4 lg:w-full lg:max-w-117.5 lg:shrink-0 lg:gap-4 lg:rounded-[2.5rem] lg:px-6.5 lg:pt-7.5 lg:pb-6" style={{ animationDelay: '0.2s' }}>
            <span className="sf-glass-dark self-start rounded-full px-3 py-1.5 text-xs font-semibold">{T.version(version.number, shortDate(version.createdAt))}</span>
            <h1 className="sf-title text-[1.75rem] lg:text-[2.875rem]">
              <span>
                {project.project.title}
                <span aria-hidden className="sf-brand-star">
                  *
                </span>
              </span>
            </h1>

            {variants.length > 1 ? (
              <div role="group" aria-label={T.chooseVariant} className="flex flex-wrap gap-2">
                {variants.map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    aria-pressed={variant.id === selected.id}
                    onClick={() => onSelect(variant.id)}
                    className={cn('flex min-w-0 flex-[1_1_9rem] items-center gap-2.5 rounded-[1.375rem] p-2 pr-3 text-left', variant.id === selected.id ? 'bg-white/80 outline-2 -outline-offset-2 outline-[var(--sf-ink)]' : 'bg-white/45')}
                  >
                    <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/70">
                      <VersionThumb versionId={variant.version.id} doc={variant.doc} className="size-full object-contain" />
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-xs text-[var(--sf-muted)]">{T.variant('')}</span>
                      <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{variant.label}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-sm text-[var(--sf-soft)]">{T.variant(selected.label)}</span>
            )}

            {verdict ? (
              <div role="status" className="sf-card flex flex-col gap-1.5 rounded-[1.25rem] px-3.5 py-3">
                <VerdictPill verdict={verdict} withMargin className="self-start" />
                <span className="text-sm leading-snug text-[var(--sf-soft)]">
                  {space ? `${T.inYourSpace(space)} ` : ''}
                  {verdict.detail}
                </span>
              </div>
            ) : null}

            {state ? (
              <p role="status" className="rounded-[1.125rem] bg-white/70 px-3.5 py-2.5 text-sm leading-snug font-medium">
                {state}
              </p>
            ) : null}

            <GuestRenders projectId={project.project.id} versionId={version.id} title={project.project.title} />

            <div className="flex flex-col gap-2.5">
              <h2 className="text-base font-semibold tracking-tight">{T.commentsTitle}</h2>
              <CommentThread
                comments={project.comments}
                viewer="guest"
                versionNumber={(versionId) => numbers.get(versionId)}
                texts={{ empty: T.noComments, placeholder: T.write, send: T.send, you: T.you, onVersion: T.onVersion }}
                onSend={onComment}
              />
            </div>

            <div className="mt-auto flex flex-col gap-2 pt-2">
              <Link to={arPath(selected.doc, project.organization.name)} className="sf-glass inline-flex min-h-13 items-center justify-center gap-2.5 rounded-full px-4 text-[0.9375rem] font-medium">
                <ScanLine size={19} aria-hidden />
                {T.seeAtHome}
              </Link>
              <p className="text-center text-xs text-[var(--sf-muted)]">{T.seeAtHomeHint}</p>
              {awaitsDecision(project) ? (
                <button type="button" onClick={onAnswer} className="sf-brand-solid relative inline-flex min-h-14 items-center justify-center overflow-hidden rounded-full px-6 text-base font-medium">
                  <span aria-hidden className="sf-sheen" />
                  {T.answer}
                </button>
              ) : null}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
