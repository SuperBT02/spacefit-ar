import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { fetchGuestGuideSeen, markGuestGuideSeen } from './api';
import { GUEST_GUIDE_TEXT as T } from './content';
import { guideSwitchedOff } from './guideStore';
import { useDialogFocus } from './useDialogFocus';

interface GuestGuideProps {
  projectId: string;
}

/**
 * Carte unique du client invité, à sa première ouverture du projet : ce qu'il peut faire, en
 * trois gestes. Elle est retenue avec son invitation, donc elle ne revient pas sur un autre
 * appareil. Sans réponse du serveur, elle ne s'affiche pas.
 */
export function GuestGuide({ projectId }: GuestGuideProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (guideSwitchedOff()) return;
    let cancelled = false;
    void fetchGuestGuideSeen(projectId)
      .then((seen) => !cancelled && setOpen(!seen))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  if (!open) return null;
  const close = (): void => {
    setOpen(false);
    void markGuestGuideSeen(projectId).catch(() => undefined);
  };
  return <GuestCard onClose={close} />;
}

function GuestCard({ onClose }: { onClose: () => void }) {
  const focus = useDialogFocus<HTMLDivElement>();
  const titleId = useId();

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    focus.onKeyDown(event);
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-90 flex items-end justify-center bg-ink/50 p-2.5 md:items-center">
      <div
        ref={focus.ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="sf-rise flex w-full max-w-md flex-col gap-3.5 rounded-[2rem] bg-white/95 px-4.5 pt-5.5 pb-4 text-ink shadow-[0_30px_80px_-30px_rgb(0_0_0/0.6)] outline-none"
      >
        <h2 id={titleId} className="text-[1.625rem] leading-[1.05] font-medium tracking-[-0.04em]">
          {T.title[0]}
          <br />
          {T.title[1]}
        </h2>
        <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
          {T.steps.map((step, index) => (
            <li key={step.title} className="flex items-start gap-3">
              <span aria-hidden className="sf-glass-dark grid size-8 shrink-0 place-items-center rounded-[0.6875rem] text-sm font-semibold">
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[0.9375rem] font-semibold tracking-[-0.015em]">{step.title}</span>
                <span className="text-[0.8125rem] leading-snug text-[var(--sf-soft)]">{step.body}</span>
              </span>
            </li>
          ))}
        </ol>
        <button type="button" onClick={onClose} className="sf-glass-dark min-h-13.5 rounded-full text-[0.9375rem] font-semibold">
          {T.action}
        </button>
      </div>
    </div>
  );
}
