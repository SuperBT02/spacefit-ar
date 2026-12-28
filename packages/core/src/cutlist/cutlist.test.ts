import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { addPrimitive, booleanNodes, cutNode, groupNodes, hollowNode, type Recipe } from '@spacefit/core/commands';
import type { NodeId, SceneDocument } from '@spacefit/core/scene';
import { cm } from '@spacefit/core/units';
import { cutListToCsv } from './csv';
import { computeCutList } from './cutlist';
import { planSheets, STANDARD_SHEET } from './nesting';

const id = (name: string) => name as NodeId;
const OAK = { preset: 'oak' } as const;

function build(recipes: Recipe[]): SceneDocument {
  const empty: SceneDocument = { schemaVersion: 1, id: 'test', name: 'Test', rootIds: [], nodes: {}, materials: {}, meta: { source: 'studio', createdAt: 0, updatedAt: 0 } };
  return produce(empty, (draft) => {
    for (const recipe of recipes) recipe(draft as SceneDocument);
  });
}

/** L'étagère cube du Studio : caisson évidé ouvert en façade, une tablette, quatre pieds. */
function shelf(): SceneDocument {
  const legs = ['a', 'b', 'c', 'd'];
  return build([
    addPrimitive({ id: id('bloc'), name: 'Bloc', shape: { type: 'box', width: cm(60), depth: cm(40), height: cm(60) }, material: OAK, position: [0, cm(42), 0] }),
    hollowNode({ id: id('caisson'), sourceId: id('bloc'), wall: cm(1.8), openFaces: ['front'] }),
    addPrimitive({ id: id('tablette'), name: 'Tablette', shape: { type: 'panel', width: cm(56.4), depth: cm(37), thickness: cm(1.8) }, material: OAK, position: [0, cm(42), 0] }),
    ...legs.map((leg, i) =>
      addPrimitive({ id: id(leg), name: `Pied ${i + 1}`, shape: { type: 'cylinder', radius: cm(1.4), height: cm(12) }, material: { preset: 'blackMetal' }, position: [cm(i * 10), cm(6), 0] }),
    ),
    groupNodes(legs.map(id), id('pietement'), 'Piètement'),
  ]);
}

describe('fiche de débit', () => {
  it('débite un caisson évidé en panneaux', () => {
    const list = computeCutList(shelf());
    const find = (name: string) => list.parts.find((part) => part.name === name);
    expect(find('Côté')).toMatchObject({ quantity: 2, kind: 'board' });
    expect(find('Côté')?.length).toBeCloseTo(cm(60), 6);
    expect(find('Côté')?.width).toBeCloseTo(cm(40), 6);
    expect(find('Côté')?.thickness).toBeCloseTo(cm(1.8), 6);
    // Dessus et dessous s'insèrent entre les côtés : 60 − 2 × 1,8 = 56,4 cm.
    expect(find('Dessus / Dessous')).toMatchObject({ quantity: 2 });
    expect(find('Dessus / Dessous')?.length).toBeCloseTo(cm(56.4), 6);
    expect(find('Fond')?.length).toBeCloseTo(cm(56.4), 6);
    expect(find('Fond')?.width).toBeCloseTo(cm(56.4), 6);
    // Façade ouverte : pas de panneau.
    expect(find('Façade')).toBeUndefined();
    expect(find('Tablette')).toMatchObject({ quantity: 1, kind: 'board' });
  });

  it('regroupe les pièces identiques et décrit les ronds par leur diamètre', () => {
    const list = computeCutList(shelf());
    const legs = list.parts.find((part) => part.name === 'Pied');
    expect(legs).toMatchObject({ quantity: 4, kind: 'rod', thickness: null });
    expect(legs?.length).toBeCloseTo(cm(12), 6);
    expect(legs?.width).toBeCloseTo(cm(2.8), 6);
    expect(list.pieceCount).toBe(10);
    expect(list.parts.map((part) => part.ref)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('totalise la surface de panneau et la longueur de chant', () => {
    const list = computeCutList(shelf());
    // 2 × 0,6 × 0,4 + 2 × 0,564 × 0,4 + 0,564² + 0,564 × 0,37
    expect(list.boardArea).toBeCloseTo(0.48 + 0.4512 + 0.318096 + 0.20868, 3);
    expect(list.boards).toHaveLength(1);
    expect(list.boards[0]).toMatchObject({ pieces: 6, materialLabel: 'Chêne clair' });
    expect(list.edgeLength).toBeGreaterThan(10);
  });

  it('liste une pièce recoupée à sa cote finale', () => {
    const doc = build([
      addPrimitive({ id: id('planche'), name: 'Planche', shape: { type: 'panel', width: cm(100), depth: cm(30), thickness: cm(2) }, material: OAK, position: [0, cm(1), 0] }),
      cutNode({ id: id('coupe'), cutterId: id('lame'), targetId: id('planche'), axis: 'x', position: cm(20), keep: 'min' }),
    ]);
    const [part] = computeCutList(doc).parts;
    expect(part?.length).toBeCloseTo(cm(70), 4);
    expect(part?.width).toBeCloseTo(cm(30), 4);
    expect(part?.notes).toEqual([]);
  });

  it('signale un usinage quand la découpe n’est pas traversante', () => {
    const doc = build([
      addPrimitive({ id: id('plateau'), name: 'Plateau', shape: { type: 'panel', width: cm(100), depth: cm(60), thickness: cm(3) }, material: OAK, position: [0, 0, 0] }),
      addPrimitive({ id: id('trou'), name: 'Trou', shape: { type: 'cylinder', radius: cm(10), height: cm(10) }, material: OAK, position: [0, 0, 0] }),
      booleanNodes({ id: id('perce'), op: 'subtract', baseId: id('plateau'), toolIds: [id('trou')] }),
    ]);
    const list = computeCutList(doc);
    expect(list.parts).toHaveLength(1);
    expect(list.parts[0]?.length).toBeCloseTo(cm(100), 4);
    expect(list.parts[0]?.notes).toEqual(['machined']);
  });

  it('ignore les pièces masquées', () => {
    const doc = produce(shelf(), (draft) => {
      const node = draft.nodes[id('tablette')];
      if (node) node.visible = false;
    });
    expect(computeCutList(doc).parts.some((part) => part.name === 'Tablette')).toBe(false);
  });

  it('exporte un CSV lisible par un tableur français', () => {
    const csv = cutListToCsv(computeCutList(shelf()));
    const lines = csv.trim().split('\r\n');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain('Longueur (cm)');
    expect(lines.some((line) => line.includes(';Côté;Panneau;2;60;40;1,8;Chêne clair;'))).toBe(true);
  });
});

describe('plan de découpe', () => {
  it('place tous les panneaux de l’étagère sur une seule plaque, sans chevauchement', () => {
    const [plan] = planSheets(computeCutList(shelf()));
    expect(plan?.sheets).toHaveLength(1);
    const placements = plan?.sheets[0]?.placements ?? [];
    expect(placements).toHaveLength(6);
    for (const item of placements) {
      expect(item.x + item.length).toBeLessThanOrEqual(STANDARD_SHEET.length + 1e-6);
      expect(item.y + item.width).toBeLessThanOrEqual(STANDARD_SHEET.width + 1e-6);
    }
    for (const [i, a] of placements.entries()) {
      for (const b of placements.slice(i + 1)) {
        const apart = a.x + a.length <= b.x + 1e-6 || b.x + b.length <= a.x + 1e-6 || a.y + a.width <= b.y + 1e-6 || b.y + b.width <= a.y + 1e-6;
        expect(apart).toBe(true);
      }
    }
  });

  it('ouvre une deuxième plaque quand la première est pleine', () => {
    const doc = build(
      Array.from({ length: 5 }, (_, i) =>
        addPrimitive({ id: id(`p${i}`), name: 'Plan', shape: { type: 'panel', width: cm(200), depth: cm(60), thickness: cm(2) }, material: OAK, position: [0, i, 0] }),
      ),
    );
    const [plan] = planSheets(computeCutList(doc));
    expect(plan?.sheets).toHaveLength(3);
    expect(plan?.sheets[0]?.placements).toHaveLength(2);
  });

  it('met à part une pièce plus grande que la plaque', () => {
    const doc = build([
      addPrimitive({ id: id('long'), name: 'Plan long', shape: { type: 'panel', width: cm(300), depth: cm(60), thickness: cm(2) }, material: OAK, position: [0, 0, 0] }),
    ]);
    const [plan] = planSheets(computeCutList(doc));
    expect(plan?.oversize).toEqual(['A']);
    expect(plan?.sheets).toHaveLength(0);
  });
});
