import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet } from 'react-router';
import { useSessionStore } from '@/features/account/sessionStore';
import { Halos } from '@/ui';
import { ADMIN_TEXT as T } from './messages';
import { SecondFactor } from './SecondFactor';

/**
 * Porte de l'espace admin. Elle ne protège rien à elle seule : chaque donnée vient d'une
 * fonction de la base qui refuse tout compte non inscrit ou sans deuxième preuve récente.
 * Ici, on choisit seulement quoi montrer : la page introuvable, la saisie du code, ou l'espace.
 */
export function AdminGate() {
  const status = useSessionStore((state) => state.status);
  const admin = useSessionStore((state) => state.admin);
  const refresh = useSessionStore((state) => state.refresh);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (status !== 'signed-in') return;
    let cancelled = false;
    refresh()
      .catch(() => undefined)
      .finally(() => !cancelled && setChecked(true));
    return () => {
      cancelled = true;
    };
  }, [status, refresh]);

  if (status === 'signed-out') return <Navigate to="/connexion" replace />;
  if (status === 'loading' || !checked) return <div className="fixed inset-0 bg-canvas" role="status" aria-label={T.loading} />;
  if (admin === 'needs_second_factor') return <SecondFactor />;
  if (admin === 'ok') return <Outlet />;
  // Même page que pour une adresse inconnue : l'existence de l'espace admin n'est pas révélée.
  return (
    <div className="sf-scene grid min-h-dvh place-items-center p-6">
      <Halos />
      <main className="flex flex-col items-center gap-4 text-center">
        <h1 className="sf-title text-[2rem]">
          <span>{T.notFoundTitle}</span>
        </h1>
        <Link to="/" className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
          {T.notFoundBack}
        </Link>
      </main>
    </div>
  );
}
