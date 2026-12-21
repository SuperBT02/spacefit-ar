import { Boxes, PencilRuler, Plus, ScanLine, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDimensions } from '@/core/units';
import { deleteCreation, listCreations, type StoredCreation } from '@/lib/persistence/creations';
import { usePrefsStore } from '@/stores/prefsStore';
import { ButtonLink } from '@/ui';

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** « Mes créations » : les meubles sur-mesure enregistrés sur cet appareil. */
export function CreationsPage() {
  const [creations, setCreations] = useState<StoredCreation[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listCreations().then(
      (list) => !cancelled && setCreations(list),
      () => !cancelled && setError(true),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const remove = async (id: string) => {
    await deleteCreation(id);
    setCreations((current) => current?.filter((creation) => creation.doc.id !== id) ?? null);
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-10 sm:px-6 lg:px-8 lg:pt-10">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-sm font-semibold text-brand">Mes créations</p>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Vos meubles sur-mesure</h1>
          <p className="mt-2 max-w-xl text-ink-soft">
            Enregistrés automatiquement sur cet appareil, prêts à être retouchés dans le Studio ou testés chez vous.
          </p>
        </div>
        <ButtonLink to="/studio?nouveau=1">
          <Plus size={18} aria-hidden />
          Nouvelle création
        </ButtonLink>
      </header>

      {error && (
        <p className="rounded-card border border-accent/40 bg-accent-soft px-5 py-4 text-sm" role="alert">
          Le stockage local est indisponible (navigation privée ?). Vos créations ne peuvent pas être lues ni enregistrées.
        </p>
      )}

      {creations === null && !error && (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-hidden>
          {[0, 1, 2].map((key) => (
            <li key={key} className="h-80 animate-pulse rounded-card bg-sunken" />
          ))}
        </ul>
      )}

      {creations?.length === 0 && (
        <div className="rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-16 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-soft text-brand">
            <Boxes size={26} aria-hidden />
          </span>
          <h2 className="mt-5 text-xl font-extrabold">Aucune création pour l’instant</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm text-ink-soft">
            Dessinez une étagère, un caisson ou une table à vos mesures : le Studio l’enregistre ici dès la première pièce.
          </p>
          <ButtonLink to="/studio?nouveau=1" className="mt-6">
            <PencilRuler size={18} aria-hidden />
            Ouvrir le Studio
          </ButtonLink>
        </div>
      )}

      {creations && creations.length > 0 && (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {creations.map((creation) => (
            <CreationCard key={creation.doc.id} creation={creation} onDelete={() => remove(creation.doc.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CreationCard({ creation, onDelete }: { creation: StoredCreation; onDelete: () => void }) {
  const unit = usePrefsStore((state) => state.unit);
  const [confirming, setConfirming] = useState(false);
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const { doc, size, pieceCount, updatedAt } = creation;

  useEffect(() => {
    if (!creation.thumbnail) return;
    const url = URL.createObjectURL(creation.thumbnail);
    setThumbnail(url);
    return () => URL.revokeObjectURL(url);
  }, [creation.thumbnail]);

  return (
    <li className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <div className="aspect-4/3 bg-linear-to-b from-sunken/40 to-sunken">
        {thumbnail ? (
          <img src={thumbnail} alt={`Aperçu 3D de ${doc.name}`} className="size-full object-contain" draggable={false} />
        ) : (
          <div className="grid size-full place-items-center text-muted">
            <Boxes size={32} aria-hidden />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <h2 className="truncate text-lg font-bold tracking-tight">{doc.name}</h2>
          <p className="text-xs text-muted">
            {pieceCount} {pieceCount > 1 ? 'pièces' : 'pièce'} · modifié le {dateFormat.format(updatedAt)}
          </p>
        </div>
        <p className="text-sm font-semibold text-ink-soft">
          {pieceCount > 0 ? formatDimensions(size, unit) : 'Création vide'}
          {pieceCount > 0 && <span className="ml-1.5 font-normal text-muted">L × P × H</span>}
        </p>
        <div className="mt-auto flex items-center gap-2 pt-1">
          <ButtonLink to={`/studio?id=${doc.id}`} variant="secondary" className="flex-1">
            <PencilRuler size={16} aria-hidden />
            Modifier
          </ButtonLink>
          {pieceCount > 0 && (
            <ButtonLink to={`/ar?creation=${doc.id}`} className="flex-1">
              <ScanLine size={16} aria-hidden />
              Tester en AR
            </ButtonLink>
          )}
          {confirming ? (
            <button
              type="button"
              onClick={onDelete}
              onBlur={() => setConfirming(false)}
              autoFocus
              className="min-h-11 rounded-full bg-accent px-4 text-sm font-bold text-white"
            >
              Supprimer ?
            </button>
          ) : (
            <button
              type="button"
              aria-label={`Supprimer ${doc.name}`}
              title="Supprimer"
              onClick={() => setConfirming(true)}
              className="grid size-11 shrink-0 place-items-center rounded-full border border-line text-ink-soft hover:border-accent hover:text-accent"
            >
              <Trash2 size={17} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
