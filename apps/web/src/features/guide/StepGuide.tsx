import { X } from 'lucide-react';
import { useId, useLayoutEffect, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';
import { Halos } from '@/ui';
import { GUIDE_TEXT as T, type GuideStep, type PageGuide } from './content';
import { placeCard, type Box, type Size } from './placement';
import { useDialogFocus, useRestoreFocus } from './useDialogFocus';
import { useGuideTarget } from './useGuideTarget';

interface StepGuideProps {
  guide: PageGuide;
  /**
   * `overlay` : par-dessus la page, qui reste visible et dont un élément est entouré.
   * `screen` : à la place de la page, tant qu'elle ne doit pas encore s'ouvrir (essai à la caméra).
   */
  variant?: 'overlay' | 'screen';
  /** Guide lu jusqu'au bout, ou ignoré : il ne reviendra pas. */
  onDone: () => void;
  /** « Ne plus afficher le guide », sur aucune page. */
  onStopAll: () => void;
}

/** Marge du cadre autour de l'élément montré. */
const RING = 6;
const GHOST = 'min-h-12 flex-1 rounded-full border border-ink/15 px-4 text-[0.9375rem] font-semibold transition-colors hover:bg-ink/5';

/**
 * Guide d'une page : quelques étapes courtes, chacune dans une carte posée près de ce qu'elle
 * montre. Rien n'est obligatoire : « Ignorer », la croix et Échap ferment le guide de la page.
 * Les flèches du clavier changent d'étape. La page dessous ne reçoit aucun clic entre-temps.
 */
export function StepGuide({ guide, variant = 'overlay', onDone, onStopAll }: StepGuideProps) {
  const [index, setIndex] = useState(0);
  useRestoreFocus();
  const step = guide.steps[index] ?? guide.steps[0];
  const total = guide.steps.length;
  const last = index >= total - 1;

  const card = (
    <StepCard
      // Une carte neuve par étape : elle cherche son élément et reprend le focus.
      key={index}
      guide={guide}
      step={step}
      index={index}
      screen={variant === 'screen'}
      onPrevious={index > 0 ? () => setIndex(index - 1) : null}
      onNext={last ? onDone : () => setIndex(index + 1)}
      onDone={onDone}
      onStopAll={onStopAll}
    />
  );

  if (variant === 'screen') {
    return (
      <div className="sf-scene fixed inset-0 z-90 grid place-items-end md:place-items-center">
        <Halos />
        {card}
      </div>
    );
  }
  return card;
}

interface StepCardProps {
  guide: PageGuide;
  step: GuideStep;
  index: number;
  screen: boolean;
  onPrevious: (() => void) | null;
  onNext: () => void;
  onDone: () => void;
  onStopAll: () => void;
}

function StepCard({ guide, step, index, screen, onPrevious, onNext, onDone, onStopAll }: StepCardProps) {
  const total = guide.steps.length;
  const last = index >= total - 1;
  // La première étape laisse la page se poser ; les suivantes s'enchaînent sans attendre.
  const target = useGuideTarget(screen ? undefined : step.target, index === 0 && !screen ? undefined : 0);
  const focus = useDialogFocus<HTMLDivElement>(screen || target.ready);
  const titleId = useId();
  const bodyId = useId();
  const [size, setSize] = useState<Size>({ width: 400, height: 320 });
  const [viewport, setViewport] = useState<Size>(() => ({ width: window.innerWidth, height: window.innerHeight }));

  useLayoutEffect(() => {
    const measure = (): void => {
      const box = focus.ref.current;
      if (box) setSize((current) => (current.width === box.offsetWidth && current.height === box.offsetHeight ? current : { width: box.offsetWidth, height: box.offsetHeight }));
      setViewport((current) => (current.width === window.innerWidth && current.height === window.innerHeight ? current : { width: window.innerWidth, height: window.innerHeight }));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [focus.ref, target.ready]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    focus.onKeyDown(event);
    if (event.key === 'Escape') {
      event.preventDefault();
      onDone();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      onNext();
    } else if (event.key === 'ArrowLeft' && onPrevious) {
      event.preventDefault();
      onPrevious();
    }
  };

  const dialog = (style: CSSProperties | undefined, className: string) => (
    <div
      ref={focus.ref}
      role="dialog"
      aria-modal="true"
      aria-label={T.dialogLabel(guide.label)}
      aria-describedby={`${titleId} ${bodyId}`}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={style}
      className={cn('sf-rise flex flex-col gap-3 bg-white/95 p-5 text-ink shadow-[0_30px_80px_-30px_rgb(0_0_0/0.6)] outline-none md:w-100 md:rounded-[1.875rem] md:p-5.5', className)}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[0.78rem] font-semibold tracking-[0.02em] text-[var(--sf-signal)] uppercase">
          <span aria-hidden>{T.progress(guide.label, index + 1, total)}</span>
          <span className="sr-only">{T.progressSpoken(index + 1, total)}</span>
        </p>
        <button type="button" onClick={onDone} aria-label={T.close} title={T.close} className="grid size-11 shrink-0 place-items-center rounded-[0.875rem] bg-ink/6 transition-colors hover:bg-ink/12">
          <X size={18} aria-hidden />
        </button>
      </div>
      <h2 id={titleId} className="text-[1.625rem] leading-[1.05] font-medium tracking-[-0.04em] md:text-[1.75rem]">
        {step.title}
      </h2>
      <p id={bodyId} className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">
        {step.body}
      </p>
      <div aria-hidden className="flex gap-1.5 py-0.5">
        {guide.steps.map((item, position) => (
          <span key={item.title} className={cn('h-1.5 rounded-full', position === index ? 'w-5.5 bg-ink' : 'w-1.5 bg-ink/25')} />
        ))}
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onDone} className={GHOST}>
          {T.skip}
        </button>
        {onPrevious ? (
          <button type="button" onClick={onPrevious} className={GHOST}>
            {T.previous}
          </button>
        ) : null}
        <button type="button" onClick={onNext} className="sf-glass-dark min-h-12 flex-[1.3] rounded-full px-4 text-[0.9375rem] font-semibold">
          {last ? T.finish : T.next}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p aria-hidden className="hidden items-center gap-1.5 text-[0.78rem] text-[var(--sf-muted)] md:flex">
          <Key>{T.keys.escape}</Key>
          {T.keys.skip}
          <Key>←</Key>
          <Key>→</Key>
          {T.keys.steps}
        </p>
        <button type="button" onClick={onStopAll} className="min-h-11 text-[0.8125rem] font-medium text-[var(--sf-soft)] underline underline-offset-[3px] max-md:mx-auto">
          <span className="md:hidden">{T.stopAllEverywhere}</span>
          <span className="max-md:hidden">{T.stopAll}</span>
        </button>
      </div>
    </div>
  );

  if (screen) return dialog(undefined, 'm-2.5 w-[calc(100%-1.25rem)] rounded-[2rem] md:m-0');

  // Avant que la page soit prête : rien à la première étape, le voile seul entre deux étapes.
  if (!target.ready) return index === 0 ? null : <div aria-hidden className="fixed inset-0 z-90 bg-ink/50" />;

  const placement = placeCard(target.box, viewport, size);
  return (
    <div className="fixed inset-0 z-90">
      {target.box ? <Spotlight box={target.box} /> : <div aria-hidden className="absolute inset-0 bg-ink/50" />}
      {placement.mode === 'sheet'
        ? dialog(undefined, cn('absolute inset-x-2.5 rounded-[2rem]', placement.edge === 'bottom' ? 'bottom-2.5' : 'top-2.5'))
        : dialog({ left: placement.left, top: placement.top }, 'absolute')}
    </div>
  );
}

/** Cadre orange autour de l'élément montré ; son ombre portée assombrit tout le reste de l'écran. */
function Spotlight({ box }: { box: Box }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute rounded-[1.375rem] shadow-[0_0_0_200vmax_rgb(14_14_14/0.5)] outline-3 outline-[var(--sf-star)] transition-[left,top,width,height] duration-200"
      style={{ left: box.left - RING, top: box.top - RING, width: box.width + RING * 2, height: box.height + RING * 2 }}
    />
  );
}

function Key({ children }: { children: string }) {
  return <kbd className="inline-flex h-6 min-w-6.5 items-center justify-center rounded-[0.4375rem] border border-ink/20 px-1.5 font-[inherit] text-xs font-semibold text-ink">{children}</kbd>;
}
