import type { LucideIcon } from 'lucide-react';
import { ButtonLink } from '@/ui';

interface UpcomingPageProps {
  icon: LucideIcon;
  phase: string;
  title: string;
  description: string;
  points: readonly string[];
}

/** Écran d'attente d'un module dont le développement est planifié dans une phase ultérieure. */
export function UpcomingPage({ icon: Icon, phase, title, description, points }: UpcomingPageProps) {
  return (
    <div className="mx-auto max-w-xl px-6 py-16 sm:py-24">
      <span className="grid size-14 place-items-center rounded-2xl bg-brand-soft text-brand">
        <Icon size={26} aria-hidden />
      </span>
      <p className="mt-6 text-sm font-semibold text-accent">{phase}</p>
      <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-balance">{title}</h1>
      <p className="mt-3 text-ink-soft text-pretty">{description}</p>
      <ul className="mt-6 flex flex-col gap-2.5 border-l-2 border-line pl-4 text-sm text-ink-soft">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <ButtonLink to="/" variant="secondary" className="mt-8">
        Parcourir le catalogue
      </ButtonLink>
    </div>
  );
}
