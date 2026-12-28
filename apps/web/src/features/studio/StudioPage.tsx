import { Boxes, Check, ChevronLeft, LoaderCircle, ScanLine, Scissors, Share2, SlidersHorizontal, Wrench } from 'lucide-react';
import { produce } from 'immer';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { centerGroupPivots } from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import type { BlueprintView as View } from '@spacefit/core/geometry';
import { countPrimitives, createDocumentId, InvalidShareLinkError, isShareable, packDocument, unpackDocument, type SceneDocument } from '@spacefit/core/scene';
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
import { Logo } from '@/ui';
import { BlueprintView } from './components/BlueprintView';
import { AddPanel } from './components/panels/AddPanel';
import { ShareDialog } from './components/ShareDialog';
import { InspectorPanel } from './components/panels/InspectorPanel';
import { LayersPanel } from './components/panels/LayersPanel';
import { ToolsPanel } from './components/panels/ToolsPanel';
import { HistoryButtons, SnapControls, ToolbarDivider, ToolSwitch, ViewSelect, ViewSwitch, ViewToggles } from './components/Toolbar';
import { Viewport3D } from './components/Viewport3D';
import { useStudioShortcuts } from './hooks/useStudioShortcuts';
import { createEmptyDocument, useStudioStore, type StudioView } from './store/studioStore';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
type PanelId = 'add' | 'layers' | 'properties' | 'tools';

const PANELS: ReadonlyArray<{ id: PanelId; label: string }> = [
  { id: 'add', label: 'Ajouter' },
  { id: 'layers', label: 'Calques' },
  { id: 'properties', label: 'Propriétés' },
  { id: 'tools', label: 'Outils' },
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
  // Panneaux flottants à partir de 1200 px ; deux vues côte à côte à partir de 1536 px.
  const wide = useMediaQuery('(min-width: 1200px)');
  const splitWide = useMediaQuery('(min-width: 1536px)');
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
  const activeView: StudioView = view === 'split' && !splitWide ? '3d' : view;
  /** Un plan est affiché (seul ou à côté de la 3D) : les vues se rangent entre les panneaux. */
  const flat = activeView !== '3d';

  if (loading) {
    return (
      <div className="grid h-dvh place-items-center" role="status" aria-label="Chargement du Studio">
        <LoaderCircle size={28} className="animate-spin text-ink" aria-hidden />
      </div>
    );
  }

  const views = (
    <div className={cn('flex size-full min-h-0', flat && 'gap-3')}>
      {(activeView === '3d' || activeView === 'split') && (
        <section aria-label="Vue 3D" className={cn('relative min-w-0', activeView === 'split' ? 'sf-card flex-[1.25] overflow-hidden rounded-card' : 'flex-1')}>
          <Viewport3D />
          {!hasContent && <EmptyHint />}
        </section>
      )}
      {flat && (
        <section aria-label="Vue Blueprint" className="sf-card relative min-w-0 flex-1 overflow-hidden rounded-card">
          <BlueprintView view={activeView === 'split' ? splitView : activeView} />
          {activeView === 'split' && (
            <div className="sf-glass-strong absolute top-9 right-3 flex gap-0.5 rounded-full p-[3px]">
              {SPLIT_VIEWS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={splitView === item.id}
                  onClick={() => useStudioStore.getState().setSplitView(item.id)}
                  className={cn('h-9 rounded-full px-3 text-xs font-medium', splitView === item.id ? 'sf-glass-dark' : 'text-ink-soft hover:text-ink')}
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

  const readout = size && (
    <div className="sf-rise pointer-events-none flex flex-col gap-0.5" style={{ animationDelay: '0.3s' }}>
      <span className="text-xs text-ink-soft">Hors tout</span>
      <span className="text-[1.625rem] leading-none font-medium tracking-[-0.05em] min-[75rem]:text-[2.75rem]">{formatDimensions(size, unit)}</span>
    </div>
  );

  const title = (
    <div className="min-w-0">
      <h1 className="truncate text-sm leading-tight font-semibold tracking-[-0.02em] min-[75rem]:max-w-44 min-[75rem]:text-[1.0625rem]">{doc.name}</h1>
      <SaveIndicator state={saveState} />
    </div>
  );

  // Un document avec un fichier importé ne tient pas dans un lien : la fiche le lit sur l'appareil.
  const openCutList = () => navigate(isShareable(doc) ? `/debit?doc=${packDocument(doc)}` : `/debit?creation=${doc.id}`);
  const arLink = (
    <Link
      to={`/ar?creation=${doc.id}`}
      aria-disabled={!hasContent}
      aria-label="Tester cet objet en AR"
      onClick={(event) => !hasContent && event.preventDefault()}
      className={cn(
        'sf-glass-dark relative inline-flex h-11.5 shrink-0 items-center gap-2 overflow-hidden rounded-2xl px-3.5 text-[0.8125rem] font-medium whitespace-nowrap min-[75rem]:h-14 min-[75rem]:rounded-full min-[75rem]:px-6 min-[75rem]:text-[0.9375rem]',
        !hasContent && 'pointer-events-none opacity-40',
      )}
    >
      <span aria-hidden className="sf-sheen" />
      <ScanLine size={18} aria-hidden />
      <span aria-hidden className="min-[75rem]:hidden">
        AR
      </span>
      <span aria-hidden className="max-[74.99rem]:hidden">
        Tester en AR
      </span>
    </Link>
  );

  const extras = (
    <>
      <ShareDialog doc={sharing ? doc : null} onClose={() => setSharing(false)} />
      {linkError && (
        <p className="sf-glass-strong absolute top-25 left-1/2 z-10 flex w-[min(34rem,calc(100%-2rem))] -translate-x-1/2 items-center gap-3 rounded-3xl px-4 py-2.5 text-sm font-medium text-accent" role="alert">
          <span className="flex-1">Ce lien de partage est incomplet ou illisible : une création vide a été ouverte à la place.</span>
          <button type="button" onClick={() => setLinkError(false)} className="min-h-11 rounded-full px-3 text-xs font-semibold underline">
            Fermer
          </button>
        </p>
      )}
    </>
  );

  if (wide) {
    return (
      <div className="relative h-dvh min-h-150 overflow-hidden">
        {/* En 3D, la vue occupe tout l'écran et les panneaux en verre flottent par-dessus. */}
        <div className={cn('absolute', flat ? 'top-25 right-87 bottom-22 left-78' : 'inset-0')}>{views}</div>

        <div className="pointer-events-none absolute inset-x-6 top-5 flex items-start justify-between gap-3 *:pointer-events-auto">
          <div className="sf-glass-strong sf-rise flex h-14 min-w-0 items-center gap-2.5 rounded-full pr-5 pl-1.5">
            <Link to="/" aria-label="Retour au catalogue" title="Retour au catalogue" className="grid size-11 shrink-0 place-items-center rounded-full bg-ink/6 transition-colors hover:bg-ink/12">
              <ChevronLeft size={18} aria-hidden />
            </Link>
            <Logo size={24} className="shrink-0" />
            {title}
          </div>

          <div role="toolbar" aria-label="Outils" className="sf-glass-strong flex h-14 min-w-0 items-center gap-0.5 rounded-full px-1.5">
            <HistoryButtons />
            <ToolbarDivider />
            <ToolSwitch labelled />
            <ToolbarDivider />
            <SnapControls />
          </div>

          <div className="sf-rise flex shrink-0 items-center gap-2" style={{ animationDelay: '0.05s' }}>
            <Link to="/creations" aria-label="Mes créations" title="Mes créations" className={ACTION}>
              <Boxes size={19} aria-hidden />
            </Link>
            <button type="button" disabled={!hasContent} onClick={openCutList} aria-label="Fiche de débit" title="Fiche de débit : pièces à faire couper" className={ACTION}>
              <Scissors size={19} aria-hidden />
            </button>
            <button type="button" disabled={!hasContent} onClick={() => setSharing(true)} aria-label="Partager la création" title="Partager par lien ou QR code" className={ACTION}>
              <Share2 size={19} aria-hidden />
            </button>
            {arLink}
          </div>
        </div>
        {extras}

        {!flat && <div className="absolute top-27 left-80">{readout}</div>}

        <aside aria-label="Pièces et calques" className="sf-glass sf-rise absolute top-25 bottom-6 left-6 flex w-67 flex-col gap-5 overflow-y-auto rounded-[2rem] p-4" style={{ animationDelay: '0.12s' }}>
          <AddPanel />
          <div className="h-px shrink-0 bg-ink/10" />
          <LayersPanel />
        </aside>

        <aside aria-label="Propriétés et outils" className="sf-glass sf-rise absolute top-25 right-6 bottom-6 flex w-77 flex-col rounded-[2rem]" style={{ animationDelay: '0.18s' }}>
          <div className="grid grid-cols-2 gap-1 p-2.5" role="tablist" aria-label="Panneau latéral">
            {(['properties', 'tools'] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={sidePanel === id}
                onClick={() => setSidePanel(id)}
                className={cn(
                  'inline-flex h-11 items-center justify-center gap-2 rounded-full text-[0.8125rem] font-medium transition-colors',
                  sidePanel === id ? 'sf-glass-dark' : 'text-ink hover:bg-ink/6',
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
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-4" role="tabpanel">
            {sidePanel === 'properties' ? <InspectorPanel /> : <ToolsPanel />}
          </div>
        </aside>

        <div role="group" aria-label="Vue" className="sf-glass-strong absolute bottom-6 left-1/2 flex h-13 -translate-x-1/2 items-center gap-0.5 rounded-full px-2">
          <ViewSwitch allowSplit={splitWide} active={activeView} />
          <ToolbarDivider />
          <ViewToggles />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <div className="relative min-h-0 flex-1">
        <div className={cn('absolute inset-x-0 bottom-0', flat ? 'top-33 pr-19 pb-16 pl-3' : 'top-0')}>{views}</div>

        <div className="absolute inset-x-4 top-4 flex items-center gap-2">
          <Link to="/" aria-label="Retour au catalogue" className="sf-glass grid size-11.5 shrink-0 place-items-center rounded-2xl">
            <ChevronLeft size={18} aria-hidden />
          </Link>
          <div className="sf-glass flex h-11.5 min-w-0 flex-1 flex-col justify-center rounded-2xl px-3">{title}</div>
          <button type="button" disabled={!hasContent} onClick={() => setSharing(true)} aria-label="Partager la création" className="sf-glass grid size-11.5 shrink-0 place-items-center rounded-2xl disabled:opacity-40">
            <Share2 size={18} aria-hidden />
          </button>
          {arLink}
        </div>
        {extras}

        <div className="pointer-events-none absolute inset-x-4 top-19 flex items-start justify-between gap-3 *:pointer-events-auto">
          {flat ? <span /> : (readout ?? <span />)}
          <ViewSelect active={activeView} />
        </div>

        <div role="toolbar" aria-label="Outils" className="sf-glass-strong absolute top-33 right-3.5 flex flex-col items-center gap-0.5 rounded-full p-1.5">
          <ToolSwitch />
        </div>

        <div className="scrollbar-none absolute inset-x-0 bottom-2 overflow-x-auto px-4">
          <div className="sf-glass-strong flex w-max items-center gap-0.5 rounded-full p-1">
            <HistoryButtons />
            <ToolbarDivider />
            <SnapControls />
            <ToolbarDivider />
            <ViewToggles />
            <button type="button" disabled={!hasContent} onClick={openCutList} aria-label="Fiche de débit" title="Fiche de débit : pièces à faire couper" className="grid size-11 shrink-0 place-items-center rounded-full text-ink disabled:opacity-30">
              <Scissors size={17} aria-hidden />
            </button>
            <Link to="/creations" aria-label="Mes créations" title="Mes créations" className="grid size-11 shrink-0 place-items-center rounded-full text-ink">
              <Boxes size={17} aria-hidden />
            </Link>
          </div>
        </div>
      </div>

      <section aria-label="Panneaux du Studio" className="sf-glass-strong sf-rise flex h-[44dvh] shrink-0 flex-col gap-3 rounded-t-[2rem] px-4 pt-2">
        <span aria-hidden className="h-1 w-10 shrink-0 self-center rounded-full bg-ink/18" />
        <div className="grid shrink-0 grid-cols-4 gap-0.5 rounded-full bg-ink/6 p-[3px]" role="tablist" aria-label="Panneaux du Studio">
          {PANELS.map((panel) => (
            <button
              key={panel.id}
              type="button"
              role="tab"
              aria-selected={mobilePanel === panel.id}
              onClick={() => setMobilePanel(panel.id)}
              className={cn('h-11 rounded-full text-xs font-medium transition-colors', mobilePanel === panel.id ? 'sf-glass-dark' : 'text-ink')}
            >
              {panel.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto pb-6">
          {mobilePanel === 'add' && <AddPanel />}
          {mobilePanel === 'layers' && <LayersPanel />}
          {mobilePanel === 'properties' && <InspectorPanel />}
          {mobilePanel === 'tools' && <ToolsPanel />}
        </div>
      </section>
    </div>
  );
}

const ACTION = 'sf-glass-strong grid size-14 place-items-center rounded-full text-ink transition-colors hover:bg-white/85 disabled:opacity-40';

function EmptyHint() {
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
      <div className="sf-glass-strong max-w-xs rounded-card p-5 text-center">
        <p className="text-lg font-semibold tracking-[-0.03em]">Votre atelier est prêt</p>
        <p className="mt-1 text-sm text-ink-soft">
          Ajoutez une première pièce (panneau, bloc, cylindre…) ou partez d’un modèle, puis ajustez ses mesures en cm.
        </p>
      </div>
    </div>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const content = {
    idle: { icon: null, text: 'Sauvegarde automatique' },
    saving: { icon: <LoaderCircle size={11} className="animate-spin" aria-hidden />, text: 'Enregistrement…' },
    saved: { icon: <Check size={11} strokeWidth={2.4} aria-hidden />, text: 'Enregistré dans Mes créations' },
    error: { icon: null, text: 'Sauvegarde impossible sur cet appareil' },
  }[state];
  return (
    <p className={cn('flex items-center gap-1 truncate text-[0.6875rem]', state === 'error' ? 'font-semibold text-accent' : 'text-muted')} aria-live="polite">
      {content.icon}
      <span className="truncate">{content.text}</span>
    </p>
  );
}
