import { MousePointerClick, Ungroup } from 'lucide-react';
import type { ReactNode } from 'react';
import { renameDocument, renameNode, setBooleanOp, setMaterial, setShape, setShell, setTransform, ungroupNode } from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import {
  countPrimitives,
  getNode,
  getPrimitives,
  type BooleanOp,
  type BoxFace,
  type MaterialSpec,
  type NodeId,
  type PrimitiveNode,
  type PrimitiveShape,
  type SceneNode,
  type Vec3,
} from '@spacefit/core/scene';
import { degToRad, formatDimensions, fromUnit, radToDeg, toUnit, type DisplayUnit } from '@spacefit/core/units';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { NumberField } from '@/ui';
import { PRIMITIVE_LABELS } from '../../primitives';
import { useStudioStore } from '../../store/studioStore';
import { MaterialPicker } from './MaterialPicker';

const FACES: ReadonlyArray<{ id: BoxFace; label: string }> = [
  { id: 'front', label: 'Avant' },
  { id: 'back', label: 'Arrière' },
  { id: 'top', label: 'Dessus' },
  { id: 'bottom', label: 'Dessous' },
  { id: 'left', label: 'Gauche' },
  { id: 'right', label: 'Droite' },
];

const OPERATIONS: ReadonlyArray<{ id: BooleanOp; label: string }> = [
  { id: 'subtract', label: 'Soustraire' },
  { id: 'union', label: 'Fusionner' },
  { id: 'intersect', label: 'Intersection' },
];

const FALLBACK_MATERIAL: MaterialSpec = { preset: 'oak' };

/** Propriétés de la sélection : dimensions exactes, position, rotation, opération, matière. */
export function InspectorPanel() {
  const doc = useStudioStore((state) => state.doc);
  const selection = useStudioStore((state) => state.selection);
  const unit = usePrefsStore((state) => state.unit);
  const { dispatch } = useStudioStore.getState();
  const ids = selection.filter((id) => id in doc.nodes);

  if (ids.length === 0) {
    const pieces = countPrimitives(doc);
    return (
      <div className="flex flex-col gap-5">
        <Section title="Création">
          <TextField label="Nom" value={doc.name} onCommit={(name) => dispatch(renameDocument(name), 'Renommer la création')} />
        </Section>
        {pieces > 0 ? (
          <Section title="Dimensions hors-tout" aside="L × P × H">
            <p className="text-xl font-semibold tracking-tight">{formatDimensions(computeExactBounds(doc).size, unit)}</p>
            <p className="text-xs text-muted">
              Calculées automatiquement sur {pieces} {pieces > 1 ? 'pièces' : 'pièce'}, découpes comprises.
            </p>
          </Section>
        ) : null}
        <p className="flex items-start gap-2.5 rounded-2xl bg-sunken/70 p-3.5 text-xs text-ink-soft">
          <MousePointerClick size={16} className="mt-0.5 shrink-0 text-brand" aria-hidden />
          Sélectionnez une pièce dans une vue ou dans les calques pour modifier ses dimensions, sa position et sa
          matière. Maj + clic en sélectionne plusieurs.
        </p>
      </div>
    );
  }

  const materialOf = (id: NodeId): MaterialSpec => {
    const [first] = getPrimitives(doc, id);
    return (first && doc.materials[first.materialId]) ?? FALLBACK_MATERIAL;
  };
  const onMaterial = (material: MaterialSpec, coalesce: boolean) =>
    dispatch(setMaterial(ids, material), 'Changer la matière', coalesce ? { coalesceKey: `material:${ids.join(',')}` } : {});

  if (ids.length > 1) {
    return (
      <div className="flex flex-col gap-5">
        <Section title={`${ids.length} pièces sélectionnées`}>
          <p className="text-xl font-semibold tracking-tight">{formatDimensions(computeExactBounds(doc, ids).size, unit)}</p>
          <p className="text-xs text-muted">Encombrement de la sélection. L’onglet Outils permet de les aligner et de les attacher.</p>
        </Section>
        <Section title="Matière" aside="appliquée à toutes">
          <MaterialPicker value={materialOf(ids[0] as NodeId)} onChange={onMaterial} />
        </Section>
      </div>
    );
  }

  const id = ids[0] as NodeId;
  const node = getNode(doc, id);
  const [px, py, pz] = node.transform.position;
  const [rx, ry, rz] = node.transform.rotation;
  const setPosition = (position: Vec3) => dispatch(setTransform(id, { position }), `Déplacer ${node.name}`);
  const setRotation = (rotation: Vec3) => dispatch(setTransform(id, { rotation }), `Tourner ${node.name}`);
  const length = (meters: number) => toUnit(meters, unit);
  const step = unit === 'cm' ? 1 : 10;

  return (
    <div className="flex flex-col gap-5">
      <Section title={kindLabel(node)}>
        <TextField label="Nom" value={node.name} onCommit={(name) => dispatch(renameNode(id, name), 'Renommer')} />
      </Section>

      {node.kind === 'primitive' && (
        <Section title="Dimensions" aside="saisie exacte">
          <ShapeFields node={node} unit={unit} onChange={(shape) => dispatch(setShape(id, shape), `Redimensionner ${node.name}`)} />
        </Section>
      )}

      {node.kind === 'shell' && (
        <Section title="Vider" aside="modifiable à tout moment" tinted>
          <NumberField
            label="Épaisseur de paroi"
            unit={unit}
            min={unit === 'cm' ? 0.1 : 1}
            step={unit === 'cm' ? 0.1 : 1}
            value={length(node.wall)}
            onCommit={(value) => dispatch(setShell(id, { wall: fromUnit(value, unit) }), 'Épaisseur de paroi')}
          />
          <p className="mt-3 mb-1.5 text-[0.6875rem] font-semibold text-muted">Faces ouvertes</p>
          <div className="flex flex-wrap gap-1.5">
            {FACES.map((face) => {
              const open = node.openFaces.includes(face.id);
              return (
                <Pill
                  key={face.id}
                  selected={open}
                  onClick={() =>
                    dispatch(
                      setShell(id, { openFaces: open ? node.openFaces.filter((f) => f !== face.id) : [...node.openFaces, face.id] }),
                      `${open ? 'Fermer' : 'Ouvrir'} la face ${face.label.toLowerCase()}`,
                    )
                  }
                >
                  {face.label}
                </Pill>
              );
            })}
          </div>
        </Section>
      )}

      {node.kind === 'boolean' && (
        <Section title="Opération" aside={`${node.toolIds.length + 1} pièces`} tinted>
          <div className="flex flex-wrap gap-1.5">
            {OPERATIONS.map((operation) => (
              <Pill
                key={operation.id}
                selected={node.op === operation.id}
                onClick={() => dispatch(setBooleanOp(id, operation.id), `Opération : ${operation.label.toLowerCase()}`)}
              >
                {operation.label}
              </Pill>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-soft">
            Les pièces d’origine restent modifiables : sélectionnez-les dans les calques pour ajuster la découpe.
          </p>
        </Section>
      )}

      {node.kind !== 'primitive' && (
        <button
          type="button"
          onClick={() => dispatch(ungroupNode(id), node.kind === 'group' ? 'Dégrouper' : 'Défaire l’opération')}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold hover:bg-sunken/60"
        >
          <Ungroup size={16} aria-hidden />
          {node.kind === 'group' ? 'Dégrouper' : 'Défaire l’opération'}
        </button>
      )}

      <Section title="Position" aside={node.parentId ? 'dans son groupe' : 'centre de la pièce'}>
        <div className="grid grid-cols-3 gap-2">
          <NumberField label="X" unit={unit} step={step} value={length(px)} onCommit={(v) => setPosition([fromUnit(v, unit), py, pz])} />
          <NumberField label="Y (hauteur)" unit={unit} step={step} value={length(py)} onCommit={(v) => setPosition([px, fromUnit(v, unit), pz])} />
          <NumberField label="Z" unit={unit} step={step} value={length(pz)} onCommit={(v) => setPosition([px, py, fromUnit(v, unit)])} />
        </div>
      </Section>

      <Section title="Rotation" aside="pas de 15° ou saisie libre">
        <div className="grid grid-cols-3 gap-2">
          <NumberField label="Axe X" unit="°" step={15} value={radToDeg(rx)} onCommit={(v) => setRotation([degToRad(v), ry, rz])} />
          <NumberField label="Axe Y" unit="°" step={15} value={radToDeg(ry)} onCommit={(v) => setRotation([rx, degToRad(v), rz])} />
          <NumberField label="Axe Z" unit="°" step={15} value={radToDeg(rz)} onCommit={(v) => setRotation([rx, ry, degToRad(v)])} />
        </div>
        <div className="mt-2 flex gap-1.5">
          {[-90, -15, 15, 90].map((delta) => (
            <Pill key={delta} selected={false} onClick={() => setRotation([rx, ry + degToRad(delta), rz])}>
              {delta > 0 ? `+${delta}°` : `−${Math.abs(delta)}°`}
            </Pill>
          ))}
          <Pill selected={false} onClick={() => setRotation([0, 0, 0])}>
            0°
          </Pill>
        </div>
      </Section>

      <Section title="Matière" aside={node.kind === 'primitive' ? undefined : 'toutes les pièces'}>
        <MaterialPicker value={materialOf(id)} onChange={onMaterial} />
      </Section>
    </div>
  );
}

function kindLabel(node: SceneNode): string {
  switch (node.kind) {
    case 'primitive':
      return PRIMITIVE_LABELS[node.shape.type];
    case 'group':
      return 'Groupe';
    case 'boolean':
      return 'Opération booléenne';
    case 'shell':
      return 'Volume évidé';
    case 'asset':
      return 'Fichier importé';
  }
}

/* ── Champs de dimensions par type de primitive ───────────────────────────────────────── */

interface ShapeFieldsProps {
  node: PrimitiveNode;
  unit: DisplayUnit;
  onChange: (shape: PrimitiveShape) => void;
}

function ShapeFields({ node, unit, onChange }: ShapeFieldsProps) {
  const { shape } = node;
  const step = unit === 'cm' ? 1 : 10;
  const min = unit === 'cm' ? 0.1 : 1;
  const field = (label: string, meters: number, apply: (meters: number) => PrimitiveShape, fine = false) => (
    <NumberField
      key={label}
      label={label}
      unit={unit}
      min={min}
      step={fine ? min : step}
      value={toUnit(meters, unit)}
      onCommit={(value) => onChange(apply(fromUnit(value, unit)))}
    />
  );

  switch (shape.type) {
    case 'box':
      return (
        <div className="grid grid-cols-3 gap-2">
          {field('Largeur', shape.width, (width) => ({ ...shape, width }))}
          {field('Profondeur', shape.depth, (depth) => ({ ...shape, depth }))}
          {field('Hauteur', shape.height, (height) => ({ ...shape, height }))}
        </div>
      );
    case 'panel':
      return (
        <div className="grid grid-cols-3 gap-2">
          {field('Largeur', shape.width, (width) => ({ ...shape, width }))}
          {field('Profondeur', shape.depth, (depth) => ({ ...shape, depth }))}
          {field('Épaisseur', shape.thickness, (thickness) => ({ ...shape, thickness }), true)}
        </div>
      );
    case 'cylinder':
      return (
        <div className="grid grid-cols-2 gap-2">
          {field('Diamètre', shape.radius * 2, (diameter) => ({ ...shape, radius: diameter / 2 }))}
          {field('Hauteur', shape.height, (height) => ({ ...shape, height }))}
        </div>
      );
    case 'sphere':
      return <div className="grid grid-cols-2 gap-2">{field('Diamètre', shape.radius * 2, (diameter) => ({ ...shape, radius: diameter / 2 }))}</div>;
    case 'tube':
      return (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-3 gap-2">
            {field(shape.profile === 'round' ? 'Diamètre' : 'Côté', shape.outer, (outer) => ({ ...shape, outer }), true)}
            {field('Paroi', shape.wall, (wall) => ({ ...shape, wall }), true)}
            {field('Longueur', shape.length, (length) => ({ ...shape, length }))}
          </div>
          <div className="flex gap-1.5">
            <Pill selected={shape.profile === 'round'} onClick={() => onChange({ ...shape, profile: 'round' })}>
              Profil rond
            </Pill>
            <Pill selected={shape.profile === 'square'} onClick={() => onChange({ ...shape, profile: 'square' })}>
              Profil carré
            </Pill>
          </div>
        </div>
      );
  }
}

/* ── Briques d'interface ──────────────────────────────────────────────────────────────── */

interface SectionProps {
  title: string;
  aside?: string | undefined;
  tinted?: boolean;
  children: ReactNode;
}

function Section({ title, aside, tinted, children }: SectionProps) {
  return (
    <section className={cn(tinted && 'rounded-2xl bg-brand-soft p-3.5')}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {aside && <span className="truncate text-[0.6875rem] text-muted">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

export function Pill({ selected, onClick, disabled, children }: { selected: boolean; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors disabled:opacity-40 lg:min-h-9',
        selected ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-soft hover:border-line-strong hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

function TextField({ label, value, onCommit }: { label: string; value: string; onCommit: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[0.6875rem] font-semibold text-muted">{label}</span>
      <input
        key={value}
        defaultValue={value}
        onBlur={(event) => event.currentTarget.value.trim() && event.currentTarget.value !== value && onCommit(event.currentTarget.value)}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        className="h-11 w-full rounded-xl border border-white/70 bg-white/55 px-3 text-sm font-semibold outline-none focus:border-brand"
      />
    </label>
  );
}
