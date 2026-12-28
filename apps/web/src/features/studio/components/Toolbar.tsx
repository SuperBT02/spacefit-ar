import { Magnet, Maximize, Move, MousePointer2, Redo2, RotateCw, Ruler, Scaling, Undo2, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { canRedo, canUndo } from '@spacefit/core/history';
import { cm } from '@spacefit/core/units';
import { cn } from '@/lib/cn';
import { useStudioStore, type StudioTool, type StudioView } from '../store/studioStore';

/*
 * Commandes du Studio, en morceaux que la page dispose selon l'écran : une barre en verre en
 * haut et une en bas sur ordinateur, un rail vertical et une rangée défilante sur téléphone.
 */

const TOOLS: ReadonlyArray<{ id: StudioTool; label: string; icon: LucideIcon; shortcut: string }> = [
  { id: 'select', label: 'Sélection', icon: MousePointer2, shortcut: 'V' },
  { id: 'translate', label: 'Déplacer', icon: Move, shortcut: 'G' },
  { id: 'rotate', label: 'Tourner', icon: RotateCw, shortcut: 'R' },
  { id: 'scale', label: 'Taille', icon: Scaling, shortcut: 'S' },
];

const VIEWS: ReadonlyArray<{ id: StudioView; label: string; splitOnly?: boolean }> = [
  { id: '3d', label: '3D' },
  { id: 'top', label: 'Dessus' },
  { id: 'front', label: 'Face' },
  { id: 'side', label: 'Profil' },
  { id: 'split', label: 'Double vue', splitOnly: true },
];

const GRID_STEPS = [
  { value: 0, label: 'Grille libre' },
  { value: cm(1), label: 'Grille 1 cm' },
  { value: cm(5), label: 'Grille 5 cm' },
  { value: cm(10), label: 'Grille 10 cm' },
];

const ROUND = 'grid size-11 shrink-0 place-items-center rounded-full text-ink transition-colors hover:bg-ink/8 disabled:opacity-30';
const PILL = 'inline-flex h-11 shrink-0 min-[75rem]:h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors';
const pill = (selected: boolean) => cn(PILL, selected ? 'bg-white/85 text-ink shadow-sm' : 'text-ink-soft hover:bg-ink/6');

/** Séparateur vertical d'une barre en verre. */
export function ToolbarDivider() {
  return <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-ink/14" />;
}

/** Annuler et rétablir, avec le nom de l'étape concernée. */
export function HistoryButtons() {
  const history = useStudioStore((state) => state.history);
  const { undo, redo } = useStudioStore.getState();
  const lastLabel = history.past.at(-1)?.label;
  const nextLabel = history.future[0]?.label;
  return (
    <>
      <RoundButton label={lastLabel ? `Annuler : ${lastLabel}` : 'Annuler'} disabled={!canUndo(history)} onClick={undo}>
        <Undo2 size={18} aria-hidden />
      </RoundButton>
      <RoundButton label={nextLabel ? `Rétablir : ${nextLabel}` : 'Rétablir'} disabled={!canRedo(history)} onClick={redo}>
        <Redo2 size={18} aria-hidden />
      </RoundButton>
    </>
  );
}

interface ToolSwitchProps {
  /** `true` : l'outil actif affiche son nom (barre horizontale). Sinon icônes seules (rail). */
  labelled?: boolean;
}

/** Sélection, Déplacer, Tourner, Taille : l'outil actif est une pastille sombre. */
export function ToolSwitch({ labelled = false }: ToolSwitchProps) {
  const tool = useStudioStore((state) => state.tool);
  const { setTool } = useStudioStore.getState();
  return (
    <>
      {TOOLS.map((item) => {
        const selected = tool === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={selected}
            aria-label={item.label}
            title={`${item.label} (${item.shortcut})`}
            onClick={() => setTool(item.id)}
            className={cn(
              'inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-[0.8125rem] font-medium transition-colors',
              selected ? 'sf-glass-dark' : 'text-ink hover:bg-ink/8',
              selected && labelled && 'px-4',
            )}
          >
            <item.icon size={17} aria-hidden />
            {selected && labelled ? <span aria-hidden>{item.label}</span> : null}
          </button>
        );
      })}
    </>
  );
}

/** Aimants : pas de la grille, pas d'angle, accroche bord à bord. */
export function SnapControls() {
  const snap = useStudioStore((state) => state.snap);
  const { setSnap } = useStudioStore.getState();
  return (
    <>
      <select
        aria-label="Pas de la grille magnétique"
        value={snap.grid}
        onChange={(event) => setSnap({ grid: Number(event.target.value) })}
        className={cn(pill(snap.grid > 0), 'pr-1 outline-none')}
      >
        {GRID_STEPS.map((step) => (
          <option key={step.value} value={step.value}>
            {step.label}
          </option>
        ))}
      </select>
      <Toggle selected={snap.angle > 0} onClick={() => setSnap({ angle: snap.angle > 0 ? 0 : 15 })} title="Rotation par pas de 15° ou libre">
        {snap.angle > 0 ? 'Angle 15°' : 'Angle libre'}
      </Toggle>
      <Toggle selected={snap.faces} onClick={() => setSnap({ faces: !snap.faces })} title="Aimante les pièces bord à bord">
        <Magnet size={14} aria-hidden />
        Aimant
      </Toggle>
    </>
  );
}

interface ViewSwitchProps {
  /** `true` : la double vue est proposée (écran assez large pour deux vues côte à côte). */
  allowSplit: boolean;
  /** Vue réellement affichée (la double vue retombe sur la 3D quand la place manque). */
  active: StudioView;
}

/** Choix de la vue : 3D, ou plan de dessus, de face, de profil. */
export function ViewSwitch({ allowSplit, active }: ViewSwitchProps) {
  const { setView } = useStudioStore.getState();
  return (
    <>
      {VIEWS.filter((item) => allowSplit || !item.splitOnly).map((item) => (
        <button key={item.id} type="button" aria-pressed={active === item.id} onClick={() => setView(item.id)} className={cn(PILL, active === item.id ? 'sf-glass-dark' : 'text-ink-soft hover:bg-ink/6')}>
          {item.label}
        </button>
      ))}
    </>
  );
}

/** Même choix de vue, en liste déroulante : sur téléphone, la place manque pour cinq boutons. */
export function ViewSelect({ active }: { active: StudioView }) {
  const { setView } = useStudioStore.getState();
  return (
    <select
      aria-label="Vue"
      value={active}
      onChange={(event) => setView(event.target.value as StudioView)}
      className="sf-glass h-11.5 rounded-2xl pr-1.5 pl-3.5 text-[0.8125rem] font-medium text-ink outline-none"
    >
      {VIEWS.filter((item) => !item.splitOnly).map((item) => (
        <option key={item.id} value={item.id}>
          {item.label}
        </option>
      ))}
    </select>
  );
}

/** Affichage des cotes hors-tout et recadrage sur l'objet. */
export function ViewToggles() {
  const showDimensions = useStudioStore((state) => state.showDimensions);
  const { setShowDimensions, requestFrame } = useStudioStore.getState();
  return (
    <>
      <Toggle selected={showDimensions} onClick={() => setShowDimensions(!showDimensions)} title="Afficher les cotes hors-tout">
        <Ruler size={14} aria-hidden />
        Cotes
      </Toggle>
      <RoundButton label="Recadrer sur l’objet" onClick={requestFrame}>
        <Maximize size={16} aria-hidden />
      </RoundButton>
    </>
  );
}

function RoundButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={ROUND}>
      {children}
    </button>
  );
}

function Toggle({ selected, onClick, title, children }: { selected: boolean; onClick: () => void; title: string; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={selected} title={title} onClick={onClick} className={pill(selected)}>
      {children}
    </button>
  );
}
