import { Mesh, type Group } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addAsset, setAssetPartMaterial } from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import { applyCommand, EMPTY_HISTORY } from '@spacefit/core/history';
import { boxGlb } from '@spacefit/core/import';
import type { NodeId, SceneDocument } from '@spacefit/core/scene';
import { buildSceneObject } from '../buildSceneObject';
import { getMaterial } from '../materials/createMaterial';
import {
  AssetModelError,
  clearAssetModels,
  getAssetModel,
  getAssetModelError,
  loadAssetModel,
  parseAssetModel,
  putAssetModel,
  setAssetFileSource,
} from './assetModels';

const ASSET_ID = '3f2b7c1e-9a4d-4e6f-8b2a-1c5d7e9f0a3b';
const SIZE = { width: 1.6, depth: 0.45, height: 0.8 };
const glb = boxGlb(SIZE.width, SIZE.depth, SIZE.height);
// Laque unie : sans texture procédurale, donc sans canvas (les tests tournent hors navigateur).
const TERRACOTTA = { preset: 'lacquer', color: '#b96f52' } as const;

async function sha(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function docWith(sha256: string): SceneDocument {
  const empty: SceneDocument = { schemaVersion: 1, id: 'c_test', name: 'Buffet', rootIds: [], nodes: {}, materials: {}, meta: { source: 'studio', createdAt: 0, updatedAt: 0 } };
  return applyCommand({ doc: empty, history: EMPTY_HISTORY }, addAsset({ id: 'buffet' as NodeId, name: 'Buffet', assetId: ASSET_ID, sha256, size: SIZE }), 'import').doc;
}

/** Sert `bytes` à la place du réseau, et annonce `announced` comme empreinte. */
function serve(bytes: Uint8Array<ArrayBuffer>, announced: string | null): void {
  setAssetFileSource(async () => ({ url: 'https://files.test/model', sha256: announced }));
  vi.stubGlobal('fetch', async () => new Response(bytes.slice()));
}

afterEach(() => {
  clearAssetModels();
  setAssetFileSource(null);
  vi.unstubAllGlobals();
});

describe('imported model: parsing', () => {
  it('keeps one geometry per part, in metres, on the floor, with metric UVs', async () => {
    const model = await parseAssetModel(glb.buffer.slice(0));
    expect(model.parts.map((part) => part.id)).toEqual(['part-0']);
    expect(model.triangles).toBe(12);
    const [part] = model.parts;
    const box = part?.geometry.boundingBox;
    expect(box?.min.y).toBeCloseTo(0, 6);
    expect((box?.max.x ?? 0) - (box?.min.x ?? 0)).toBeCloseTo(1.6, 6);
    expect(part?.geometry.getAttribute('uv')).toBeDefined();
    expect(part?.geometry.index).toBeNull();
  });

  it('refuses bytes that are not a model', async () => {
    await expect(parseAssetModel(new TextEncoder().encode('pas un modèle').buffer)).rejects.toBeInstanceOf(AssetModelError);
  });
});

describe('imported model: loading by signed link', () => {
  it('shows only bytes whose fingerprint is the one the document carries', async () => {
    const fingerprint = await sha(glb);
    serve(glb, fingerprint);
    const model = await loadAssetModel({ assetId: ASSET_ID, sha256: fingerprint });
    expect(getAssetModel(fingerprint)).toBe(model);

    // Mêmes octets, mais le document attend une autre empreinte : rien n'est affiché.
    const other = 'e'.repeat(64);
    serve(glb, other);
    await expect(loadAssetModel({ assetId: ASSET_ID, sha256: other })).rejects.toMatchObject({ reason: 'tampered' });
    expect(getAssetModel(other)).toBeUndefined();
    expect(getAssetModelError(other)?.reason).toBe('tampered');
  });

  it('falls back to the bounding box when no source is set (demo)', async () => {
    await expect(loadAssetModel({ assetId: ASSET_ID, sha256: 'a'.repeat(64) })).rejects.toMatchObject({ reason: 'unavailable' });
    const root = buildSceneObject(docWith('a'.repeat(64)));
    const [placeholder] = root.children;
    expect(placeholder).toBeInstanceOf(Mesh);
    expect(placeholder?.userData.assetPending).toBe(true);
  });

  it('downloads a model once, however many views ask for it', async () => {
    const fingerprint = await sha(glb);
    const fetched = vi.fn(async () => new Response(glb.slice()));
    setAssetFileSource(async () => ({ url: 'https://files.test/model', sha256: fingerprint }));
    vi.stubGlobal('fetch', fetched);
    const [a, b] = await Promise.all([loadAssetModel({ assetId: ASSET_ID, sha256: fingerprint }), loadAssetModel({ assetId: ASSET_ID, sha256: fingerprint })]);
    expect(a).toBe(b);
    await loadAssetModel({ assetId: ASSET_ID, sha256: fingerprint });
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});

describe('imported model: rendering at 1:1 (règle d’échelle)', () => {
  it('renders the model exactly inside the bounds the core computes, with no scaling', async () => {
    const fingerprint = await sha(glb);
    putAssetModel(fingerprint, await parseAssetModel(glb.buffer.slice(0)));
    const doc = docWith(fingerprint);
    const root = buildSceneObject(doc);
    root.updateMatrixWorld(true);
    const meshes: Mesh[] = [];
    root.traverse((object) => object instanceof Mesh && meshes.push(object));
    expect(meshes).toHaveLength(1);
    const [mesh] = meshes;
    expect(mesh?.getWorldScale(mesh.scale.clone()).toArray()).toEqual([1, 1, 1]);
    const box = mesh?.geometry.boundingBox?.clone().applyMatrix4(mesh.matrixWorld);
    const bounds = computeExactBounds(doc);
    expect(box?.min.toArray().map((value) => +value.toFixed(6))).toEqual(bounds.min.map((value) => +value.toFixed(6)));
    expect(box?.max.toArray().map((value) => +value.toFixed(6))).toEqual(bounds.max.map((value) => +value.toFixed(6)));
    expect(bounds.min[1]).toBe(0);
  });

  it('gives a part its chosen material and leaves the others neutral', async () => {
    const fingerprint = await sha(glb);
    putAssetModel(fingerprint, await parseAssetModel(glb.buffer.slice(0)));
    const neutral = buildSceneObject(docWith(fingerprint));
    const chosen = applyCommand({ doc: docWith(fingerprint), history: EMPTY_HISTORY }, setAssetPartMaterial('buffet' as NodeId, ['part-0'], TERRACOTTA), 'matière').doc;
    const first = (root: Group): Mesh | undefined => {
      let found: Mesh | undefined;
      root.traverse((object) => {
        if (object instanceof Mesh) found ??= object;
      });
      return found;
    };
    expect(first(buildSceneObject(chosen))?.material).toBe(getMaterial(TERRACOTTA));
    expect(first(neutral)?.material).not.toBe(getMaterial(TERRACOTTA));
    expect(first(buildSceneObject(chosen))?.userData.partId).toBe('part-0');
  });

  it('frees every geometry it held when the cache is cleared', async () => {
    const model = await parseAssetModel(glb.buffer.slice(0));
    const disposed = vi.fn();
    model.parts[0]?.geometry.addEventListener('dispose', disposed);
    putAssetModel('f'.repeat(64), model);
    clearAssetModels();
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(getAssetModel('f'.repeat(64))).toBeUndefined();
  });
});
