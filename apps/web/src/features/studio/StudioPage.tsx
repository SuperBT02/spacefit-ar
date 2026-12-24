import { Boxes, Check, Layers, LoaderCircle, Plus, ScanLine, Scissors, Share2, SlidersHorizontal, Wrench, type LucideIcon } from 'lucide-react';
import { produce } from 'immer';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { centerGroupPivots } from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import type { BlueprintView as View } from '@spacefit/core/geometry';
import { countPrimitives, createDocumentId, InvalidShareLinkError, packDocument, unpackDocument, type SceneDocument } from '@spacefit/core/scene';
import { formatDimensions } from '@spacefit/core/units';
import { findFinish, findProduct } from '@/features/catalog/data/products';
import { cn } from '@/lib/cn';
import {
  getCreation,
  getLastOpenedCreationId,
  rememberLastOpenedCreation,
  requestPersistentStorage,
  saveCreation,
} from '@/lib/persistence/creations';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { usePrefsStore } from '@/stores/prefsStore';
import { BlueprintView } from './components/BlueprintView';
import { AddPanel } from './components/panels/AddPanel';
import { ShareDialog } from './components/ShareDialog';
import { InspectorPanel } from './components/panels/InspectorPanel';
import { LayersPanel } from './components/panels/LayersPanel';
import { ToolsPanel } from './components/panels/ToolsPanel';
import { Toolbar } from './components/Toolbar';
import { Viewport3D } from './components/Viewport3D';
import { useStudioShortcuts } from './hooks/useStudioShortcuts';
import { createEmptyDocument, useStudioStore } from './store/studioStore';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
type PanelId = 'add' | 'layers' | 'properties' | 'tools';

const PANELS: ReadonlyArray<{ id: PanelId; label: string; icon: LucideIcon }> = [
  { id: 'add', label: 'Ajouter', icon: Plus },
  { id: 'layers', label: 'Calques', icon: Layers },
  { id: 'properties', label: 'Propriétés', icon: SlidersHorizontal },
  { id: 'tools', label: 'Outils', icon: Wrench },
];

const SPLIT_VIEWS: ReadonlyArray<{ id: View; label: string }> = [
  { id: 'top', label: 'Dessus' },
  { id: 'front', label: 'Face' },
  { id: 'side', label: 'Profil' },
];

/** Charge le document demandé par l'URL : création existante, meuble du catalogue, ou vide. */
async function resolveDocument(params: URLSearchParams): Promise<SceneDocument> {
  const shared = params.get('doc');
  if (shared) {
    // Création reçue par lien : elle devient une création de cet appareil, enregistrée
    // aussitôt (un rechargement de la page la retrouve par son identifiant).
    const doc = unpackDocument(shared);
    const thumbnail = await import('@/three/thumbnails').then(({ renderDocumentImage }) => renderDocumentImage(doc)).catch(() => null);
    await saveCreation({ doc, size: computeExactBounds(doc).size, pieceCount: countPrimitives(doc), thumbnail, updatedAt: Date.now() }).catch(() => undefined);
    return doc;
  }
  const id = params.get('id');
  if (id) {
    const stored = await getCreation(id);
    if (stored) return stored.doc;
  }
  const product = findProduct(params.get('base') ?? undefined);
  if (product) {
    const source = product.build(findFinish(product, params.get('finition')).materials);
    const now = Date.now();
    const copy: SceneDocument = {
      ...source,
      id: createDocumentId(),
      name: `${product.name} sur-mesure`,
      meta: { source: 'studio', productId: product.id, createdAt: now, updatedAt: now },
    };
    // Les calques du catalogue ont leur pivot à l'origine : on le ramène au centre de chacun.
    return produce(copy, (draft) => centerGroupPivots()(draft as SceneDocument));
  }
  if (!params.has('nouveau')) {
    const last = getLastOpenedCreationId();
    const stored = last ? await getCreation(last) : undefined;
    if (stored) return stored.doc;
  }
  return createEmptyDocument();
}

export function StudioPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [sharing, setSharing] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const doc = useStudioStore((state) => state.doc);
  const revision = useStudioStore((state) => state.revision);
  const view = useStudioStore((state) => state.view);
  const splitView = useStudioStore((state) => state.splitView);
  const unit = usePrefsStore((state) => state.unit);
  const wide = useMediaQuery('(min-width: 1024px)');
  const veryWide = useMediaQuery('(min-width: 1280px)');
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [mobilePanel, setMobilePanel] = useState<PanelId>('add');
  const [sidePanel, setSidePanel] = useState<'properties' | 'tools'>('properties');
  const selectionCount = useStudioStore((state) => state.selection.length);

  useStudioShortcuts();

  /* ── Chargement ─────────────────────────────────────────────────────────────────── */

  const requested = `${params.get('id') ?? ''}|${params.get('base') ?? ''}|${params.get('finition') ?? ''}|${params.has('nouveau')}|${params.get('doc') ?? ''}`;
  const hasLoaded = useRef(false);
  /** Vrai pendant un chargement : l'URL ne doit pas être réécrite avant qu'il aboutisse. */
  const busy = useRef(false);
  useEffect(() => {
    if (hasLoaded.current) {
      // L'URL désigne déjà le document ouvert (après un chargement ou le choix d'un modèle),
      // ou ne demande rien de précis (clic sur l'onglet Studio) : on garde l'atelier en l'état.
      const openId = useStudioStore.getState().doc.id;
      const explicit = params.get('id') || params.get('base') || params.has('nouveau') || params.has('doc');
      if (params.get('id') === openId || !explicit) return;
    }
    let cancelled = false;
    busy.current = true;
    setLoading(true);
    resolveDocument(params)
      .catch((error: unknown) => {
        console.error('Chargement de la création impossible :', error);
        if (error instanceof InvalidShareLinkError && !cancelled) setLinkError(true);
        return createEmptyDocument();
      })
      .then((loaded) => {
        if (cancelled) return;
        useStudioStore.getState().loadDocument(loaded);
        hasLoaded.current = true;
        busy.current = false;
        setLoading(false);
        setSaveState('idle');
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested]);

  // L'URL suit le document ouvert : un rechargement de page le retrouve.
  useEffect(() => {
    if (!loading && !busy.current && params.get('id') !== doc.id) setParams({ id: doc.id }, { replace: true });
  }, [loading, doc.id, params, setParams]);

  /* ── Sauvegarde automatique ─────────────────────────────────────────────────────── */

  const hasContent = doc.rootIds.length > 0;
  const fromCatalog = doc.meta.productId !== undefined;
  useEffect(() => {
    // Rien à enregistrer tant que la création est vide et n'a jamais été modifiée.
    if (loading || (revision === 0 && !fromCatalog) || (!hasContent && revision === 0)) return;
    setSaveState('saving');
    const timer = setTimeout(async () => {
      try {
        const current = useStudioStore.getState().doc;
        const thumbnail = current.rootIds.length
          ? await import('@/three/thumbnails').then(({ renderDocumentImage }) => renderDocumentImage(current)).catch(() => null)
          : null;
        await saveCreation({
          doc: current,
          size: computeExactBounds(current).size,
          pieceCount: countPrimitives(current),
          thumbnail,
          updatedAt: Date.now(),
        });
        rememberLastOpenedCreation(current.id);
        // Première sauvegarde : on demande au navigateur de ne pas effacer ces données.
        void requestPersistentStorage();
        setSaveState('saved');
      } catch (error) {
        console.error('Sauvegarde impossible :', error);
        setSaveState('error');
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [loading, revision, doc.id, hasContent, fromCatalog]);

  const size = hasContent ? computeExactBounds(doc).size : null;
  const activeView = view === 'split' && !veryWide ? '3d' : view;

  if (loading) {
    return (
      <div className="grid h-[60dvh] place-items-center" role="status" aria-label="Chargement du Studio">
        <LoaderCircle size={28} className="animate-spin text-brand" aria-hidden />
      </div>
    );
  }

  const views = (
    <div className="flex size-full min-h-0 gap-3">
      {activeView !== 'top' && activeView !== 'front' && activeView !== 'side' && (
        <section
          aria-label="Vue 3D"
          className={cn('relative min-w-0 overflow-hidden rounded-card border border-line', activeView === 'split' ? 'flex-[1.25]' : 'flex-1')}
        >
          <Viewport3D />
          <Chip className="top-3 left-3">Vue 3D</Chip>
          {size && <Chip className="bottom-3 left-3 text-sm font-extrabold text-ink">{formatDimensions(size, unit)}</Chip>}
          {!hasContent && <EmptyHint />}
        </section>
      )}
      {activeView !== '3d' && (
        <section aria-label="Vue Blueprint" className="relative min-w-0 flex-1 overflow-hidden rounded-card border border-line">
          <BlueprintView view={activeView === 'split' ? splitView : activeView} />
          {activeView === 'split' && (
            <div className="absolute top-9 right-3 flex gap-0.5 rounded-full bg-white/90 p-[3px] shadow-card">
              {SPLIT_VIEWS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={splitView === item.id}
                  onClick={() => useStudioStore.getState().setSplitView(item.id)}
                  className={cn(
                    'h-8 rounded-full px-3 text-xs font-bold',
                    splitView === item.id ? 'bg-ink text-white' : 'text-muted hover:text-ink',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
          {!hasContent && activeView !== 'split' && <EmptyHint />}
        </section>
      )}
    </div>
  );

  const header = (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-lg leading-tight font-extrabold tracking-tight">{doc.name}</h1>
        <SaveIndicator state={saveState} />
      </div>
      <Link
        to="/creations"
        className="hidden min-h-11 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold hover:bg-sunken/60 xl:inline-flex"
      >
        <Boxes size={16} aria-hidden />
        Mes créations
      </Link>
      <button
        type="button"
        disabled={!hasContent}
        // Le document courant voyage dans le lien : la fiche reflète l'état exact de l'atelier.
        onClick={() => navigate(`/debit?doc=${packDocument(doc)}`)}
        aria-label="Fiche de débit"
        title="Fiche de débit : pièces à faire couper"
        className="inline-flex size-11 shrink-0 items-center justify-center gap-2 rounded-full border border-line-strong bg-surface text-sm font-semibold hover:bg-sunken/60 disabled:opacity-40 md:w-auto md:px-4"
      >
        <Scissors size={16} aria-hidden />
        <span className="max-md:hidden">Fiche de débit</span>
      </button>
      <button
        type="button"
        disabled={!hasContent}
        onClick={() => setSharing(true)}
        aria-label="Partager la création"
        title="Partager par lien ou QR code"
        className="inline-flex size-11 shrink-0 items-center justify-center gap-2 rounded-full border border-line-strong bg-surface text-sm font-semibold hover:bg-sunken/60 disabled:opacity-40 md:w-auto md:px-4"
      >
        <Share2 size={16} aria-hidden />
        <span className="max-md:hidden">Partager</span>
      </button>
      <Link
        to={`/ar?creation=${doc.id}`}
        aria-disabled={!hasContent}
        onClick={(event) => !hasContent && event.preventDefault()}
        className={cn(
          'inline-flex min-h-11 items-center gap-2 rounded-full bg-brand px-4 text-sm font-bold whitespace-nowrap text-white hover:bg-brand-strong',
          !hasContent && 'pointer-events-none opacity-40',
        )}
      >
        <ScanLine size={17} aria-hidden />
        Tester <span className="max-sm:hidden">cet objet</span> en AR
      </Link>
    </div>
  );

  const extras = (
    <>
      <ShareDialog doc={sharing ? doc : null} onClose={() => setSharing(false)} />
      {linkError && (
        <p className="flex items-center gap-3 rounded-card bg-accent-soft px-4 py-2.5 text-sm font-semibold text-accent" role="alert">
          <span className="flex-1">Ce lien de partage est incomplet ou illisible : une création vide a été ouverte à la place.</span>
          <button type="button" onClick={() => setLinkError(false)} className="min-h-9 rounded-full px-3 text-xs font-bold underline">
            Fermer
          </button>
        </p>
      )}
    </>
  );

  if (wide) {
    return (
      <div className="flex h-[calc(100dvh-4rem)] flex-col gap-3 px-4 py-3">
        {header}
        {extras}
        <Toolbar />
        <div className="grid min-h-0 flex-1 grid-cols-[16.5rem_minmax(0,1fr)_20rem] gap-3">
          <aside className="flex min-h-0 flex-col gap-5 overflow-y-auto rounded-card border border-line bg-surface p-4">
            <AddPanel />
            <div className="h-px shrink-0 bg-line" />
            <LayersPanel />
          </aside>
          {views}
          <aside className="flex min-h-0 flex-col rounded-card border border-line bg-surface">
            <div className="flex gap-1.5 border-b border-line p-3" role="tablist" aria-label="Panneau latéral">
              {(['properties', 'tools'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={sidePanel === id}
                  onClick={() => setSidePanel(id)}
                  className={cn(
                    'inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full text-sm font-bold transition-colors',
                    sidePanel === id ? 'bg-ink text-white' : 'text-ink-soft hover:bg-sunken',
                  )}
                >
                  {id === 'properties' ? <SlidersHorizontal size={15} aria-hidden /> : <Wrench size={15} aria-hidden />}
                  {id === 'properties' ? 'Propriétés' : 'Outils'}
                  {id === 'tools' && selectionCount > 1 && (
                    <span className="grid size-5 place-items-center rounded-full bg-accent text-[0.6875rem] text-white">{selectionCount}</span>
                  )}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4" role="tabpanel">
              {sidePanel === 'properties' ? <InspectorPanel /> : <ToolsPanel />}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 px-3 pt-3">
      {header}
      {extras}
      <Toolbar />
      <div className="h-[46dvh] min-h-72">{views}</div>
      <div className="-mx-3 rounded-t-3xl border-t border-line bg-surface px-3 pt-3 pb-6">
        <div className="mb-4 grid grid-cols-4 gap-1 rounded-full bg-sunken p-1" role="tablist" aria-label="Panneaux du Studio">
          {PANELS.map((panel) => (
            <button
              key={panel.id}
              type="button"
              role="tab"
              aria-selected={mobilePanel === panel.id}
              onClick={() => setMobilePanel(panel.id)}
              className={cn(
                'flex h-11 items-center justify-center gap-1.5 rounded-full text-xs font-bold transition-colors',
                mobilePanel === panel.id ? 'bg-surface text-ink shadow-sm' : 'text-muted',
              )}
            >
              <panel.icon size={14} aria-hidden />
              {panel.label}
            </button>
          ))}
        </div>
        <div role="tabpanel">
          {mobilePanel === 'add' && <AddPanel />}
          {mobilePanel === 'layers' && <LayersPanel />}
          {mobilePanel === 'properties' && <InspectorPanel />}
          {mobilePanel === 'tools' && <ToolsPanel />}
        </div>
      </div>
    </div>
  );
}

function Chip({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        'pointer-events-none absolute rounded-full bg-white/85 px-2.5 py-1 text-[0.6875rem] font-bold text-ink-soft backdrop-blur',
        className,
      )}
    >
      {children}
    </span>
  );
}

function EmptyHint() {
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
      <div className="max-w-xs rounded-card bg-white/90 p-5 text-center shadow-card backdrop-blur">
        <p className="text-base font-extrabold">Votre atelier est prêt</p>
        <p className="mt-1 text-sm text-ink-soft">
          Ajoutez une première pièce (panneau, bloc, cylindre…) ou partez d’un modèle, puis ajustez ses mesures en cm.
        </p>
      </div>
    </div>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const content = {
    idle: { icon: null, text: 'Sauvegarde automatique dans Mes créations' },
    saving: { icon: <LoaderCircle size={12} className="animate-spin" aria-hidden />, text: 'Enregistrement…' },
    saved: { icon: <Check size={12} aria-hidden />, text: 'Enregistré dans Mes créations' },
    error: { icon: null, text: 'Sauvegarde impossible sur cet appareil' },
  }[state];
  return (
    <p className={cn('flex items-center gap-1 text-xs', state === 'error' ? 'font-semibold text-accent' : 'text-muted')} aria-live="polite">
      {content.icon}
      {content.text}
    </p>
  );
}
