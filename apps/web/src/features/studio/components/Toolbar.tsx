import { Magnet, Maximize, Move, MousePointer2, Redo2, RotateCw, Ruler, Scaling, Undo2, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { canRedo, canUndo } from '@spacefit/core/history';
import { cm } from '@spacefit/core/units';
import { cn } from '@/lib/cn';
import { useStudioStore, type StudioTool, type StudioView } from '../store/studioStore';

const TOOLS: ReadonlyArray<{ id: StudioTool; label: string; icon: LucideIcon; shortcut: string }> = [
  { id: 'select', label: 'Sélection', icon: MousePointer2, shortcut: 'V' },
  { id: 'translate', label: 'Déplacer', icon: Move, shortcut: 'G' },
  { id: 'rotate', label: 'Tourner', icon: RotateCw, shortcut: 'R' },
  { id: 'scale', label: 'Taille', icon: Scaling, shortcut: 'S' },
];

const VIEWS: ReadonlyArray<{ id: StudioView; label: string; wideOnly?: boolean }> = [
  { id: '3d', label: '3D' },
  { id: 'top', label: 'Dessus' },
  { id: 'front', label: 'Face' },
  { id: 'side', label: 'Profil' },
  { id: 'split', label: 'Double vue', wideOnly: true },
];

const GRID_STEPS = [
  { value: 0, label: 'Grille libre' },
  { value: cm(1), label: 'Grille 1 cm' },
  { value: cm(5), label: 'Grille 5 cm' },
  { value: cm(10), label: 'Grille 10 cm' },
];

/** Barre d'outils du Studio : historique, mode de transformation, aimants, vues. */
export function Toolbar() {
  const tool = useStudioStore((state) => state.tool);
  const view = useStudioStore((state) => state.view);
  const snap = useStudioStore((state) => state.snap);
  const showDimensions = useStudioStore((state) => state.showDimensions);
  const history = useStudioStore((state) => state.history);
  const store = useStudioStore.getState();
  const lastLabel = history.past.at(-1)?.label;
  const nextLabel = history.future[0]?.label;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex gap-1">
        <RoundButton label={lastLabel ? `Annuler : ${lastLabel}` : 'Annuler'} disabled={!canUndo(history)} onClick={store.undo}>
          <Undo2 size={17} aria-hidden />
        </RoundButton>
        <RoundButton label={nextLabel ? `Rétablir : ${nextLabel}` : 'Rétablir'} disabled={!canRedo(history)} onClick={store.redo}>
          <Redo2 size={17} aria-hidden />
        </RoundButton>
      </div>

      <Segmented label="Outil de transformation">
        {TOOLS.map((item) => (
          <SegmentButton
            key={item.id}
            selected={tool === item.id}
            title={`${item.label} (${item.shortcut})`}
            onClick={() => store.setTool(item.id)}
          >
            <item.icon size={15} aria-hidden />
            <span className="max-sm:sr-only">{item.label}</span>
          </SegmentButton>
        ))}
      </Segmented>

      <div className="flex items-center gap-1.5">
        <select
          aria-label="Pas de la grille magnétique"
          value={snap.grid}
          onChange={(event) => store.setSnap({ grid: Number(event.target.value) })}
          className={cn(
            'h-11 rounded-full border px-3 text-xs font-bold outline-none focus:border-brand lg:h-10',
            snap.grid > 0 ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-soft',
          )}
        >
          {GRID_STEPS.map((step) => (
            <option key={step.value} value={step.value} className="bg-surface text-ink">
              {step.label}
            </option>
          ))}
        </select>
        <Toggle selected={snap.angle > 0} onClick={() => store.setSnap({ angle: snap.angle > 0 ? 0 : 15 })} title="Rotation par pas de 15° ou libre">
          {snap.angle > 0 ? 'Angle 15°' : 'Angle libre'}
        </Toggle>
        <Toggle selected={snap.faces} onClick={() => store.setSnap({ faces: !snap.faces })} title="Aimante les pièces bord à bord">
          <Magnet size={14} aria-hidden />
          <span className="max-sm:sr-only">Aimant faces</span>
        </Toggle>
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <Segmented label="Vue">
          {VIEWS.map((item) => (
            <SegmentButton
              key={item.id}
              selected={view === item.id}
              onClick={() => store.setView(item.id)}
              className={item.wideOnly ? 'max-xl:hidden' : undefined}
            >
              {item.label}
            </SegmentButton>
          ))}
        </Segmented>
        <Toggle selected={showDimensions} onClick={() => store.setShowDimensions(!showDimensions)} title="Afficher les cotes hors-tout">
          <Ruler size={14} aria-hidden />
          <span className="max-sm:sr-only">Cotes</span>
        </Toggle>
        <RoundButton label="Recadrer sur l’objet" onClick={store.requestFrame}>
          <Maximize size={16} aria-hidden />
        </RoundButton>
      </div>
    </div>
  );
}

function RoundButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-11 place-items-center rounded-full border border-line bg-surface text-ink-soft transition-colors hover:border-line-strong hover:text-ink disabled:opacity-35 lg:size-10"
    >
      {children}
    </button>
  );
}

function Segmented({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex gap-0.5 rounded-full bg-sunken p-[3px]">
      {children}
    </div>
  );
}

interface SegmentButtonProps {
  selected: boolean;
  onClick: () => void;
  title?: string;
  className?: string | undefined;
  children: ReactNode;
}

function SegmentButton({ selected, onClick, title, className, children }: SegmentButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      title={title}
      onClick={onClick}
      className={cn(
        'inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors lg:h-[2.125rem]',
        selected ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink',
        className,
      )}
    >
      {children}
    </button>
  );
}

function Toggle({ selected, onClick, title, children }: { selected: boolean; onClick: () => void; title: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      title={title}
      onClick={onClick}
      className={cn(
        'inline-flex h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-bold whitespace-nowrap transition-colors lg:h-10',
        selected ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-soft hover:border-line-strong',
      )}
    >
      {children}
    </button>
  );
}
