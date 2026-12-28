import { CONVERSION_TOLERANCE_M, type AnalysisReport, type AssetFormat, type ConversionReport, type FileUnit } from '@spacefit/contracts';
import { boxGlb, orientSize } from '@spacefit/core/import';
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
