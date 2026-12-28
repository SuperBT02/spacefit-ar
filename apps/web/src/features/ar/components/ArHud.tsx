import {
  Box,
  Camera,
  Check,
  Images,
  LayoutGrid,
  Download,
  Layers2,
  Grid3x3,
  LocateFixed,
  Move,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  Ruler,
  Settings2,
  SlidersHorizontal,
  Smartphone,
  Sofa,
  StickyNote,
  Trash2,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { degToRad, formatDimensions } from '@spacefit/core/units';
import { angleError, ANGLE_TOLERANCE, CAPTURE_ANGLES, rotationForAzimuth, viewAzimuth } from '@/features/capture/angles';
import { FinishSwatch } from '@/features/catalog/components/FinishSwatch';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { MAX_ITEMS, useArStore } from '../arStore';
import type { ArCapabilities, ArMode } from '../capabilities';
import { downloadModel, openQuickLook } from '../exportModel';
import { collidingItems } from '../overlap';
import type { SubjectChoice } from '../subject';
import { useVoice } from '../useVoice';
import { scanAdvice, ScanGuide } from './ScanGuide';

type SheetTab = 'article' | 'material' | 'photo' | 'settings' | 'export';

/** Actions de capture, fournies par la page (qui détient la vidéo et le canvas 3D). */
export interface CaptureActions {
  /** Prend la photo composite ; `label` nomme le point de vue. */
  shoot: (label: string) => Promise<void>;
  /** Génère la planche 4 angles, sur fond studio ou sur l'image de la pièce. */
  sheet: (withRoom: boolean) => Promise<void>;
  openGallery: () => void;
  /** Nombre de photos prises pendant cet essai. */
  count: number;
  /** Le flux caméra est-il affiché ? */
  live: boolean;
  /** Le guide 4 points de vue est-il proposé (non en AR native, où l'on tourne autour de l'objet) ? */
  guided: boolean;
}

interface ArHudProps {
  mode: ArMode;
  capabilities: ArCapabilities;
  choices: readonly SubjectChoice[];
  onClose: () => void;
  onOpenQuality: () => void;
  /** Gyroscope (mode Caméra Live) : disponible, actif, bascule. */
  gyro?: { supported: boolean; active: boolean; toggle: () => void };
  /** Capture photo. En AR native, elle n'est proposée que si la session prête l'image caméra. */
  capture?: CaptureActions;
}

const MODE_LABELS: Record<ArMode, string> = {
  webxr: 'AR native · échelle 1:1',
  camera: 'Caméra Live',
  preview: 'Aperçu sans caméra',
};

/**
 * Interface superposée à la caméra : barre d'état, actions rapides (cotes, rotation,
 * recentrage) et panneau bas pour changer d'article, de matière, calibrer et exporter.
 * N'utilise ni le routeur ni le contexte React de la page : elle peut être rendue dans
 * la surcouche DOM d'une session WebXR.
 */
export function ArHud({ mode, capabilities, choices, onClose, onOpenQuality, gyro, capture: captureProp }: ArHudProps) {
  let capture = captureProp;
  const subject = useArStore((state) => state.subject);
  const showDimensions = useArStore((state) => state.showDimensions);
  const placed = useArStore((state) => state.placed);
  const surfaceFound = useArStore((state) => state.surfaceFound);
  const surface = useArStore((state) => state.surface);
  const unit = usePrefsStore((state) => state.unit);
  const [tab, setTab] = useState<SheetTab | null>(null);
  const [shooting, setShooting] = useState(false);
  const placement = useArStore((state) => state.placement);
  const guide = useArStore((state) => state.guide);
  const others = useArStore((state) => state.others);
  const activeId = useArStore((state) => state.activeId);
  const scanHint = useArStore((state) => state.scanHint);
  const xrSupport = useArStore((state) => state.xr);
  const voice = usePrefsStore((state) => state.voiceGuidance);
  const occlusion = usePrefsStore((state) => state.arOcclusion);
  const [adding, setAdding] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const store = useArStore.getState();
  const xrMode = mode === 'webxr';
  const aimingNow = xrMode && !placed;
  const collisions = subject && !aimingNow ? collidingItems(subject, placement, others) : [];
  const advice = aimingNow ? scanAdvice(surface, scanHint) : null;
  // À voix haute : la consigne de scan, puis les événements de la scène.
  const spoken = !xrMode
    ? null
    : advice
      ? `${advice.title}. ${advice.detail}`
      : collisions.length > 0
        ? `Attention : ce meuble en chevauche un autre.`
        : 'Objet posé au sol.';
  useVoice(spoken, voice);
  if (!subject) return null;
  // En AR native, la photo n'existe que si la session a obtenu l'image de la caméra.
  if (xrMode && !xrSupport.photo) capture = undefined;
  const itemCount = others.length + 1;

  const xr = mode === 'webxr';
  const aiming = xr && !placed;
  const status = xr ? (placed ? 'Objet ancré au sol' : surface === 'floor' ? 'Sol détecté' : surface === 'raised' ? 'Surface surélevée' : surface === 'wall' ? 'Surface verticale' : 'Recherche du sol…') : mode === 'camera' ? 'Aperçu calibré' : 'Fond neutre';

  const tabs: ReadonlyArray<{ id: SheetTab; label: string; icon: LucideIcon; show: boolean }> = [
    { id: 'article', label: 'Article', icon: Sofa, show: true },
    { id: 'material', label: 'Matière', icon: Palette, show: !!subject.finishes },
    { id: 'photo', label: 'Photo', icon: Camera, show: !!capture },
    { id: 'settings', label: 'Réglages', icon: SlidersHorizontal, show: !xr },
    { id: 'export', label: 'Exporter', icon: Download, show: !xr },
  ];

  // Guide multi-angles : prochain point de vue à photographier et écart à la cible.
  const target = guide.active ? CAPTURE_ANGLES.find((angle) => !guide.done.includes(angle.id)) : undefined;
  const error = target ? angleError(viewAzimuth(placement), target.azimuth) : 0;
  const aligned = !target || Math.abs(error) <= ANGLE_TOLERANCE;
  const guideComplete = guide.active && !target;

  const shoot = async () => {
    if (!capture || shooting) return;
    if (target && !aligned) {
      // Pas encore au bon angle : on y amène l'objet, la photo se prend au toucher suivant.
      store.setPlacement({ rotation: rotationForAzimuth(placement, target.azimuth) });
      return;
    }
    setShooting(true);
    setPhotoError(false);
    try {
      await capture.shoot(target?.label ?? 'Vue libre');
      if (target) store.markAngleDone(target.id);
    } catch (cause) {
      console.error('Photo impossible :', cause);
      setPhotoError(true);
    } finally {
      setShooting(false);
    }
  };

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col text-white">
      {shooting && <div className="absolute inset-0 animate-pulse bg-white/70" aria-hidden />}
      {/* ── Barre d'état ─────────────────────────────────────────────────────────── */}
      <div className="flex items-start gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <RoundButton label="Quitter l’essai" onClick={onClose} dark>
          <X size={20} aria-hidden />
        </RoundButton>
        <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
          <p className="rounded-full bg-brand px-3 py-1 text-xs font-semibold whitespace-nowrap">{MODE_LABELS[mode]}</p>
          <p className="rounded-full bg-black/60 px-2.5 py-0.5 text-[0.6875rem] font-semibold" aria-live="polite">
            {status}
          </p>
        </div>
        {xr ? (
          // En session AR, seule cette surcouche est visible : la fenêtre de réglages ne
          // pourrait pas s'afficher. On garde la place pour centrer la barre d'état.
          <span className="size-12 shrink-0" aria-hidden />
        ) : (
          <RoundButton label="Qualité graphique" onClick={onOpenQuality} dark>
            <Settings2 size={19} aria-hidden />
          </RoundButton>
        )}
      </div>

      {aiming && <ScanGuide surface={surface} hint={scanHint} />}
      {collisions.length > 0 && (
        <p className="mx-auto mt-2 flex max-w-[19rem] items-center gap-2 rounded-2xl bg-accent px-4 py-2.5 text-sm font-semibold text-white" role="status" aria-live="polite">
          <TriangleAlert size={17} className="shrink-0" aria-hidden />
          <span>
            Chevauche {collisions.map((item) => `« ${item.subject.name} »`).join(' et ')} : écartez l’un des deux meubles.
          </span>
        </p>
      )}
      {photoError && (
        <p className="mx-auto mt-2 max-w-[18rem] rounded-2xl bg-black/75 px-4 py-2.5 text-center text-xs font-semibold" role="alert">
          La photo n’a pas pu être prise : le navigateur n’a pas fourni l’image de la caméra.
        </p>
      )}
      {guide.active && (
        <p className="mx-auto mt-2 max-w-[18rem] rounded-2xl bg-black/75 px-4 py-2.5 text-center text-sm font-semibold" aria-live="polite">
          {guideComplete
            ? 'Les 4 points de vue sont pris. Retrouvez-les dans la galerie.'
            : aligned
              ? `Point de vue « ${target?.label} » : prenez la photo.`
              : `Point de vue « ${target?.label} » : pivotez l’objet de ${Math.round(Math.abs(error))}°, ou touchez le déclencheur orange pour l’aligner.`}
        </p>
      )}
      {xr && placed && tab === null && (
        <p className="mx-auto mt-2 max-w-[18rem] rounded-2xl bg-black/65 px-4 py-2 text-center text-xs font-semibold">
          Glissez un doigt pour déplacer l’objet · deux doigts pour le pivoter
        </p>
      )}
      {!xr && tab === null && !guide.active && (
        <p className="mx-auto mt-2 max-w-[18rem] rounded-2xl bg-black/65 px-4 py-2 text-center text-xs font-semibold">
          Glissez pour déplacer l’objet · deux doigts ou molette pour le pivoter
        </p>
      )}

      {/* ── Actions rapides ──────────────────────────────────────────────────────── */}
      <div className="pointer-events-auto mt-3 mr-3 flex flex-col gap-2.5 self-end">
        <RoundButton label={showDimensions ? 'Masquer les cotes' : 'Afficher les cotes'} active={showDimensions} onClick={() => store.toggle('showDimensions')}>
          <Ruler size={19} aria-hidden />
        </RoundButton>
        {!aiming && (
          <>
            <RoundButton label="Pivoter de 15° vers la gauche" onClick={() => store.rotateBy(degToRad(15))}>
              <RotateCcw size={19} aria-hidden />
            </RoundButton>
            <RoundButton label="Pivoter de 15° vers la droite" onClick={() => store.rotateBy(-degToRad(15))}>
              <RotateCw size={19} aria-hidden />
            </RoundButton>
          </>
        )}
        {xr && xrSupport.occlusion && (
          <RoundButton
            label={occlusion ? 'Désactiver l’occlusion par les objets réels' : 'Occlusion (bêta) : les objets réels passent devant le meuble'}
            active={occlusion}
            onClick={() => usePrefsStore.getState().setArOcclusion(!occlusion)}
          >
            <Layers2 size={19} aria-hidden />
          </RoundButton>
        )}
        {xr
          ? placed && (
              <RoundButton label="Repositionner l’objet" onClick={() => store.setPlaced(false)}>
                <Move size={19} aria-hidden />
              </RoundButton>
            )
          : (
              <RoundButton label="Replacer l’objet devant moi" onClick={store.resetPlacement}>
                <LocateFixed size={19} aria-hidden />
              </RoundButton>
            )}
      </div>

      {/* ── Déclencheur ──────────────────────────────────────────────────────────── */}
      <div className="mt-auto flex justify-center pb-3">
        {capture && (
          <button
            type="button"
            aria-label={target && !aligned ? `Aligner l’objet sur « ${target.label} »` : `Prendre la photo${target ? ` « ${target.label} »` : ''}`}
            disabled={shooting || guideComplete}
            onClick={shoot}
            className={cn(
              'pointer-events-auto grid size-[4.5rem] place-items-center rounded-full border-4 border-white bg-white/35 p-1 shadow-float disabled:opacity-40',
              target && !aligned && 'border-accent',
            )}
          >
            <span className={cn('size-full rounded-full', target && !aligned ? 'bg-accent' : 'bg-white')} />
          </button>
        )}
      </div>

      {/* ── Meubles de la scène ──────────────────────────────────────────────────── */}
      {itemCount > 1 && (
        <div className="pointer-events-auto mx-3 mb-2 flex items-center gap-1.5 overflow-x-auto scrollbar-none" role="group" aria-label="Meubles posés dans la scène">
          {[...others, { id: activeId, subject, placement }].map((item) => {
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => !active && store.selectItem(item.id)}
                className={cn(
                  'min-h-11 max-w-36 shrink-0 truncate rounded-full px-4 text-xs font-semibold shadow-float',
                  active ? 'bg-brand text-white' : 'bg-white/95 text-ink',
                )}
              >
                {item.subject.name}
              </button>
            );
          })}
          <button
            type="button"
            aria-label={`Retirer « ${subject.name} » de la scène`}
            title="Retirer ce meuble"
            onClick={store.removeActive}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-black/65 text-white shadow-float"
          >
            <Trash2 size={17} aria-hidden />
          </button>
        </div>
      )}

      {/* ── Panneau bas ──────────────────────────────────────────────────────────── */}
      <div className="pointer-events-auto rounded-t-3xl bg-surface px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink shadow-float">
        <span className="mx-auto mb-2.5 block h-1 w-10 rounded-full bg-line-strong" aria-hidden />
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-sunken text-brand">
            {subject.finishes ? <Sofa size={22} aria-hidden /> : <Box size={22} aria-hidden />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[0.6875rem] text-muted">{subject.caption}</p>
            <p className="truncate text-base leading-tight font-semibold">{subject.name}</p>
            <p className="text-xs font-semibold text-ink-soft">{formatDimensions(subject.size, unit)}</p>
          </div>
          {aiming && (
            <button
              type="button"
              disabled={!surfaceFound}
              onClick={store.requestPlace}
              className="min-h-12 rounded-full bg-brand px-5 text-sm font-semibold text-white disabled:opacity-40"
            >
              Placer ici
            </button>
          )}
        </div>

        <div className="mt-3 flex gap-1 rounded-[1.25rem] bg-sunken p-1" role="tablist" aria-label="Options de l’essai">
          {tabs
            .filter((item) => item.show)
            .map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(tab === item.id ? null : item.id)}
                className={cn(
                  'flex h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[0.6875rem] font-semibold transition-colors sm:h-11 sm:flex-row sm:gap-1.5 sm:text-xs',
                  tab === item.id ? 'bg-surface text-ink shadow-sm' : 'text-ink-soft',
                )}
              >
                <item.icon size={15} aria-hidden />
                {/* Le libellé reste toujours visible : une icône seule se rate plus souvent. */}
                <span className="max-w-full truncate">{item.label}</span>
              </button>
            ))}
        </div>

        {tab !== null && (
          <div className="-mr-2 max-h-[38dvh] overflow-y-auto pt-3.5 pr-2" role="tabpanel">
            {tab === 'article' && (
              <div className="mb-3 flex items-center gap-3">
                <div className="grid flex-1 grid-cols-2 gap-1 rounded-full bg-sunken p-1" role="radiogroup" aria-label="Effet du choix d’un article">
                  {([false, true] as const).map((value) => (
                    <button
                      key={String(value)}
                      type="button"
                      role="radio"
                      aria-checked={adding === value}
                      disabled={value && itemCount >= MAX_ITEMS}
                      onClick={() => setAdding(value)}
                      className={cn(
                        'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full text-xs font-semibold disabled:opacity-40',
                        adding === value ? 'bg-surface text-ink shadow-sm' : 'text-ink-soft',
                      )}
                    >
                      {value && <Plus size={14} aria-hidden />}
                      {value ? 'Ajouter à la scène' : 'Remplacer l’objet'}
                    </button>
                  ))}
                </div>
                <span className="shrink-0 text-[0.6875rem] font-semibold text-muted">
                  {itemCount} / {MAX_ITEMS}
                </span>
              </div>
            )}
            {tab === 'article' && (
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {choices.map((choice) => {
                  const selected = !adding && choice.key === subject.key;
                  return (
                    <li key={choice.key}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          if (!adding) return store.setSubject(choice.load());
                          store.addItem(choice.load());
                          // Le meuble ajouté est à placer : on rend la vue, et le prochain choix remplace.
                          setAdding(false);
                          setTab(null);
                        }}
                        className={cn(
                          'flex h-[4.5rem] w-full flex-col items-center justify-center gap-1 rounded-2xl border px-1.5 text-center',
                          selected ? 'border-brand bg-brand-soft ring-1 ring-brand' : 'border-line bg-surface',
                        )}
                      >
                        <span className="w-full truncate text-xs font-semibold">{choice.name}</span>
                        <span className="w-full truncate text-[0.625rem] text-muted">{choice.caption}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {tab === 'material' && subject.finishes && (
              <ul className="flex flex-col gap-2" role="radiogroup" aria-label="Finition">
                {subject.finishes.map((finish) => {
                  const selected = finish.id === subject.finish?.id;
                  return (
                    <li key={finish.id}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => subject.withFinish && store.setSubject(subject.withFinish(finish.id))}
                        className={cn(
                          'flex min-h-12 w-full items-center gap-3 rounded-2xl border px-3.5 text-left text-sm font-semibold',
                          selected ? 'border-brand bg-brand-soft ring-1 ring-brand' : 'border-line',
                        )}
                      >
                        <FinishSwatch finish={finish} size={26} />
                        {finish.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {tab === 'photo' && capture && <PhotoPanel capture={capture} />}
            {tab === 'settings' && <CalibrationPanel gyro={gyro} live={mode === 'camera'} />}
            {tab === 'export' && <ExportPanel ios={capabilities.ios} />}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Capture : guide 4 angles et planche automatique ──────────────────────────────────── */

function PhotoPanel({ capture }: { capture: CaptureActions }) {
  const guide = useArStore((state) => state.guide);
  const { setGuideActive } = useArStore.getState();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const makeSheet = (withRoom: boolean) => async () => {
    setBusy(true);
    setFailed(false);
    try {
      await capture.sheet(withRoom);
    } catch (cause) {
      console.error('Planche impossible :', cause);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {!capture.guided && (
        <p className="text-xs text-ink-soft">
          Le déclencheur enregistre ce que vous voyez : votre pièce et les meubles posés, à l’échelle. Tournez autour de l’objet pour varier les
          points de vue.
        </p>
      )}
      <section className={cn(!capture.guided && 'hidden')}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Guide 4 points de vue</h3>
            <p className="text-xs text-muted">
              {guide.active ? `${guide.done.length} sur ${CAPTURE_ANGLES.length} pris` : 'Face, 3/4 gauche, 3/4 droit et profil'}
            </p>
          </div>
          <Toggle icon={Camera} selected={guide.active} onClick={() => setGuideActive(!guide.active)}>
            {guide.active ? 'Arrêter' : 'Démarrer'}
          </Toggle>
        </div>
        <ol className="grid grid-cols-4 gap-2" aria-label="Progression du guide">
          {CAPTURE_ANGLES.map((angle) => {
            const done = guide.done.includes(angle.id);
            const next = guide.active && !done && CAPTURE_ANGLES.find((item) => !guide.done.includes(item.id))?.id === angle.id;
            return (
              <li key={angle.id} className="flex flex-col items-center gap-1.5">
                <span
                  className={cn(
                    'grid h-12 w-full place-items-center rounded-xl border-2',
                    done ? 'border-brand bg-brand-soft text-brand' : next ? 'border-accent text-accent' : 'border-line text-muted',
                  )}
                >
                  {done ? <Check size={20} aria-hidden /> : <Camera size={18} aria-hidden />}
                </span>
                <span className={cn('text-center text-[0.6875rem] leading-tight font-semibold', done || next ? 'text-ink' : 'text-muted')}>
                  {angle.label}
                  <span className="sr-only">{done ? ' : pris' : next ? ' : à prendre' : ''}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <section>
        <h3 className="text-sm font-semibold">Planche automatique</h3>
        <p className="mb-2 text-xs text-muted">Quatre rendus avec les cotes, générés d’un coup sans bouger le téléphone.</p>
        <div className="flex flex-wrap gap-2">
          <ActionPill icon={LayoutGrid} disabled={busy} onClick={makeSheet(false)}>
            {busy ? 'Génération…' : 'Fond studio'}
          </ActionPill>
          {capture.live && (
            <ActionPill icon={LayoutGrid} disabled={busy} onClick={makeSheet(true)}>
              Sur ma pièce
            </ActionPill>
          )}
        </div>
        {failed && (
          <p className="mt-2 text-xs font-semibold text-accent" role="alert">
            La planche n’a pas pu être générée. Réessayez.
          </p>
        )}
      </section>

      <ActionPill icon={Images} onClick={capture.openGallery}>
        Ouvrir la galerie{capture.count > 0 ? ` (${capture.count} ${capture.count > 1 ? 'nouvelles photos' : 'nouvelle photo'})` : ''}
      </ActionPill>
    </div>
  );
}

function ActionPill({ icon: Icon, disabled, onClick, children }: { icon: LucideIcon; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold disabled:opacity-50"
    >
      <Icon size={16} aria-hidden />
      {children}
    </button>
  );
}

/* ── Calibration du mode Caméra Live ──────────────────────────────────────────────────── */

function CalibrationPanel({ gyro, live }: { gyro: ArHudProps['gyro']; live: boolean }) {
  const calibration = useArStore((state) => state.calibration);
  const showGrid = useArStore((state) => state.showGrid);
  const showReference = useArStore((state) => state.showReference);
  const { setCalibration, toggle } = useArStore.getState();

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-ink-soft">
        {live
          ? 'Réglez la hauteur jusqu’à ce que la grille colle au sol de votre pièce. Une feuille A4 posée par terre permet de vérifier l’échelle.'
          : 'Sans caméra, ces réglages simulent le point de vue d’un téléphone tenu à hauteur de poitrine.'}
      </p>
      <Range label="Hauteur du téléphone" value={calibration.height} min={0.6} max={2} step={0.01} format={(v) => `${Math.round(v * 100)} cm`} onChange={(height) => setCalibration({ height })} />
      <Range
        label="Inclinaison vers le sol"
        value={calibration.pitch}
        min={0}
        max={75}
        step={1}
        format={(v) => `${Math.round(v)}°`}
        disabled={gyro?.active ?? false}
        onChange={(pitch) => setCalibration({ pitch })}
      />
      <Range label="Angle de vue de la caméra" value={calibration.fov} min={35} max={85} step={1} format={(v) => `${Math.round(v)}°`} onChange={(fov) => setCalibration({ fov })} />
      <div className="flex flex-wrap gap-2">
        <Toggle icon={Grid3x3} selected={showGrid} onClick={() => toggle('showGrid')}>
          Grille au sol
        </Toggle>
        <Toggle icon={StickyNote} selected={showReference} onClick={() => toggle('showReference')}>
          Référence A4
        </Toggle>
        {gyro?.supported && (
          <Toggle icon={Smartphone} selected={gyro.active} onClick={gyro.toggle}>
            Gyroscope
          </Toggle>
        )}
      </div>
    </div>
  );
}

/* ── Exports ──────────────────────────────────────────────────────────────────────────── */

function ExportPanel({ ios }: { ios: boolean }) {
  const subject = useArStore((state) => state.subject);
  const unit = usePrefsStore((state) => state.unit);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  if (!subject) return null;

  const run = (id: string, action: () => Promise<void>) => async () => {
    setBusy(id);
    setError(false);
    try {
      await action();
    } catch (cause) {
      console.error('Export impossible :', cause);
      setError(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <ExportButton
        primary={ios}
        busy={busy === 'ar'}
        title="Voir en AR (Quick Look)"
        hint={ios ? 'Ancrage réel au sol sur iPhone et iPad, taille réelle verrouillée' : 'Fichier .usdz, à ouvrir sur un iPhone ou un iPad'}
        onClick={run('ar', () => (ios
            ? openQuickLook(subject.doc, { title: subject.name, subtitle: formatDimensions(subject.size, unit) })
            : downloadModel(subject.doc, 'usdz')))}
      />
      <ExportButton
        busy={busy === 'glb'}
        title="Télécharger le modèle .glb"
        hint="Format 3D universel (Android, visionneuses, logiciels 3D)"
        onClick={run('glb', () => downloadModel(subject.doc, 'glb'))}
      />
      {error && (
        <p className="text-xs font-semibold text-accent" role="alert">
          L’export a échoué. Réessayez, ou choisissez l’autre format.
        </p>
      )}
    </div>
  );
}

function ExportButton({ title, hint, busy, primary, onClick }: { title: string; hint: string; busy: boolean; primary?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className={cn(
        'flex min-h-14 items-center gap-3 rounded-2xl border px-4 text-left disabled:opacity-60',
        primary ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
      )}
    >
      <Download size={18} className="shrink-0" aria-hidden />
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{busy ? 'Préparation du fichier…' : title}</span>
        <span className={cn('block text-xs', primary ? 'text-white/80' : 'text-muted')}>{hint}</span>
      </span>
    </button>
  );
}

/* ── Briques d'interface ──────────────────────────────────────────────────────────────── */

function RoundButton({ label, active, dark, onClick, children }: { label: string; active?: boolean; dark?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...(active !== undefined && { 'aria-pressed': active })}
      onClick={onClick}
      className={cn(
        'pointer-events-auto grid size-12 shrink-0 place-items-center rounded-full shadow-float',
        active ? 'bg-brand text-white' : dark ? 'bg-black/65 text-white' : 'bg-white/95 text-ink',
      )}
    >
      {children}
    </button>
  );
}

function Toggle({ icon: Icon, selected, onClick, children }: { icon: LucideIcon; selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-xs font-semibold',
        selected ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-soft',
      )}
    >
      <Icon size={15} aria-hidden />
      {children}
    </button>
  );
}

interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  format: (value: number) => string;
  onChange: (value: number) => void;
}

function Range({ label, value, min, max, step, disabled, format, onChange }: RangeProps) {
  const id = useId();
  return (
    <div className={cn(disabled && 'opacity-50')}>
      <div className="mb-1 flex justify-between text-xs font-semibold text-ink-soft">
        <label htmlFor={id}>{label}</label>
        <span className="font-semibold text-ink tabular-nums">{disabled ? 'gyroscope' : format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        className="h-7 w-full accent-brand"
      />
    </div>
  );
}
