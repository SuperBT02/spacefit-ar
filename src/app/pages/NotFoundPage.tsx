import { ButtonLink } from '@/ui';

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-md px-6 py-24 text-center">
      <p className="text-sm font-semibold text-accent">Erreur 404</p>
      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">Cette page n’existe pas</h1>
      <p className="mt-2 text-ink-soft">L’adresse est peut-être incomplète.</p>
      <ButtonLink to="/" className="mt-6">
        Retour au catalogue
      </ButtonLink>
    </div>
  );
}
