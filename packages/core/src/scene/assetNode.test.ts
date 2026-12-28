import { describe, expect, it } from 'vitest';
import {
  addAsset,
  addPrimitive,
  applyGizmoTransform,
  booleanNodes,
  cutNode,
  duplicateNodes,
  hollowNode,
  setAssetPartMaterial,
  type Recipe,
} from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import { computeCutList } from '@spacefit/core/cutlist';
import { computeBounds } from '@spacefit/core/geometry';
import { applyCommand, EMPTY_HISTORY, undo, type HistoryState } from '@spacefit/core/history';
import {
  createAssetDocument,
  getAssetNodes,
  isSceneDocument,
  migrateDocument,
  packDocument,
  UnshareableDocumentError,
  type MaterialId,
  type NodeId,
  type SceneDocument,
} from '@spacefit/core/scene';

const ASSET_ID = '3f2b7c1e-9a4d-4e6f-8b2a-1c5d7e9f0a3b';
const SHA = 'c'.repeat(64);
const SIZE = { width: 1.6, depth: 0.45, height: 0.8 };
const id = (name: string) => name as NodeId;

function v1(): SceneDocument {
  return { schemaVersion: 1, id: 'c_v1', name: 'Table', rootIds: [], nodes: {}, materials: {}, meta: { source: 'studio', createdAt: 0, updatedAt: 0 } };
}

function run(doc: SceneDocument, ...recipes: Recipe[]): HistoryState {
  return recipes.reduce<HistoryState>((state, recipe, index) => applyCommand(state, recipe, `étape ${index}`), { doc, history: EMPTY_HISTORY });
}

const buffet = addAsset({ id: id('buffet'), name: 'Buffet', assetId: ASSET_ID, sha256: SHA, size: SIZE });
const block = addPrimitive({ id: id('bloc'), name: 'Bloc', shape: { type: 'box', width: 0.4, depth: 0.4, height: 0.4 }, material: { preset: 'oak' } });

describe('document v2 : migration (EF-23)', () => {
  it('turns a v1 document into a valid v2 document without touching the original', () => {
    const original = run(v1(), block).doc;
    const frozen = JSON.stringify(original);
    const migrated = migrateDocument(original);
    expect(migrated.schemaVersion).toBe(2);
    expect({ ...migrated, schemaVersion: 1 }).toEqual(original);
    expect(JSON.stringify(original)).toBe(frozen);
    expect(isSceneDocument(migrated)).toBe(true);
    expect(migrateDocument(migrated)).toBe(migrated);
  });

  it('keeps reading a v1 document as it is', () => {
    const original = run(v1(), block).doc;
    expect(original.schemaVersion).toBe(1);
    expect(isSceneDocument(original)).toBe(true);
    expect(computeBounds(original).size).toEqual({ width: 0.4, depth: 0.4, height: 0.4 });
  });

  it('moves a document to v2 the moment an imported file enters it, and back on undo', () => {
    const state = run(v1(), block, buffet);
    expect(state.doc.schemaVersion).toBe(2);
    expect(isSceneDocument(state.doc)).toBe(true);
    expect(undo(state).doc.schemaVersion).toBe(1);
    expect(isSceneDocument(undo(state).doc)).toBe(true);
  });
});

describe('document v2 : nœud asset', () => {
  it('references the file and its fingerprint, never its content', () => {
    const doc = createAssetDocument({ assetId: ASSET_ID, sha256: SHA, name: 'Buffet', size: SIZE }, 1);
    expect(isSceneDocument(doc)).toBe(true);
    const [node] = getAssetNodes(doc);
    expect(node).toMatchObject({ kind: 'asset', assetId: ASSET_ID, sha256: SHA, size: SIZE, partMaterials: {} });
    expect(JSON.stringify(doc).length).toBeLessThan(700);
  });

  it('sits on the floor at 1:1 and counts for its measured bounding box', () => {
    const { doc } = run(v1(), buffet);
    expect(computeBounds(doc).min[1]).toBe(0);
    expect(computeBounds(doc).size).toEqual(SIZE);
    expect(computeExactBounds(doc).size).toEqual(SIZE);
  });

  it('refuses an asset node in a v1 document, a malformed reference and an unknown part material', () => {
    const { doc } = run(v1(), buffet);
    expect(isSceneDocument({ ...doc, schemaVersion: 1 })).toBe(false);
    const broken = (patch: Record<string, unknown>) => ({ ...doc, nodes: { buffet: { ...doc.nodes[id('buffet')], ...patch } } });
    expect(isSceneDocument(broken({ assetId: '../../autre-atelier' }))).toBe(false);
    expect(isSceneDocument(broken({ sha256: 'abc' }))).toBe(false);
    expect(isSceneDocument(broken({ size: { width: 1.6, depth: 0, height: 0.8 } }))).toBe(false);
    expect(isSceneDocument(broken({ partMaterials: { 'part-0': 'm_absente' } }))).toBe(false);
  });

  it('never stretches: a gizmo scale is dropped, position and rotation are kept', () => {
    const { doc } = run(v1(), buffet, applyGizmoTransform(id('buffet'), { position: [1, 0.4, 0], rotation: [0, Math.PI / 2, 0], scale: [2, 2, 2] }));
    const node = doc.nodes[id('buffet')];
    expect(node?.transform).toEqual({ position: [1, 0.4, 0], rotation: [0, Math.PI / 2, 0], scale: [1, 1, 1] });
    expect(computeBounds(doc).size).toEqual({ width: 0.45, depth: 1.6, height: 0.8 });
  });

  it('cannot be cut, hollowed or merged', () => {
    const before = run(v1(), buffet, block).doc;
    const after = run(
      before,
      booleanNodes({ id: id('op'), op: 'subtract', baseId: id('buffet'), toolIds: [id('bloc')] }),
      booleanNodes({ id: id('op2'), op: 'union', baseId: id('bloc'), toolIds: [id('buffet')] }),
      hollowNode({ id: id('vide'), sourceId: id('buffet'), wall: 0.018, openFaces: ['front'] }),
      cutNode({ id: id('coupe'), cutterId: id('lame'), targetId: id('buffet'), axis: 'x', position: 0.2, keep: 'min' }),
    ).doc;
    expect(after).toBe(before);
  });
});

describe('matière par pièce (EF-23)', () => {
  it('records a chosen material per part and leaves the other parts without any', () => {
    const { doc } = run(v1(), buffet, setAssetPartMaterial(id('buffet'), ['part-0', 'part-1'], { preset: 'oak' }));
    const node = getAssetNodes(doc)[0];
    expect(Object.keys(node?.partMaterials ?? {})).toEqual(['part-0', 'part-1']);
    expect(doc.materials[node?.partMaterials['part-0'] as MaterialId]).toEqual({ preset: 'oak' });
    expect(node?.partMaterials['part-2']).toBeUndefined();
    expect(isSceneDocument(doc)).toBe(true);
  });

  it('removes a choice and its unused material, in one undoable step', () => {
    const chosen = run(v1(), buffet, setAssetPartMaterial(id('buffet'), ['part-0'], { preset: 'walnut' }));
    const cleared = applyCommand(chosen, setAssetPartMaterial(id('buffet'), ['part-0'], null), 'retirer');
    expect(getAssetNodes(cleared.doc)[0]?.partMaterials).toEqual({});
    expect(cleared.doc.materials).toEqual({});
    expect(Object.keys(undo(cleared).doc.materials)).toHaveLength(1);
  });

  it('keeps part materials on a duplicate', () => {
    const { doc } = run(v1(), buffet, setAssetPartMaterial(id('buffet'), ['part-0'], { preset: 'oak' }), duplicateNodes({ ids: [id('buffet')], newId: () => id('copie') }));
    const copy = doc.nodes[id('copie')];
    expect(copy?.kind === 'asset' && copy.partMaterials).toEqual({ 'part-0': 'm_buffet_part-0' });
    expect(isSceneDocument(doc)).toBe(true);
  });
});

describe('ce qu’un fichier importé ne fait pas', () => {
  it('is left out of the cut list: its parts are not recognised', () => {
    const { doc } = run(v1(), buffet, block);
    expect(computeCutList(doc).parts.map((part) => part.name)).toEqual(['Bloc']);
  });

  it('cannot travel in a public share link', () => {
    expect(() => packDocument(run(v1(), buffet).doc)).toThrow(UnshareableDocumentError);
    expect(() => packDocument(run(v1(), block).doc)).not.toThrow();
  });
});
