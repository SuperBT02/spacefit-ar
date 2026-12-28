import { zipSync } from 'fflate';
import { Check, Download, Images, Layers, ScanLine, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatDimensions } from '@spacefit/core/units';
import { blobToImage, canvasToBlob, drawWatermark } from '@/features/capture/compose';
import { cn } from '@/lib/cn';
import { deletePhoto, listPhotos, type StoredPhoto } from '@/lib/persistence/gallery';
import { usePrefsStore } from '@/stores/prefsStore';
import { Button, ButtonLink, Chip } from '@/ui';

type ImageFormat = 'image/jpeg' | 'image/png';
const EXTENSIONS: Record<ImageFormat, string> = { 'image/jpeg': 'jpg', 'image/png': 'png' };
const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Galerie des essais : comparaison, filigrane, export à l'unité ou en pack. */
export function GalleryPage() {
  const unit = usePrefsStore((state) => state.unit);
  const [photos, setPhotos] = useState<StoredPhoto[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [watermark, setWatermark] = useState(true);
  const [format, setFormat] = useState<ImageFormat>('image/jpeg');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listPhotos().then(
      (list) => !cancelled && setPhotos(list),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const subjects = useMemo(() => [...new Set((photos ?? []).map((photo) => photo.subjectName))], [photos]);
  const visible = useMemo(() => (photos ?? []).filter((photo) => filter === null || photo.subjectName === filter), [photos, filter]);
  const compared = selected.map((id) => photos?.find((photo) => photo.id === id)).filter((photo): photo is StoredPhoto => !!photo);

  // Deux photos au plus : en choisir une troisième remplace la plus ancienne.
  const toggle = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(-2)));

  /** Image finale d'une photo : l'original, plus le filigrane si demandé. */
  const render = async (photo: StoredPhoto): Promise<Blob> => {
    const canvas = document.createElement('canvas');
    canvas.width = photo.width;
    canvas.height = photo.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D indisponible.');
    const image = await blobToImage(photo.blob);
    context.drawImage(image, 0, 0);
    image.close();
    if (watermark) drawWatermark(context, canvas.width, canvas.height, { name: photo.subjectName, size: photo.subjectSize, unit });
    return canvasToBlob(canvas, format, 0.92);
  };

  const fileName = (photo: StoredPhoto, index = 0) =>
    `spacefit-${slug(photo.subjectName)}-${slug(photo.label)}${index ? `-${index}` : ''}.${EXTENSIONS[format]}`;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      console.error('Export impossible :', error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const exportOne = (photo: StoredPhoto) => run(async () => download(await render(photo), fileName(photo)));

  const exportPack = () =>
    run(async () => {
      const files: Record<string, Uint8Array> = {};
      const names = new Map<string, number>();
      for (const photo of visible) {
        // Deux photos du même point de vue ne doivent pas s'écraser dans l'archive.
        const base = fileName(photo);
        const count = names.get(base) ?? 0;
        names.set(base, count + 1);
        files[count ? fileName(photo, count + 1) : base] = new Uint8Array(await (await render(photo)).arrayBuffer());
      }
      // Les images sont déjà compressées : on les stocke telles quelles (niveau 0).
      const archive = zipSync(files, { level: 0 });
      download(new Blob([archive as BlobPart], { type: 'application/zip' }), `spacefit-galerie-${new Date().toISOString().slice(0, 10)}.zip`);
    });

  const remove = async (id: string) => {
    await deletePhoto(id);
    setPhotos((current) => current?.filter((photo) => photo.id !== id) ?? null);
    setSelected((current) => current.filter((item) => item !== id));
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-10 sm:px-6 lg:px-8 lg:pt-10">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-sm font-semibold text-brand">Galerie</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {photos && photos.length > 0
              ? `${photos.length} ${photos.length > 1 ? 'photos' : 'photo'} · ${subjects.length} ${subjects.length > 1 ? 'objets essayés' : 'objet essayé'}`
              : 'Vos essais en photo'}
          </h1>
        </div>
        {visible.length > 0 && (
          <Button onClick={exportPack} disabled={busy}>
            <Download size={18} aria-hidden />
            {busy ? 'Préparation…' : `Exporter le pack (${visible.length})`}
          </Button>
        )}
      </header>

      {failed && (
        <p className="mb-5 rounded-card border border-accent/40 bg-accent-soft px-5 py-4 text-sm" role="alert">
          Une opération a échoué (stockage local indisponible ou image illisible). Rechargez la page pour réessayer.
        </p>
      )}

      {photos === null && !failed && <div className="h-72 animate-pulse rounded-card bg-sunken" aria-hidden />}

      {photos?.length === 0 && (
        <div className="rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-16 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-soft text-brand">
            <Images size={26} aria-hidden />
          </span>
          <h2 className="mt-5 text-xl font-semibold">Aucune photo pour l’instant</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm text-ink-soft">
            Essayez un meuble dans votre pièce, puis touchez le déclencheur : la photo de l’objet dans son décor arrive ici.
          </p>
          <ButtonLink to="/ar" className="mt-6">
            <ScanLine size={18} aria-hidden />
            Essayer un meuble
          </ButtonLink>
        </div>
      )}

      {photos && photos.length > 0 && (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="flex gap-2 overflow-x-auto scrollbar-none">
              <Chip selected={filter === null} onClick={() => setFilter(null)}>
                Toutes
              </Chip>
              {subjects.map((name) => (
                <Chip key={name} selected={filter === name} onClick={() => setFilter(filter === name ? null : name)}>
                  {name}
                </Chip>
              ))}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={watermark} onChange={(event) => setWatermark(event.target.checked)} className="size-5 accent-brand" />
                Filigrane (nom et dimensions)
              </label>
              <div className="flex rounded-full bg-sunken p-0.5" role="group" aria-label="Format d’export">
                {(['image/jpeg', 'image/png'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={format === option}
                    onClick={() => setFormat(option)}
                    className={cn(
                      'min-h-9 rounded-full px-3.5 text-xs font-semibold uppercase',
                      format === option ? 'bg-surface text-ink shadow-sm' : 'text-muted',
                    )}
                  >
                    {EXTENSIONS[option] === 'jpg' ? 'JPEG' : 'PNG'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {compared.length > 0 && (
            <section aria-labelledby="compare-title" className="mb-6 rounded-card border border-line bg-surface p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 id="compare-title" className="flex items-center gap-2 text-base font-semibold">
                  <Layers size={17} className="text-brand" aria-hidden />
                  {compared.length === 2 ? 'Comparaison' : 'Photo sélectionnée'}
                  {compared.length === 1 && <span className="text-xs font-normal text-muted">— choisissez-en une seconde pour comparer</span>}
                </h2>
                <button type="button" onClick={() => setSelected([])} aria-label="Fermer la comparaison" className="grid size-10 place-items-center rounded-full hover:bg-sunken">
                  <X size={18} aria-hidden />
                </button>
              </div>
              <div className={cn('grid gap-4', compared.length === 2 && 'md:grid-cols-2')}>
                {compared.map((photo) => (
                  <figure key={photo.id} className="min-w-0">
                    <PhotoImage photo={photo} className="max-h-[60dvh] w-full rounded-2xl bg-sunken object-contain" />
                    <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm">
                        <strong>{photo.subjectName}</strong> · {photo.label}
                        <span className="block text-xs text-muted">{formatDimensions(photo.subjectSize, unit)} (L × P × H)</span>
                      </span>
                      <Button variant="secondary" onClick={() => exportOne(photo)} disabled={busy}>
                        <Download size={16} aria-hidden />
                        Télécharger
                      </Button>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 lg:gap-4">
            {visible.map((photo) => {
              const isSelected = selected.includes(photo.id);
              return (
                <li key={photo.id} className={cn('overflow-hidden rounded-card border bg-surface shadow-card', isSelected ? 'border-brand ring-2 ring-brand' : 'border-line')}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${isSelected ? 'Retirer de' : 'Ajouter à'} la comparaison : ${photo.subjectName}, ${photo.label}`}
                    onClick={() => toggle(photo.id)}
                    className="relative block aspect-4/3 w-full bg-sunken"
                  >
                    <PhotoImage photo={photo} className="size-full object-cover object-[50%_30%]" />
                    <span className="absolute top-2 left-2 rounded-full bg-black/65 px-2.5 py-1 text-[0.6875rem] font-semibold text-white">{photo.label}</span>
                    {isSelected && (
                      <span className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-brand text-white">
                        <Check size={15} strokeWidth={3} aria-hidden />
                      </span>
                    )}
                  </button>
                  <div className="flex items-center gap-1 p-2.5 pl-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{photo.subjectName}</p>
                      <p className="truncate text-xs text-muted">
                        {formatDimensions(photo.subjectSize, unit)} · {dateFormat.format(photo.createdAt)}
                      </p>
                    </div>
                    <button type="button" aria-label="Télécharger cette photo" title="Télécharger" disabled={busy} onClick={() => exportOne(photo)} className="grid size-10 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-sunken">
                      <Download size={17} aria-hidden />
                    </button>
                    <button type="button" aria-label="Supprimer cette photo" title="Supprimer" onClick={() => remove(photo.id)} className="grid size-10 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-accent-soft hover:text-accent">
                      <Trash2 size={17} aria-hidden />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** Affiche le `Blob` d'une photo (URL d'objet créée puis libérée avec le composant). */
function PhotoImage({ photo, className }: { photo: StoredPhoto; className: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(photo.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo.blob]);
  return url ? <img src={url} alt={`${photo.subjectName} — ${photo.label}`} className={className} draggable={false} /> : <div className={className} aria-hidden />;
}
