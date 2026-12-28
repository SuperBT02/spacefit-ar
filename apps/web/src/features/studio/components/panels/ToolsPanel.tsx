import { ArrowDownToLine, Copy, Link2, Scissors, SquareDashed, Trash2, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  alignNodes,
  areSiblings,
  booleanNodes,
  cutNode,
  deleteNodes,
  dropToFloor,
  duplicateNodes,
  groupNodes,
  hollowNode,
  type AlignMode,
} from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import { createNodeId, getNode, isLocked, type BoxFace, type NodeId } from '@spacefit/core/scene';
import { cm, fromUnit, round, toUnit } from '@spacefit/core/units';
import { usePrefsStore } from '@/stores/prefsStore';
import { NumberField } from '@/ui';
import { useStudioStore, type CutPreview } from '../../store/studioStore';
import { Pill } from './InspectorPanel';

type Axis = 'x' | 'y' | 'z';
const AXIS_INDEX: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

const AXES: ReadonlyArray<{ id: Axis; label: string; from: string; keepMin: string; keepMax: string }> = [
  { id: 'x', label: 'Largeur (X)', from: 'depuis la gauche', keepMin: 'Garder la gauche', keepMax: 'Garder la droite' },
  { id: 'y', label: 'Hauteur (Y)', from: 'depuis le bas', keepMin: 'Garder le bas', keepMax: 'Garder le haut' },
  { id: 'z', label: 'Profondeur (Z)', from: 'depuis l’arrière', keepMin: 'Garder l’arrière', keepMax: 'Garder l’avant' },
];

const ALIGNMENTS: Record<Axis, ReadonlyArray<{ mode: AlignMode; label: string }>> = {
  x: [
    { mode: 'min', label: 'Bords gauches' },
    { mode: 'center', label: 'Centres' },
    { mode: 'max', label: 'Bords droits' },
    { mode: 'before', label: 'Accoler à gauche' },
    { mode: 'after', label: 'Accoler à droite' },
  ],
  y: [
    { mode: 'min', label: 'Bas' },
    { mode: 'center', label: 'Centres' },
    { mode: 'max', label: 'Hauts' },
    { mode: 'after', label: 'Poser dessus' },
    { mode: 'before', label: 'Glisser dessous' },
  ],
  z: [
    { mode: 'min', label: 'Arrières' },
    { mode: 'center', label: 'Centres' },
    { mode: 'max', label: 'Avants' },
    { mode: 'after', label: 'Accoler devant' },
    { mode: 'before', label: 'Accoler derrière' },
  ],
};

const FACES: ReadonlyArray<{ id: BoxFace; label: string }> = [
  { id: 'front', label: 'Avant' },
  { id: 'top', label: 'Dessus' },
  { id: 'back', label: 'Arrière' },
  { id: 'bottom', label: 'Dessous' },
  { id: 'left', label: 'Gauche' },
  { id: 'right', label: 'Droite' },
];

/** Outils de construction : Couper, Vider, Attacher / Aligner, et actions courantes. */
export function ToolsPanel() {
  const doc = useStudioStore((state) => state.doc);
  const selection = useStudioStore((state) => state.selection);
  const cutPreview = useStudioStore((state) => state.cutPreview);
  const unit = usePrefsStore((state) => state.unit);
  const { dispatch, select, setCutPreview } = useStudioStore.getState();

  const [wall, setWall] = useState(cm(1.8));
  const [openFaces, setOpenFaces] = useState<BoxFace[]>(['front']);
  const [alignAxis, setAlignAxis] = useState<Axis>('x');

  const ids = selection.filter((id) => id in doc.nodes);
  const single = ids.length === 1 ? (ids[0] as NodeId) : null;
  const locked = ids.some((id) => isLocked(doc, id));
  const siblings = ids.length >= 2 && areSiblings(doc, ids);
  const singleNode = single ? getNode(doc, single) : null;
  // Une pièce déjà engagée dans une opération se coupe en sélectionnant l'opération elle-même.
  const cuttable = single !== null && !locked && areSiblings(doc, [single]);
  const bounds = single ? computeExactBounds(doc, [single]) : null;

  /* ── Couper ─────────────────────────────────────────────────────────────────────── */

  const armCut = (axis: Axis = 'x') => {
    if (!bounds) return;
    const index = AXIS_INDEX[axis];
    setCutPreview({ axis, position: round(((bounds.min[index] ?? 0) + (bounds.max[index] ?? 0)) / 2, 4), keep: 'min' });
  };

  const applyCut = (preview: CutPreview) => {
    if (!single) return;
    const id = createNodeId();
    dispatch(cutNode({ id, cutterId: createNodeId(), targetId: single, ...preview }), `Couper ${singleNode?.name ?? ''}`.trim());
    // `select` efface aussi l'aperçu du plan de coupe.
    select(id in useStudioStore.getState().doc.nodes ? id : single);
  };

  const cutAxis = cutPreview ? AXES.find((axis) => axis.id === cutPreview.axis) : undefined;
  const cutMin = bounds && cutPreview ? (bounds.min[AXIS_INDEX[cutPreview.axis]] ?? 0) : 0;
  const cutLength = bounds && cutPreview ? (bounds.max[AXIS_INDEX[cutPreview.axis]] ?? 0) - cutMin : 0;

  /* ── Vider ──────────────────────────────────────────────────────────────────────── */

  const applyHollow = () => {
    if (!single) return;
    const id = createNodeId();
    dispatch(hollowNode({ id, sourceId: single, wall, openFaces }), `Vider ${singleNode?.name ?? ''}`.trim());
    select(id);
  };

  /* ── Attacher ───────────────────────────────────────────────────────────────────── */

  const attach = (mode: 'union' | 'group' | 'subtract' | 'intersect') => {
    const [baseId, ...toolIds] = ids;
    if (!baseId || toolIds.length === 0) return;
    const id = createNodeId();
    if (mode === 'group') dispatch(groupNodes(ids, id), `Grouper ${ids.length} pièces`);
    else dispatch(booleanNodes({ id, op: mode, baseId, toolIds }), { union: 'Fusionner', subtract: 'Soustraire', intersect: 'Intersection' }[mode]);
    select(id);
  };

  return (
    <div className="flex flex-col gap-4">
      <Tool icon={Scissors} title="Couper" hint="Plan de coupe, ou soustraction d’une pièce par une autre">
        {!single && !siblings && <Requirement>Sélectionnez une pièce à couper, ou deux pièces pour soustraire la seconde de la première.</Requirement>}
        {single && !cuttable && <Requirement>Cette pièce fait partie d’une opération : sélectionnez l’opération entière pour la couper.</Requirement>}
        {cuttable && !cutPreview && (
          <ActionButton icon={Scissors} onClick={() => armCut()}>
            Placer un plan de coupe
          </ActionButton>
        )}
        {cuttable && cutPreview && cutAxis && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              {AXES.map((axis) => (
                <Pill key={axis.id} selected={cutPreview.axis === axis.id} onClick={() => armCut(axis.id)}>
                  {axis.label}
                </Pill>
              ))}
            </div>
            <NumberField
              label={`Position du plan, ${cutAxis.from}`}
              unit={unit}
              min={0}
              max={toUnit(cutLength, unit)}
              step={unit === 'cm' ? 1 : 10}
              value={toUnit(cutPreview.position - cutMin, unit)}
              onCommit={(value) => setCutPreview({ ...cutPreview, position: round(cutMin + fromUnit(value, unit), 5) })}
            />
            <input
              type="range"
              aria-label="Position du plan de coupe"
              min={0}
              max={cutLength}
              step={cm(0.5)}
              value={cutPreview.position - cutMin}
              onChange={(event) => setCutPreview({ ...cutPreview, position: round(cutMin + event.target.valueAsNumber, 5) })}
              className="h-6 w-full accent-brand"
            />
            <div className="flex flex-wrap gap-1.5">
              <Pill selected={cutPreview.keep === 'min'} onClick={() => setCutPreview({ ...cutPreview, keep: 'min' })}>
                {cutAxis.keepMin}
              </Pill>
              <Pill selected={cutPreview.keep === 'max'} onClick={() => setCutPreview({ ...cutPreview, keep: 'max' })}>
                {cutAxis.keepMax}
              </Pill>
            </div>
            <div className="flex gap-2">
              <ActionButton icon={Scissors} primary onClick={() => applyCut(cutPreview)}>
                Couper
              </ActionButton>
              <ActionButton onClick={() => setCutPreview(null)}>Annuler</ActionButton>
            </div>
          </div>
        )}
        {siblings && (
          <ActionButton icon={Scissors} disabled={locked} onClick={() => attach('subtract')}>
            Soustraire de « {getNode(doc, ids[0] as NodeId).name} »
          </ActionButton>
        )}
      </Tool>

      <Tool icon={SquareDashed} title="Vider" hint="Creuse un volume plein en caisson, avec une épaisseur de paroi">
        {!single ? (
          <Requirement>Sélectionnez un volume plein (bloc, cylindre, sphère ou pièce fusionnée).</Requirement>
        ) : singleNode?.kind === 'shell' ? (
          <Requirement>Cette pièce est déjà évidée : réglez sa paroi dans l’onglet Propriétés.</Requirement>
        ) : (
          <div className="flex flex-col gap-3">
            <NumberField
              label="Épaisseur de paroi"
              unit={unit}
              min={unit === 'cm' ? 0.1 : 1}
              step={unit === 'cm' ? 0.1 : 1}
              value={toUnit(wall, unit)}
              onCommit={(value) => setWall(fromUnit(value, unit))}
            />
            <div>
              <p className="mb-1.5 text-[0.6875rem] font-semibold text-muted">Faces ouvertes</p>
              <div className="flex flex-wrap gap-1.5">
                {FACES.map((face) => (
                  <Pill
                    key={face.id}
                    selected={openFaces.includes(face.id)}
                    onClick={() =>
                      setOpenFaces((current) => (current.includes(face.id) ? current.filter((f) => f !== face.id) : [...current, face.id]))
                    }
                  >
                    {face.label}
                  </Pill>
                ))}
              </div>
            </div>
            <ActionButton icon={SquareDashed} primary disabled={locked} onClick={applyHollow}>
              Vider la pièce
            </ActionButton>
          </div>
        )}
      </Tool>

      <Tool icon={Link2} title="Attacher" hint="Aligne bord à bord, puis fusionne ou groupe les pièces">
        {ids.length < 2 ? (
          <Requirement>Sélectionnez au moins deux pièces (Maj + clic). La première sert de référence.</Requirement>
        ) : !siblings ? (
          <Requirement>Ces pièces n’appartiennent pas au même groupe : dégroupez-les ou sélectionnez leurs parents.</Requirement>
        ) : (
          <div className="flex flex-col gap-3">
            <div>
              <p className="mb-1.5 text-[0.6875rem] font-semibold text-muted">
                Aligner sur « {getNode(doc, ids[0] as NodeId).name} »
              </p>
              <div className="mb-2 flex gap-1.5">
                {AXES.map((axis) => (
                  <Pill key={axis.id} selected={alignAxis === axis.id} onClick={() => setAlignAxis(axis.id)}>
                    {axis.label}
                  </Pill>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALIGNMENTS[alignAxis].map((alignment) => (
                  <Pill
                    key={alignment.mode}
                    selected={false}
                    disabled={locked}
                    onClick={() => dispatch(alignNodes(ids, alignAxis, alignment.mode), `Aligner : ${alignment.label.toLowerCase()}`)}
                  >
                    {alignment.label}
                  </Pill>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <ActionButton icon={Link2} primary disabled={locked} onClick={() => attach('union')}>
                Fusionner
              </ActionButton>
              <ActionButton disabled={locked} onClick={() => attach('group')}>
                Grouper
              </ActionButton>
              <ActionButton disabled={locked} onClick={() => attach('intersect')}>
                Intersection
              </ActionButton>
            </div>
            <p className="text-xs text-muted">
              Fusionner soude les pièces en une seule ; Grouper les garde distinctes mais solidaires.
            </p>
          </div>
        )}
      </Tool>

      <div className="grid grid-cols-3 gap-2">
        <QuickAction
          icon={Copy}
          label="Dupliquer"
          disabled={ids.length === 0}
          onClick={() => dispatch(duplicateNodes({ ids, newId: createNodeId }), 'Dupliquer')}
        />
        <QuickAction
          icon={ArrowDownToLine}
          label="Poser au sol"
          disabled={ids.length === 0 || locked}
          onClick={() => dispatch(dropToFloor(ids), 'Poser au sol')}
        />
        <QuickAction
          icon={Trash2}
          label="Supprimer"
          disabled={ids.length === 0 || locked}
          onClick={() => dispatch(deleteNodes(ids), ids.length > 1 ? `Supprimer ${ids.length} pièces` : 'Supprimer')}
        />
      </div>
    </div>
  );
}

/* ── Briques d'interface ──────────────────────────────────────────────────────────────── */

function Tool({ icon: Icon, title, hint, children }: { icon: LucideIcon; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/70 bg-white/55 p-3.5">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
          <Icon size={17} aria-hidden />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="text-[0.6875rem] leading-tight text-muted">{hint}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function Requirement({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-sunken/70 px-3 py-2.5 text-xs text-ink-soft">{children}</p>;
}

interface ActionButtonProps {
  icon?: LucideIcon;
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}

function ActionButton({ icon: Icon, primary, disabled, onClick, children }: ActionButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={
        primary
          ? 'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-strong disabled:opacity-40'
          : 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold hover:bg-sunken/60 disabled:opacity-40'
      }
    >
      {Icon && <Icon size={16} aria-hidden />}
      <span className="truncate">{children}</span>
    </button>
  );
}

function QuickAction({ icon: Icon, label, disabled, onClick }: { icon: LucideIcon; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl border border-white/70 bg-white/55 text-[0.6875rem] font-semibold text-ink-soft transition-colors hover:border-line-strong hover:text-ink disabled:opacity-40"
    >
      <Icon size={17} aria-hidden />
      {label}
    </button>
  );
}
