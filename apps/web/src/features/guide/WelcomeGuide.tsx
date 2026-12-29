import { ChevronRight, FileUp, FolderKanban, PencilRuler, ScanLine, SlidersHorizontal, Store, type LucideIcon } from 'lucide-react';
import { useId, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { WELCOME_ENTRIES, WELCOME_TEXT as T } from './content';
import type { GuidedPage } from './pages';
import { useDialogFocus, useRestoreFocus } from './useDialogFocus';

interface WelcomeGuideProps {
  /** Une page est choisie : l'accueil ne reviendra pas, et la page ouverte montrera son guide. */
  onChoose: () => void;
  /** « Passer le guide » : plus rien ne s'affiche, sur aucune page. */
  onSkip: () => void;
}

const ICONS: Partial<Record<GuidedPage, LucideIcon>> = {
  projects: FolderKanban,
  configurator: SlidersHorizontal,
  studio: PencilRuler,
  import: FileUp,
  ar: ScanLine,
  showcase: Store,
};

/**
 * Accueil de la première connexion : ce que l'atelier permet, une ligne par page. Choisir une
 * page y conduit ; elle montre alors ce qu'elle contient. Plein écran sur téléphone, carte
 * centrée sur ordinateur.
 */
export function WelcomeGuide({ onChoose, onSkip }: WelcomeGuideProps) {
  useRestoreFocus();
  const focus = useDialogFocus<HTMLDivElement>();
  const titleId = useId();
  const introId = useId();

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    focus.onKeyDown(event);
    if (event.key === 'Escape') {
      event.preventDefault();
      onSkip();
    }
  };

  return (
    <div className="fixed inset-0 z-90 flex overflow-y-auto bg-ink/50 lg:items-center lg:justify-center lg:p-8">
      <div
        ref={focus.ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={introId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="sf-rise flex min-h-full w-full flex-col gap-4 bg-[var(--sf-ground)] px-4.5 pt-4.5 pb-5.5 text-ink outline-none lg:min-h-0 lg:max-w-250 lg:flex-row lg:gap-9 lg:rounded-[2.25rem] lg:p-9 lg:shadow-[0_30px_80px_-30px_rgb(0_0_0/0.6)]"
      >
        <div className="flex flex-col gap-3.5 lg:w-80 lg:shrink-0 lg:gap-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[0.78rem] font-semibold tracking-[0.02em] text-[var(--sf-signal)] uppercase">{T.eyebrow}</p>
            <button type="button" onClick={onSkip} className="sf-card min-h-11.5 rounded-[0.9375rem] px-4 text-[0.8125rem] font-semibold lg:hidden">
              {T.skip}
            </button>
          </div>
          <h2 id={titleId} className="text-[2.125rem] leading-[1.02] font-medium tracking-[-0.045em] lg:text-[2.875rem] lg:leading-none">
            {T.title[0]} {T.title[1]}
            <span aria-hidden className="sf-star">
              *
            </span>
          </h2>
          <p id={introId} className="text-sm leading-normal text-[var(--sf-soft)] lg:text-[0.9375rem]">
            {T.intro}
          </p>
          <div className="hidden flex-1 lg:block" />
          <div className="hidden flex-col gap-3 lg:flex">
            <StartLink onChoose={onChoose} />
            <button type="button" onClick={onSkip} className="min-h-11.5 rounded-full border border-ink/15 text-[0.9375rem] font-semibold transition-colors hover:bg-ink/5">
              {T.skip}
            </button>
            <p className="text-[0.78rem] leading-snug text-[var(--sf-muted)]">
              {T.keyboard} {T.note}
            </p>
          </div>
        </div>

        <nav aria-label={T.pagesLabel} className="lg:flex-1">
          <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 lg:grid-cols-2 lg:gap-3">
            {WELCOME_ENTRIES.map((entry) => {
              const Icon = ICONS[entry.page] ?? FolderKanban;
              return (
                <li key={entry.page}>
                  <Link
                    to={entry.to}
                    onClick={onChoose}
                    className="sf-card flex h-full items-center gap-3 rounded-[1.375rem] py-2 pr-3 pl-2 transition-colors hover:bg-white/80 lg:flex-col lg:items-start lg:gap-2.5 lg:rounded-3xl lg:bg-white lg:p-4"
                  >
                    <span aria-hidden className="sf-glass-dark grid size-11.5 shrink-0 place-items-center rounded-[0.9375rem]">
                      <Icon size={20} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5 lg:flex-none lg:gap-1.5">
                      <span className="text-[0.9375rem] font-semibold tracking-[-0.015em] lg:text-base">{entry.title}</span>
                      <span className="text-[0.78rem] leading-snug text-[var(--sf-soft)] lg:text-[0.8125rem]">{entry.detail}</span>
                    </span>
                    <ChevronRight size={18} aria-hidden className="shrink-0 lg:hidden" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex flex-col gap-3 lg:hidden">
          <StartLink onChoose={onChoose} />
          <p className="text-center text-[0.78rem] leading-snug text-[var(--sf-muted)]">{T.note}</p>
        </div>
      </div>
    </div>
  );
}

function StartLink({ onChoose }: { onChoose: () => void }) {
  return (
    <Link to="/projets" onClick={onChoose} className="sf-glass-dark flex min-h-13.5 items-center justify-center rounded-full text-[0.9375rem] font-semibold">
      {T.start}
    </Link>
  );
}
