import { describe, expect, it } from 'vitest';
import { computeExactBounds } from '@spacefit/core/csg';
import { computeBounds } from '@spacefit/core/geometry';
import { applyCommand, EMPTY_HISTORY, redo, undo, type HistoryState } from '@spacefit/core/history';
import type { NodeId, PrimitiveShape, SceneDocument } from '@spacefit/core/scene';
import { cm } from '@spacefit/core/units';
import {
  addPrimitive,
  alignNodes,
  applyGizmoTransform,
  booleanNodes,
  cutNode,
  deleteNodes,
  dropToFloor,
  duplicateNodes,
  groupNodes,
  hollowNode,
  moveNodes,
  setMaterial,
  setShape,
  setTransform,
  ungroupNode,
  type Recipe,
} from './commands';

const id = (name: string) => name as NodeId;
const box = (w: number, h: number, d: number): PrimitiveShape => ({ type: 'box', width: cm(w), height: cm(h), depth: cm(d) });

function emptyDoc(): SceneDocument {
  return {
    schemaVersion: 1,
    id: 'test',
    name: 'Test',
    rootIds: [],
    nodes: {},
    materials: {},
    meta: { source: 'studio', createdAt: 0, updatedAt: 0 },
  };
}

function run(state: HistoryState, ...recipes: Recipe[]): HistoryState {
  return recipes.reduce((s, recipe, i) => applyCommand(s, recipe, `étape ${i}`), state);
}

const start = (): HistoryState => ({ doc: emptyDoc(), history: EMPTY_HISTORY });
const add = (name: string, shape: PrimitiveShape, x = 0) =>
  addPrimitive({ id: id(name), name, shape, material: { preset: 'oak' }, position: [cm(x), shape.type === 'box' ? shape.height / 2 : 0, 0] });

describe('commandes — pièces', () => {
  it('ajoute une primitive posée au sol avec sa propre matière', () => {
    const { doc } = run(start(), addPrimitive({ id: id('a'), name: 'Bloc', shape: box(60, 40, 30), material: { preset: 'walnut' } }));
    expect(doc.rootIds).toEqual(['a']);
    expect(computeBounds(doc).min[1]).toBe(0);
    expect(computeBounds(doc).size).toEqual({ width: 0.6, height: 0.4, depth: 0.3 });
    expect(doc.materials['m_a' as never]).toEqual({ preset: 'walnut' });
  });

  it('convertit une mise à l’échelle du gizmo en vraies dimensions', () => {
    const { doc } = run(
      start(),
      add('a', box(60, 40, 30)),
      applyGizmoTransform(id('a'), { position: [0, 0.2, 0], rotation: [0, 0, 0], scale: [2, 1, 0.5] }),
    );
    const node = doc.nodes[id('a')];
    expect(node?.transform.scale).toEqual([1, 1, 1]);
    expect(node?.kind === 'primitive' && node.shape).toMatchObject({ width: 1.2, height: 0.4, depth: 0.15 });
  });

  it('refuse les dimensions nulles ou négatives', () => {
    const { doc } = run(start(), add('a', box(60, 40, 30)), setShape(id('a'), box(-5, 0, 30)));
    const node = doc.nodes[id('a')];
    expect(node?.kind === 'primitive' && node.shape).toMatchObject({ width: 0.001, height: 0.001 });
  });

  it('duplique avec de nouveaux identifiants et une matière indépendante', () => {
    let n = 0;
    const state = run(start(), add('a', box(60, 40, 30)), duplicateNodes({ ids: [id('a')], newId: () => id(`copy${(n += 1)}`) }));
    const withPaint = run(state, setMaterial([id('copy1')], { preset: 'lacquer', color: '#ff0000' }));
    expect(withPaint.doc.rootIds).toEqual(['a', 'copy1']);
    expect(withPaint.doc.materials['m_a' as never]).toEqual({ preset: 'oak' });
    expect(withPaint.doc.materials['m_copy1' as never]).toEqual({ preset: 'lacquer', color: '#ff0000' });
    expect(computeBounds(withPaint.doc, [id('copy1')]).center[0]).toBeCloseTo(0.1);
  });

  it('supprime et nettoie les matières orphelines', () => {
    const { doc } = run(start(), add('a', box(60, 40, 30)), add('b', box(10, 10, 10)), deleteNodes([id('a')]));
    expect(doc.rootIds).toEqual(['b']);
    expect(Object.keys(doc.materials)).toEqual(['m_b']);
  });
});

describe('commandes — attacher', () => {
  const two = () => run(start(), add('a', box(60, 60, 40)), add('b', box(60, 40, 40), 100));

  it('aligne bord à bord puis groupe', () => {
    const { doc } = run(two(), alignNodes([id('a'), id('b')], 'x', 'after'), groupNodes([id('a'), id('b')], id('g')));
    expect(doc.rootIds).toEqual(['g']);
    expect(computeBounds(doc, [id('b')]).min[0]).toBeCloseTo(0.3); // collé à la face droite de A
    expect(computeBounds(doc).size.width).toBeCloseTo(1.2);
  });

  it('dégroupe sans déplacer les pièces, même si le groupe a bougé', () => {
    const grouped = run(two(), groupNodes([id('a'), id('b')], id('g')), setTransform(id('g'), { position: [1, 0, 2], rotation: [0, Math.PI / 2, 0] }));
    const before = computeBounds(grouped.doc);
    const { doc } = run(grouped, ungroupNode(id('g')));
    expect(doc.rootIds).toEqual(['a', 'b']);
    const after = computeBounds(doc);
    expect(after.min[0]).toBeCloseTo(before.min[0] ?? 0, 5);
    expect(after.size.depth).toBeCloseTo(before.size.depth, 5);
  });

  it('fusionne (union) en un seul nœud', () => {
    const { doc } = run(two(), alignNodes([id('a'), id('b')], 'x', 'after'), booleanNodes({ id: id('u'), op: 'union', baseId: id('a'), toolIds: [id('b')] }));
    expect(doc.rootIds).toEqual(['u']);
    expect(doc.nodes[id('a')]?.parentId).toBe('u');
    expect(computeExactBounds(doc).size).toEqual({ width: 1.2, height: 0.6, depth: 0.4 });
  });

  it('supprimer l’outil d’une opération restitue la pièce de base', () => {
    const { doc } = run(two(), booleanNodes({ id: id('s'), op: 'subtract', baseId: id('a'), toolIds: [id('b')] }), deleteNodes([id('b')]));
    expect(doc.rootIds).toEqual(['a']);
    expect(doc.nodes[id('s')]).toBeUndefined();
    expect(doc.nodes[id('a')]?.parentId).toBeNull();
  });

  it('pose au sol et déplace dans le repère monde', () => {
    const { doc } = run(two(), moveNodes([id('a')], [0, 0.5, 0.2]), dropToFloor([id('a')]));
    const bounds = computeBounds(doc, [id('a')]);
    expect(bounds.min[1]).toBeCloseTo(0);
    expect(bounds.center[2]).toBeCloseTo(0.2);
  });
});

describe('commandes — couper et vider (CSG)', () => {
  it('coupe un panneau de 80 cm à 52 cm en gardant la gauche', () => {
    const state = run(start(), add('p', box(80, 4, 40)));
    const { doc } = run(state, cutNode({ id: id('cut'), cutterId: id('k'), targetId: id('p'), axis: 'x', position: cm(12), keep: 'min' }));
    expect(doc.rootIds).toEqual(['cut']);
    const size = computeExactBounds(doc).size;
    expect(size.width).toBeCloseTo(0.52, 4);
    expect(size.depth).toBeCloseTo(0.4, 4);
    expect(size.height).toBeCloseTo(0.04, 4);
  });

  it('ignore un plan de coupe situé hors de la pièce', () => {
    const state = run(start(), add('p', box(80, 4, 40)));
    const after = run(state, cutNode({ id: id('cut'), cutterId: id('k'), targetId: id('p'), axis: 'x', position: cm(90), keep: 'min' }));
    expect(after).toBe(state);
  });

  it('vide un bloc sans changer son encombrement', () => {
    const { doc } = run(start(), add('b', box(60, 60, 40)), hollowNode({ id: id('h'), sourceId: id('b'), wall: cm(1.8), openFaces: ['front'] }));
    expect(doc.rootIds).toEqual(['h']);
    expect(computeExactBounds(doc).size).toEqual({ width: 0.6, height: 0.6, depth: 0.4 });
  });
});

describe('historique', () => {
  it('annule et rétablit à l’identique', () => {
    const a = run(start(), add('a', box(60, 60, 40)));
    const b = run(a, hollowNode({ id: id('h'), sourceId: id('a'), wall: cm(2), openFaces: [] }));
    const undone = undo(b);
    expect(undone.doc).toEqual(a.doc);
    expect(redo(undone).doc).toEqual(b.doc);
    expect(undo(undo(undone)).doc.rootIds).toEqual([]);
  });

  it('fusionne les étapes continues de même clé', () => {
    let state = run(start(), add('a', box(60, 60, 40)));
    for (let i = 1; i <= 5; i += 1) {
      state = applyCommand(state, setTransform(id('a'), { position: [i / 10, 0.3, 0] }), 'Déplacer', { coalesceKey: 'move:a', now: 1000 + i * 100 });
    }
    expect(state.history.past).toHaveLength(2);
    expect(undo(state).doc.nodes[id('a')]?.transform.position).toEqual([0, 0.3, 0]);
  });

  it('une nouvelle action efface la pile Rétablir', () => {
    const state = undo(run(start(), add('a', box(1, 1, 1)), add('b', box(1, 1, 1))));
    expect(state.history.future).toHaveLength(1);
    expect(run(state, add('c', box(1, 1, 1))).history.future).toHaveLength(0);
  });
});
