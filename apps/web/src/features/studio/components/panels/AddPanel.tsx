import { addPrimitive } from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import { shapeSize } from '@spacefit/core/geometry';
import { createNodeId } from '@spacefit/core/scene';
import { cm, round } from '@spacefit/core/units';
import { PRIMITIVES, type PrimitiveDefinition } from '../../primitives';
import { useStudioStore } from '../../store/studioStore';
import { TEMPLATES } from '../../templates';

/** Bibliothèque de primitives et modèles de départ. */
export function AddPanel() {
  const isEmpty = useStudioStore((state) => state.doc.rootIds.length === 0);

  const add = (definition: PrimitiveDefinition) => {
    const { doc, dispatch, select } = useStudioStore.getState();
    const shape = definition.create();
    const size = shapeSize(shape);
    // La nouvelle pièce est posée au sol, à droite de l'existant : rien ne se chevauche.
    const x = doc.rootIds.length === 0 ? 0 : (computeExactBounds(doc).max[0] ?? 0) + size.width / 2 + cm(5);
    const count = Object.values(doc.nodes).filter((node) => node.kind === 'primitive' && node.shape.type === shape.type).length;
    const id = createNodeId();
    dispatch(
      addPrimitive({
        id,
        name: `${definition.label} ${count + 1}`,
        shape,
        material: { preset: 'oak' },
        position: [round(x, 4), round(size.height / 2, 6), 0],
      }),
      `Ajouter ${definition.label.toLowerCase()}`,
    );
    select(id);
  };

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="add-title">
        <h2 id="add-title" className="mb-2.5 text-[0.6875rem] font-extrabold tracking-wider text-muted uppercase">
          Ajouter une pièce
        </h2>
        <div className="grid grid-cols-3 gap-2">
          {PRIMITIVES.map((definition) => (
            <button
              key={definition.type}
              type="button"
              title={definition.hint}
              onClick={() => add(definition)}
              className="flex h-[4.25rem] flex-col items-center justify-center gap-1.5 rounded-2xl border border-line bg-surface text-[0.6875rem] font-bold text-ink-soft transition-colors hover:border-brand hover:text-ink"
            >
              <definition.icon size={20} className="text-brand" aria-hidden />
              {definition.label}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="templates-title">
        <h2 id="templates-title" className="mb-2.5 text-[0.6875rem] font-extrabold tracking-wider text-muted uppercase">
          Partir d’un modèle
        </h2>
        <div className="flex flex-col gap-2">
          {TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => useStudioStore.getState().loadDocument(template.create())}
              className="rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-left transition-colors hover:border-brand"
            >
              <span className="block text-sm font-bold">{template.label}</span>
              <span className="block text-xs text-muted">{template.hint}</span>
            </button>
          ))}
        </div>
        {!isEmpty && (
          <p className="mt-2 text-xs text-muted">
            Un modèle ouvre une nouvelle création ; celle en cours reste dans « Créations ».
          </p>
        )}
      </section>
    </div>
  );
}
