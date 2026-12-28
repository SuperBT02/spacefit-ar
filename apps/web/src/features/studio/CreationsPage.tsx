import { Boxes, Download, PencilRuler, Plus, ScanLine, Scissors, Share2, ShieldCheck, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SceneDocument } from '@spacefit/core/scene';
import { formatDimensions } from '@spacefit/core/units';
import { downloadBlob, slugify } from '@/lib/download';
import {
  deleteCreation,
  exportCreationFile,
  getPersistenceStatus,
  importCreationFile,
  InvalidCreationFileError,
  listCreations,
  requestPersistentStorage,
  type PersistenceStatus,
  type StoredCreation,
} from '@/lib/persistence/creations';
import { usePrefsStore } from '@/stores/prefsStore';
import { ButtonLink } from '@/ui';
import { ShareDialog } from './components/ShareDialog';

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** « Mes créations » : les meubles sur-mesure enregistrés sur cet appareil. */
export function CreationsPage() {
  const [creations, setCreations] = useState<StoredCreation[] | null>(null);
  const [error, setError] = useState(false);
  const [persistence, setPersistence] = useState<PersistenceStatus>('unknown');
  const [importMessage, setImportMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [shared, setShared] = useState<SceneDocument | null>(null);

  useEffect(() => {
    let cancelled = false;
    listCreations().then(
      (list) => !cancelled && setCreations(list),
      () => !cancelled && setError(true),
    );
    getPersistenceStatus().then((status) => !cancelled && setPersistence(status));
    return () => {
      cancelled = true;
    };
  }, []);

  const remove = async (id: string) => {
    await deleteCreation(id);
    setCreations((current) => current?.filter((creation) => creation.doc.id !== id) ?? null);
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const imported = await importCreationFile(file);
      setCreations((current) => [imported, ...(current ?? []).filter((creation) => creation.doc.id !== imported.doc.id)]);
      setImportMessage({ ok: true, text: `« ${imported.doc.name} » a été importée.` });
    } catch (cause) {
      setImportMessage({
        ok: false,
        text: cause instanceof InvalidCreationFileError ? cause.message : 'L’import a échoué : le fichier est illisible.',
      });
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-10 sm:px-6 lg:px-8 lg:pt-10">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-sm font-semibold text-brand">Mes créations</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Vos meubles sur-mesure</h1>
          <p className="mt-2 max-w-xl text-ink-soft">
            Enregistrés automatiquement sur cet appareil, prêts à être retouchés dans le Studio ou testés chez vous.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            aria-label="Fichier de création à importer"
            onChange={(event) => importFile(event.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line-strong bg-surface px-5 text-sm font-semibold hover:bg-sunken/60"
          >
            <Upload size={17} aria-hidden />
            Importer un fichier
          </button>
          <ButtonLink to="/studio?nouveau=1">
            <Plus size={18} aria-hidden />
            Nouvelle création
          </ButtonLink>
        </div>
      </header>

      {/* Où vivent les créations, et comment ne pas les perdre. */}
      <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-sunken/70 px-4 py-3 text-sm">
        {persistence === 'persistent' ? (
          <ShieldCheck size={18} className="shrink-0 text-brand" aria-hidden />
        ) : (
          <TriangleAlert size={18} className="shrink-0 text-accent" aria-hidden />
        )}
        <p className="min-w-0 flex-1 text-ink-soft">
          Vos créations sont enregistrées <strong className="text-ink">dans ce navigateur uniquement</strong>, sans compte ni
          serveur.{' '}
          {persistence === 'persistent'
            ? 'Le navigateur a accepté de les conserver. Exportez-les en fichier pour les garder ou les ouvrir sur un autre appareil.'
            : 'Effacer les données du site les supprime : exportez en fichier celles qui comptent.'}
        </p>
        {persistence === 'best-effort' && (
          <button
            type="button"
            onClick={() => requestPersistentStorage().then(setPersistence)}
            className="min-h-11 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold"
          >
            Protéger le stockage
          </button>
        )}
      </div>

      {importMessage && (
        <p
          className={importMessage.ok ? 'mb-5 rounded-card bg-brand-soft px-5 py-3 text-sm font-semibold' : 'mb-5 rounded-card bg-accent-soft px-5 py-3 text-sm font-semibold text-accent'}
          role={importMessage.ok ? 'status' : 'alert'}
        >
          {importMessage.text}
        </p>
      )}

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
          <h2 className="mt-5 text-xl font-semibold">Aucune création pour l’instant</h2>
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
            <CreationCard key={creation.doc.id} creation={creation} onDelete={() => remove(creation.doc.id)} onShare={() => setShared(creation.doc)} />
          ))}
        </ul>
      )}
      <ShareDialog doc={shared} onClose={() => setShared(null)} />
    </div>
  );
}

const ICON_ACTION = 'grid size-11 shrink-0 place-items-center rounded-full border border-line text-ink-soft hover:border-line-strong hover:text-ink';

function CreationCard({ creation, onDelete, onShare }: { creation: StoredCreation; onDelete: () => void; onShare: () => void }) {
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
          <h2 className="truncate text-lg font-semibold tracking-tight">{doc.name}</h2>
          <p className="text-xs text-muted">
            {pieceCount} {pieceCount > 1 ? 'pièces' : 'pièce'} · modifié le {dateFormat.format(updatedAt)}
          </p>
        </div>
        <p className="text-sm font-semibold text-ink-soft">
          {pieceCount > 0 ? formatDimensions(size, unit) : 'Création vide'}
          {pieceCount > 0 && <span className="ml-1.5 font-normal text-muted">L × P × H</span>}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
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
          {pieceCount > 0 && (
            <>
              <ButtonLink to={`/debit?creation=${doc.id}`} variant="secondary" aria-label={`Fiche de débit de ${doc.name}`} title="Fiche de débit" className="size-11 !min-h-11 !px-0">
                <Scissors size={17} aria-hidden />
              </ButtonLink>
              <button type="button" aria-label={`Partager ${doc.name}`} title="Partager par lien ou QR code" onClick={onShare} className={ICON_ACTION}>
                <Share2 size={17} aria-hidden />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label={`Exporter ${doc.name} en fichier`}
            title="Exporter en fichier"
            onClick={() => downloadBlob(exportCreationFile(doc), `${slugify(doc.name, 'creation')}.spacefit.json`)}
            className={ICON_ACTION}
          >
            <Download size={17} aria-hidden />
          </button>
          {confirming ? (
            <button
              type="button"
              onClick={onDelete}
              onBlur={() => setConfirming(false)}
              autoFocus
              className="min-h-11 rounded-full bg-accent px-4 text-sm font-semibold text-white"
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
