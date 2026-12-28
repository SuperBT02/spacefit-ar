import { CONVERSION_TOLERANCE_M, type AnalysisReport, type AssetFormat, type ConversionReport, type FileUnit } from '@spacefit/contracts';
import { orientSize } from '@spacefit/core/import';
import type { FileStore } from './files';
import type { JobLauncher } from './jobs';

/**
 * Convertisseur SIMULÉ (`JOBS_MODE=mock`) : aucun calcul, aucune lecture du fichier. Il rend des
 * réponses fixes par la même porte que le vrai convertisseur, pour développer et tester l'interface
 * sans Python ni Modal. Le modèle rendu est un simple bloc aux cotes annoncées.
 *
 * Mots-clés dans le nom du fichier, pour jouer les refus : `vide`, `illisible`, `hors-tolerance`.
 */

const RAW: Record<AssetFormat, { unit: FileUnit | null; size: [number, number, number] }> = {
  step: { unit: 'mm', size: [1600, 450, 800] },
  glb: { unit: 'm', size: [1.2, 1.2, 0.75] },
  fbx: { unit: 'm', size: [1.8, 0.9, 0.75] },
  obj: { unit: null, size: [45, 52, 47] },
  stl: { unit: null, size: [900, 350, 720] },
};

export type ReportJob = (callbackUrl: string, secret: string, report: AnalysisReport | ConversionReport) => Promise<unknown>;

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Bloc plein posé au sol (min.y = 0), centré en X et Z, en mètres : un GLB minimal valide. */
export function boxGlb(width: number, depth: number, height: number): Uint8Array<ArrayBuffer> {
  const [x, z] = [width / 2, depth / 2];
  // Six faces, quatre sommets chacune : normale puis coins dans le sens direct vu de l'extérieur.
  const faces: Array<[[number, number, number], Array<[number, number, number]>]> = [
    [[0, 0, 1], [[-x, 0, z], [x, 0, z], [x, height, z], [-x, height, z]]],
    [[0, 0, -1], [[x, 0, -z], [-x, 0, -z], [-x, height, -z], [x, height, -z]]],
    [[1, 0, 0], [[x, 0, z], [x, 0, -z], [x, height, -z], [x, height, z]]],
    [[-1, 0, 0], [[-x, 0, -z], [-x, 0, z], [-x, height, z], [-x, height, -z]]],
    [[0, 1, 0], [[-x, height, z], [x, height, z], [x, height, -z], [-x, height, -z]]],
    [[0, -1, 0], [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]]],
  ];
  const positions = new Float32Array(72);
  const normals = new Float32Array(72);
  const indices = new Uint16Array(36);
  faces.forEach(([normal, corners], face) => {
    corners.forEach((corner, i) => {
      positions.set(corner, (face * 4 + i) * 3);
      normals.set(normal, (face * 4 + i) * 3);
    });
    indices.set([0, 1, 2, 0, 2, 3].map((i) => face * 4 + i), face * 6);
  });
  const binary = new Uint8Array(72 * 4 * 2 + 72);
  binary.set(new Uint8Array(positions.buffer), 0);
  binary.set(new Uint8Array(normals.buffer), 288);
  binary.set(new Uint8Array(indices.buffer), 576);

  const json = JSON.stringify({
    asset: { version: '2.0', generator: 'spacefit-mock' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'part-0', mesh: 0 }],
    meshes: [{ name: 'Bloc', primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }] }],
    buffers: [{ byteLength: binary.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 288, target: 34962 },
      { buffer: 0, byteOffset: 288, byteLength: 288, target: 34962 },
      { buffer: 0, byteOffset: 576, byteLength: 72, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-x, 0, -z], max: [x, height, z] },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
  });
  const jsonBytes = new TextEncoder().encode(json);
  const jsonLength = Math.ceil(jsonBytes.byteLength / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + binary.byteLength;
  const glb = new Uint8Array(total);
  const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  glb.fill(0x20, 20, 20 + jsonLength);
  glb.set(jsonBytes, 20);
  view.setUint32(20 + jsonLength, binary.byteLength, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  glb.set(binary, 28 + jsonLength);
  return glb;
}

export function mockLauncher(files: FileStore, report: ReportJob): JobLauncher {
  return {
    async launch({ payload, keys }) {
      const name = payload.input.name.toLowerCase();
      const raw = RAW[payload.input.format];
      const [width, depth, height] = raw.size;

      if (payload.kind === 'cad_analysis') {
        if (name.includes('vide')) {
          await report(payload.callbackUrl, payload.callbackSecret, { ok: false, reason: 'empty', message: 'Aucune géométrie dans ce fichier.' });
          return true;
        }
        if (name.includes('illisible')) {
          await report(payload.callbackUrl, payload.callbackSecret, { ok: false, reason: 'unreadable', message: 'Fichier illisible.' });
          return true;
        }
        const longest = Math.max(width, depth, height);
        const preview = boxGlb(width / longest, depth / longest, height / longest);
        if (keys.preview) await files.put(keys.preview, preview);
        await report(payload.callbackUrl, payload.callbackSecret, {
          ok: true,
          sha256: await sha256Hex(new TextEncoder().encode(`mock:${payload.input.name}:${payload.input.sizeBytes}`)),
          analysis: {
            declaredUnit: raw.unit,
            rawSize: { width, depth, height },
            exact: payload.input.format === 'step',
            parts: 1,
            triangles: 12,
            proposedFront: 'front',
            frontConfident: payload.input.format === 'step',
          },
          preview: { sizeBytes: preview.byteLength, triangles: 12, sha256: await sha256Hex(preview) },
        });
        return true;
      }

      const round = (value: number): number => Math.round(value * payload.params.unitScale * 10000) / 10000;
      const dimensions = orientSize({ width: round(width), depth: round(depth), height: round(height) }, payload.params.front);
      const tooFar = name.includes('hors-tolerance');
      const maxDeviationM = tooFar ? 0.0014 : 0.00013;
      const fidelity = {
        toleranceM: payload.params.toleranceM,
        maxDeviationM,
        sourceDimensions: dimensions,
        modelDimensions: dimensions,
        parts: [{ id: 'part-0', name: 'Bloc', triangles: 12 }],
        partCount: 1,
        ignored: [],
        notes: tooFar ? ['simplified_mesh'] : [],
        durationSeconds: 0,
      };
      if (maxDeviationM > CONVERSION_TOLERANCE_M) {
        await report(payload.callbackUrl, payload.callbackSecret, { ok: false, reason: 'out_of_tolerance', message: '', report: fidelity });
        return true;
      }
      const model = boxGlb(dimensions.width, dimensions.depth, dimensions.height);
      const digest = await sha256Hex(model);
      const outputs: Extract<ConversionReport, { ok: true }>['outputs'] = [];
      for (const kind of ['web', 'mobile'] as const) {
        const key = keys[kind];
        if (!key) continue;
        await files.put(key, model);
        outputs.push({ kind, sizeBytes: model.byteLength, triangles: 12, maxDeviationM, sha256: digest });
      }
      await report(payload.callbackUrl, payload.callbackSecret, {
        ok: true,
        editability: payload.input.format === 'step' ? 'solid' : 'mesh',
        dimensions,
        report: fidelity,
        outputs,
      });
      return true;
    },
  };
}
