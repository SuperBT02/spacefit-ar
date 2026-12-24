import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { addPrimitive, booleanNodes, hollowNode, setTransform } from '@spacefit/core/commands';
import { applyCommand, EMPTY_HISTORY } from '@spacefit/core/history';
import type { NodeId, SceneDocument } from '@spacefit/core/scene';
import { evaluateNode, subtreeKey } from './evaluate';

const id = (name: string) => name as NodeId;

/** Volume d'un maillage fermé (somme des tétraèdres signés). */
function volume(geometry: BufferGeometry): number {
  const p = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index ? index.count : p.count;
  let total = 0;
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k)) as [number, number, number];
    total +=
      (p.getX(a) * (p.getY(b) * p.getZ(c) - p.getZ(b) * p.getY(c)) -
        p.getY(a) * (p.getX(b) * p.getZ(c) - p.getZ(b) * p.getX(c)) +
        p.getZ(a) * (p.getX(b) * p.getY(c) - p.getY(b) * p.getX(c))) /
      6;
  }
  return Math.abs(total);
}

function scene(): SceneDocument {
  let state = {
    doc: { schemaVersion: 1, id: 't', name: 't', rootIds: [], nodes: {}, materials: {}, meta: { source: 'studio', createdAt: 0, updatedAt: 0 } } as SceneDocument,
    history: EMPTY_HISTORY,
  };
  const add = (name: string, w: number, h: number, d: number, x: number) =>
    addPrimitive({ id: id(name), name, shape: { type: 'box', width: w, height: h, depth: d }, material: { preset: name === 'a' ? 'oak' : 'walnut' }, position: [x, 0, 0] });
  state = applyCommand(state, add('a', 1, 1, 1, 0), 'a');
  state = applyCommand(state, add('b', 1, 1, 1, 0.5), 'b');
  return state.doc;
}

const apply = (doc: SceneDocument, recipe: Parameters<typeof applyCommand>[1]) =>
  applyCommand({ doc, history: EMPTY_HISTORY }, recipe, 'x').doc;

describe('évaluation CSG', () => {
  it('soustraction, union et intersection de deux cubes décalés de moitié', () => {
    for (const [op, expected] of [['subtract', 0.5], ['union', 1.5], ['intersect', 0.5]] as const) {
      const doc = apply(scene(), booleanNodes({ id: id('op'), op, baseId: id('a'), toolIds: [id('b')] }));
      expect(volume(evaluateNode(doc, id('op')).geometry)).toBeCloseTo(expected, 4);
    }
  });

  it('conserve les matières des deux opérandes', () => {
    const doc = apply(scene(), booleanNodes({ id: id('op'), op: 'union', baseId: id('a'), toolIds: [id('b')] }));
    expect([...evaluateNode(doc, id('op')).materialIds].sort()).toEqual(['m_a', 'm_b']);
  });

  it('évide un cube fermé : volume = extérieur − cavité', () => {
    const doc = apply(scene(), hollowNode({ id: id('h'), sourceId: id('a'), wall: 0.1, openFaces: [] }));
    expect(volume(evaluateNode(doc, id('h')).geometry)).toBeCloseTo(1 - 0.8 ** 3, 4);
  });

  it('une face ouverte retire aussi la paroi correspondante', () => {
    const doc = apply(scene(), hollowNode({ id: id('h'), sourceId: id('a'), wall: 0.1, openFaces: ['top'] }));
    expect(volume(evaluateNode(doc, id('h')).geometry)).toBeCloseTo(1 - 0.8 * 0.8 * 0.9, 4);
  });

  it('met en cache par contenu : déplacer l’opération ne recalcule rien', () => {
    const doc = apply(scene(), booleanNodes({ id: id('op'), op: 'subtract', baseId: id('a'), toolIds: [id('b')] }));
    const first = evaluateNode(doc, id('op'));
    const moved = apply(doc, setTransform(id('op'), { position: [3, 0, 0] }));
    expect(subtreeKey(moved, id('op'))).toBe(subtreeKey(doc, id('op')));
    expect(evaluateNode(moved, id('op')).geometry).toBe(first.geometry);
    const edited = apply(doc, setTransform(id('b'), { position: [0.25, 0, 0] }));
    expect(evaluateNode(edited, id('op')).geometry).not.toBe(first.geometry);
  });
});
