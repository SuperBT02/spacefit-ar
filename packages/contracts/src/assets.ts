import { z } from 'zod';
import { dimensionsSchema, lengthSchema } from './projects';

/**
 * Fichiers CAO importés (phase SaaS 3, EF-20 à EF-24). Toutes les longueurs sont en MÈTRES,
 * sauf `rawSize` de l'analyse, exprimée dans l'unité du fichier tant que l'artisan n'a pas
 * confirmé l'échelle.
 */

const timestamp = z.iso.datetime({ offset: true });
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

/* ── Formats et limites ──────────────────────────────────────────────────────────────── */

export const ASSET_FORMATS = ['step', 'glb', 'obj', 'stl', 'fbx'] as const;
export const assetFormatSchema = z.enum(ASSET_FORMATS);
export type AssetFormat = z.infer<typeof assetFormatSchema>;

/** Taille maximale d'un fichier importé : 200 Mo (décision du 28/12/2026). */
export const MAX_ASSET_BYTES = 200 * 1024 * 1024;

/** Écart maximal accepté entre l'original et un modèle converti : 0,5 mm (EF-22). */
export const CONVERSION_TOLERANCE_M = 0.0005;

// Le FBX reste un format prévu (il est dans `ASSET_FORMATS`), mais sa lecture demande Blender :
// il est refusé à l'envoi tant que le convertisseur ne tourne pas sur Modal (décision du 28/12/2026).
const EXTENSIONS: Record<string, AssetFormat> = { step: 'step', stp: 'step', glb: 'glb', obj: 'obj', stl: 'stl' };

export type FormatCheck = { ok: true; format: AssetFormat } | { ok: false; reason: 'dwg' | 'fbx' | 'unsupported' };

/** Format d'après l'extension. Le type réel est revérifié par l'analyse, sur le contenu. */
export function formatFromFileName(name: string): FormatCheck {
  const extension = /\.([A-Za-z0-9]+)$/.exec(name.trim())?.[1]?.toLowerCase() ?? '';
  const format = EXTENSIONS[extension];
  if (format) return { ok: true, format };
  return { ok: false, reason: extension === 'dwg' ? 'dwg' : extension === 'fbx' ? 'fbx' : 'unsupported' };
}

/* ── Analyse ─────────────────────────────────────────────────────────────────────────── */

export const FILE_UNITS = ['mm', 'cm', 'm', 'in'] as const;
export const fileUnitSchema = z.enum(FILE_UNITS);
export type FileUnit = z.infer<typeof fileUnitSchema>;

/** Côté du fichier que l'artisan désigne comme face avant ; le modèle est tourné pour qu'il regarde `+Z`. */
export const ASSET_FRONTS = ['front', 'right', 'back', 'left'] as const;
export const assetFrontSchema = z.enum(ASSET_FRONTS);
export type AssetFront = z.infer<typeof assetFrontSchema>;

const rawLength = z.number().positive().max(1e9);

/** Ce que l'analyse a lu dans le fichier, avant toute confirmation. */
export const assetAnalysisSchema = z.object({
  /** Unité écrite dans le fichier. Vide pour un format sans unité (OBJ, STL). */
  declaredUnit: fileUnitSchema.nullable(),
  /** Cotes hors-tout dans l'unité du fichier : L = X, P = Z, H = Y, haut déjà redressé. */
  rawSize: z.object({ width: rawLength, depth: rawLength, height: rawLength }),
  /** `true` si les cotes viennent de la géométrie exacte (solides), pas d'un maillage. */
  exact: z.boolean(),
  /** Nombre de pièces distinctes. */
  parts: z.int().min(1).max(100000),
  triangles: z.int().min(0),
  proposedFront: assetFrontSchema,
  /** `false` : la face proposée est un pari, l'artisan doit regarder. */
  frontConfident: z.boolean(),
});
export type AssetAnalysis = z.infer<typeof assetAnalysisSchema>;

/* ── Rapport de fidélité (EF-22) ─────────────────────────────────────────────────────── */

export const assetPartSchema = z.object({
  /** Identifiant stable de la pièce dans le modèle converti (nom du nœud glTF). */
  id: z.string().min(1).max(64),
  name: z.string().max(120),
  triangles: z.int().min(0),
});
export type AssetPart = z.infer<typeof assetPartSchema>;

export const ignoredElementSchema = z.object({
  /** Ce qui a été laissé de côté : `empty_shape`, `open_surface`, `free_edge`, `texture`… */
  code: z.string().min(1).max(40),
  count: z.int().min(1),
});

export const fidelityReportSchema = z.object({
  toleranceM: z.number().positive(),
  /** Plus grand écart mesuré, toutes sorties confondues, face à l'original. */
  maxDeviationM: z.number().min(0),
  /** Cotes de l'original à l'échelle confirmée, et cotes mesurées sur le modèle web. */
  sourceDimensions: dimensionsSchema,
  modelDimensions: dimensionsSchema,
  parts: z.array(assetPartSchema).max(2000),
  partCount: z.int().min(0),
  ignored: z.array(ignoredElementSchema).max(40),
  /** Ce qui a limité la conversion, pour l'expliquer à l'artisan. */
  notes: z.array(z.string().max(60)).max(20),
  durationSeconds: z.number().min(0),
});
export type FidelityReport = z.infer<typeof fidelityReportSchema>;

/* ── Fichier importé ─────────────────────────────────────────────────────────────────── */

export const ASSET_STATUSES = ['uploading', 'analysing', 'needs_confirmation', 'converting', 'ready', 'rejected', 'failed'] as const;
export const assetStatusSchema = z.enum(ASSET_STATUSES);
export type AssetStatus = z.infer<typeof assetStatusSchema>;

/** Niveau d'édition : solide exact (STEP) ou maillage (docs/ARCHITECTURE.md §10.4). */
export const assetEditabilitySchema = z.enum(['solid', 'mesh']);
export type AssetEditability = z.infer<typeof assetEditabilitySchema>;

export const DERIVATIVE_KINDS = ['preview', 'web', 'mobile', 'usdz'] as const;
export const derivativeKindSchema = z.enum(DERIVATIVE_KINDS);
export type DerivativeKind = z.infer<typeof derivativeKindSchema>;

export const assetDerivativeSchema = z.object({
  kind: derivativeKindSchema,
  sizeBytes: z.int().positive(),
  triangles: z.int().min(0),
  maxDeviationM: z.number().min(0).nullable(),
  sha256,
});
export type AssetDerivative = z.infer<typeof assetDerivativeSchema>;

/** Pourquoi un fichier a été refusé ou a échoué. L'interface en tire son explication. */
export const ASSET_REJECTIONS = ['empty', 'unreadable', 'wrong_type', 'out_of_tolerance', 'timeout', 'failed'] as const;
export const assetRejectionSchema = z.enum(ASSET_REJECTIONS);
export type AssetRejection = z.infer<typeof assetRejectionSchema>;

export const assetSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  format: assetFormatSchema,
  sizeBytes: z.int().positive(),
  status: assetStatusSchema,
  /** Empreinte de l'original, connue après l'analyse (EF-24). */
  sha256: sha256.nullable(),
  analysis: assetAnalysisSchema.nullable(),
  /** Mètres par unité du fichier, confirmés par l'artisan. */
  unitScale: z.number().positive().nullable(),
  front: assetFrontSchema.nullable(),
  furnitureKind: z.string(),
  dimensions: dimensionsSchema.nullable(),
  editability: assetEditabilitySchema.nullable(),
  /** Rapport complet si la conversion a abouti ; partiel après un refus. */
  report: fidelityReportSchema.partial().nullable(),
  rejection: assetRejectionSchema.nullable(),
  derivatives: z.array(assetDerivativeSchema),
  /** Échéance du job en cours, s'il y en a un. */
  deadlineAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Asset = z.infer<typeof assetSchema>;

export const listAssetsResponseSchema = z.object({
  assets: z.array(assetSchema),
  /** Conversions du mois : en cours et réussies. Un refus ou un échec n'y compte pas (EF-34). */
  usage: z.object({ used: z.number().min(0), limit: z.int().min(0) }),
});
export type ListAssetsResponse = z.infer<typeof listAssetsResponseSchema>;

/* ── Requêtes de l'atelier ───────────────────────────────────────────────────────────── */

export const createAssetRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  sizeBytes: z.int().positive(),
});
export type CreateAssetRequest = z.infer<typeof createAssetRequestSchema>;

/** Où envoyer l'original : un lien signé de courte durée, valable pour ce seul fichier. */
export const uploadTargetSchema = z.object({
  url: z.url(),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
  expiresAt: timestamp,
});
export type UploadTarget = z.infer<typeof uploadTargetSchema>;

export const createAssetResponseSchema = z.object({ asset: assetSchema, upload: uploadTargetSchema });
export type CreateAssetResponse = z.infer<typeof createAssetResponseSchema>;

export const FURNITURE_KINDS = [
  'chaise', 'table', 'table basse', 'bureau', 'étagère', 'commode', 'buffet', 'armoire', 'canapé', 'lit', 'meuble TV', 'chevet', 'autre',
] as const;
export const furnitureKindSchema = z.enum(FURNITURE_KINDS);
export type FurnitureKind = z.infer<typeof furnitureKindSchema>;

/**
 * Confirmation de l'échelle et de la face avant (EF-21). L'échelle est soit une unité, soit
 * une cote connue saisie par l'artisan, de laquelle l'API déduit l'unité.
 */
export const confirmAssetRequestSchema = z.object({
  scale: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('unit'), unit: fileUnitSchema }),
    z.object({ mode: z.literal('known'), axis: z.enum(['width', 'depth', 'height']), value: lengthSchema }),
  ]),
  front: assetFrontSchema,
  furnitureKind: furnitureKindSchema.default('autre'),
});
export type ConfirmAssetRequest = z.input<typeof confirmAssetRequestSchema>;

export const ASSET_FILE_KINDS = ['original', ...DERIVATIVE_KINDS] as const;
export const assetFileKindSchema = z.enum(ASSET_FILE_KINDS);
export type AssetFileKind = z.infer<typeof assetFileKindSchema>;

export const assetFileResponseSchema = z.object({ url: z.url(), expiresAt: timestamp, sizeBytes: z.int().positive(), sha256: sha256.nullable() });
export type AssetFileResponse = z.infer<typeof assetFileResponseSchema>;

/* ── Protocole du convertisseur ──────────────────────────────────────────────────────── */

const signedUrl = z.url();

/**
 * Ce que l'API remet au convertisseur. Il n'a aucun accès à la base : il lit l'original et
 * écrit ses sorties par des liens signés, puis rend son résultat avec le secret du job.
 */
export const jobPayloadSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('cad_analysis'),
    jobId: z.uuid(),
    callbackUrl: signedUrl,
    callbackSecret: z.string().min(32),
    deadlineAt: timestamp,
    input: z.object({ url: signedUrl, format: assetFormatSchema, name: z.string(), sizeBytes: z.int().positive() }),
    outputs: z.object({ preview: signedUrl }),
  }),
  z.object({
    kind: z.literal('cad_conversion'),
    jobId: z.uuid(),
    callbackUrl: signedUrl,
    callbackSecret: z.string().min(32),
    deadlineAt: timestamp,
    input: z.object({ url: signedUrl, format: assetFormatSchema, name: z.string(), sizeBytes: z.int().positive() }),
    params: z.object({ unitScale: z.number().positive(), front: assetFrontSchema, toleranceM: z.number().positive() }),
    outputs: z.object({ web: signedUrl, mobile: signedUrl, usdz: signedUrl }),
  }),
]);
export type JobPayload = z.infer<typeof jobPayloadSchema>;

const outputFile = z.object({ sizeBytes: z.int().positive(), triangles: z.int().min(0), sha256 });
const failureMessage = z.string().max(400).default('');

export const analysisReportSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), sha256, analysis: assetAnalysisSchema, preview: outputFile.nullable() }),
  z.object({ ok: z.literal(false), reason: z.enum(['empty', 'unreadable', 'wrong_type', 'failed']), message: failureMessage }),
]);
export type AnalysisReport = z.infer<typeof analysisReportSchema>;

export const conversionReportSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    editability: assetEditabilitySchema,
    dimensions: dimensionsSchema,
    report: fidelityReportSchema,
    outputs: z
      .array(outputFile.extend({ kind: z.enum(['web', 'mobile', 'usdz']), maxDeviationM: z.number().min(0) }))
      .min(1)
      .max(3),
  }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['out_of_tolerance', 'unreadable', 'failed']),
    message: failureMessage,
    report: fidelityReportSchema.partial().optional(),
  }),
]);
export type ConversionReport = z.infer<typeof conversionReportSchema>;
