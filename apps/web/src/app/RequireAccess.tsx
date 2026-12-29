import { Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { allows, useAccessStore, type AccessLevel } from '@/stores/accessStore';
import { Halos } from '@/ui';

interface RequireAccessProps {
  need: Exclude<AccessLevel, 'visitor'>;
  children: ReactNode;
}

const TEXT: Record<RequireAccessProps['need'], { title: string; detail: string }> = {
  guest: {
    title: 'L’essai chez vous se fait sur invitation',
    detail: 'L’essai à taille réelle, avec la caméra, est réservé aux clients invités par un atelier. Ouvrez le lien reçu dans votre invitation, ou demandez un devis depuis la vitrine de l’atelier.',
  },
  member: {
    title: 'Un outil réservé aux ateliers',
    detail: 'Le Studio, le sur-mesure, la fiche de débit et la galerie sont les outils de l’artisan. Connectez-vous avec le compte de votre atelier pour y accéder.',
  },
};

/**
 * Répartition des accès de la cible saas (décision du 29/12/2026) : le visiteur sans compte
 * voit les meubles en 3D ; l'essai à taille réelle est pour les clients invités ; les outils
 * de métier pour les artisans. Dans la démo, tout le monde passe.
 */
export function RequireAccess({ need, children }: RequireAccessProps) {
  const level = useAccessStore((state) => state.level);
  const ready = useAccessStore((state) => state.ready);
  if (allows(level, need)) return children;
  if (!ready) return <div className="fixed inset-0 bg-canvas" role="status" aria-label="Chargement" />;
  return (
    <div className="sf-scene grid min-h-dvh place-items-center p-6">
      <Halos />
      <main className="sf-glass-strong flex w-full max-w-md flex-col gap-4 rounded-[2.125rem] p-6">
        <span aria-hidden className="sf-glass-dark grid size-14 place-items-center rounded-3xl">
          <Lock size={22} />
        </span>
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-tight">{TEXT[need].title}</h1>
        <p className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">{TEXT[need].detail}</p>
        <div className="flex flex-wrap gap-2.5 pt-1">
          {need === 'member' ? (
            <Link to="/connexion" className="sf-glass-dark inline-flex min-h-13 items-center rounded-full px-6 text-[0.9375rem] font-medium">
              Connexion de l’atelier
            </Link>
          ) : null}
          <Link to="/" className="sf-glass inline-flex min-h-13 items-center rounded-full px-6 text-[0.9375rem] font-medium">
            Voir les meubles en 3D
          </Link>
        </div>
      </main>
    </div>
  );
}
