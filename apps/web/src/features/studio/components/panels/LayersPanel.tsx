import { Box, Eye, EyeOff, FileBox, Group, Layers, Lock, LockOpen, Scissors, SquareDashed, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { renameNode, setLocked, setVisible } from '@spacefit/core/commands';
import { countPrimitives, getNode, type NodeId, type SceneDocument, type SceneNode } from '@spacefit/core/scene';
import { formatLength } from '@spacefit/core/units';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { useStudioStore } from '../../store/studioStore';

const KIND_ICONS: Record<SceneNode['kind'], LucideIcon> = {
  primitive: Box,
  group: Group,
  boolean: Scissors,
  shell: SquareDashed,
  asset: FileBox,
};

/** Résumé affiché à droite du nom : ce que fait le nœud. */
function describe(node: SceneNode, format: (meters: number) => string): string {
  switch (node.kind) {
    case 'primitive':
      return '';
    case 'group':
      return `Groupe · ${node.childIds.length}`;
    case 'boolean':
      return { union: 'Fusion', subtract: 'Découpe', intersect: 'Intersection' }[node.op];
    case 'shell':
      return `Vider ${format(node.wall)}`;
    case 'asset':
      return 'Fichier importé';
  }
}

/** Liste hiérarchique des pièces et opérations : sélection, renommage, visibilité, verrou. */
export function LayersPanel() {
  const doc = useStudioStore((state) => state.doc);
  const count = countPrimitives(doc);

  return (
    <section aria-labelledby="layers-title" className="flex min-h-0 flex-col">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="layers-title" className="text-xs font-semibold text-ink-soft">
          Calques
        </h2>
        <span className="text-xs text-muted">
          {count} {count > 1 ? 'pièces' : 'pièce'}
        </span>
      </div>

      {doc.rootIds.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink/25 px-3 py-5 text-center text-xs text-muted">
          <Layers size={18} className="mx-auto mb-1.5" aria-hidden />
          Les pièces ajoutées apparaîtront ici.
        </p>
      ) : (
        <ul className="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1" role="tree" aria-labelledby="layers-title">
          {doc.rootIds.map((id) => (
            <LayerRow key={id} doc={doc} id={id} depth={0} />
          ))}
        </ul>
      )}
    </section>
  );
}

interface LayerRowProps {
  doc: SceneDocument;
  id: NodeId;
  depth: number;
  /** Rôle dans l'opération parente, s'il y en a une. */
  role?: string;
}

function LayerRow({ doc, id, depth, role }: LayerRowProps) {
  const node = getNode(doc, id);
  const selected = useStudioStore((state) => state.selection.includes(id));
  const unit = usePrefsStore((state) => state.unit);
  const [editing, setEditing] = useState(false);
  const Icon = KIND_ICONS[node.kind];
  const detail = [role, describe(node, (meters) => formatLength(meters, unit))].filter(Boolean).join(' · ');
  const { dispatch, select } = useStudioStore.getState();

  const children: Array<{ id: NodeId; role?: string }> =
    node.kind === 'group'
      ? node.childIds.map((childId) => ({ id: childId }))
      : node.kind === 'boolean'
        ? [{ id: node.baseId, role: 'base' }, ...node.toolIds.map((toolId) => ({ id: toolId, role: node.op === 'union' ? 'ajouté' : 'outil' }))]
        : node.kind === 'shell'
          ? [{ id: node.sourceId, role: 'volume' }]
          : [];

  const commitName = (value: string) => {
    setEditing(false);
    if (value.trim() && value.trim() !== node.name) dispatch(renameNode(id, value), 'Renommer');
  };

  return (
    <li role="treeitem" aria-selected={selected} aria-level={depth + 1}>
      <div
        className={cn(
          'group flex h-11 items-center gap-1 rounded-xl pr-1 transition-colors lg:h-10',
          selected ? 'bg-brand-soft' : 'hover:bg-sunken/70',
          !node.visible && 'opacity-55',
        )}
        style={{ paddingLeft: 6 + depth * 14 }}
      >
        <button
          type="button"
          onClick={(event) => select(id, event.shiftKey || event.ctrlKey || event.metaKey)}
          onDoubleClick={() => setEditing(true)}
          title="Cliquer pour sélectionner, double-cliquer pour renommer"
          className="flex h-full min-w-0 flex-1 items-center gap-2 text-left"
        >
          <Icon size={15} className={cn('shrink-0', selected ? 'text-brand' : 'text-muted')} aria-hidden />
          {editing ? (
            <input
              autoFocus
              defaultValue={node.name}
              aria-label="Nom de la pièce"
              onClick={(event) => event.stopPropagation()}
              onBlur={(event) => commitName(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitName(event.currentTarget.value);
                if (event.key === 'Escape') setEditing(false);
                event.stopPropagation();
              }}
              className="h-7 w-full min-w-0 rounded-md border border-brand bg-surface px-1.5 text-sm font-semibold outline-none"
            />
          ) : (
            <span className="min-w-0 truncate text-sm">
              <span className={cn(selected ? 'font-semibold' : 'font-semibold', depth > 0 && !selected && 'text-ink-soft')}>
                {node.name}
              </span>
              {detail && <span className="text-xs text-muted"> · {detail}</span>}
            </span>
          )}
        </button>

        <RowToggle
          label={node.locked ? 'Déverrouiller' : 'Verrouiller'}
          active={node.locked}
          onClick={() => dispatch(setLocked(id, !node.locked), node.locked ? 'Déverrouiller' : 'Verrouiller')}
          icon={node.locked ? Lock : LockOpen}
        />
        <RowToggle
          label={node.visible ? 'Masquer' : 'Afficher'}
          active={!node.visible}
          onClick={() => dispatch(setVisible(id, !node.visible), node.visible ? 'Masquer' : 'Afficher')}
          icon={node.visible ? Eye : EyeOff}
        />
      </div>

      {children.length > 0 && (
        <ul role="group" className="flex flex-col gap-0.5">
          {children.map((child) => (
            <LayerRow key={child.id} doc={doc} id={child.id} depth={depth + 1} {...(child.role ? { role: child.role } : {})} />
          ))}
        </ul>
      )}
    </li>
  );
}

interface RowToggleProps {
  label: string;
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
}

function RowToggle({ label, active, onClick, icon: Icon }: RowToggleProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'grid size-11 shrink-0 place-items-center rounded-lg transition-opacity hover:bg-surface lg:size-8',
        active ? 'text-ink' : 'text-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-lg:opacity-100',
      )}
    >
      <Icon size={15} aria-hidden />
    </button>
  );
}
