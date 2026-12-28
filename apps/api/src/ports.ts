import type {
  Approval,
  Asset,
  AssetFormat,
  AssetFront,
  DerivativeKind,
  Creation,
  CreationSummary,
  Decision,
  Door,
  Guest,
  GuestProject,
  Organization,
  ProjectComment,
  ProjectDetail,
  ProjectSummary,
  Space,
  Version,
  VersionSummary,
} from '@spacefit/contracts';

/**
 * Ports de l'API. Les routes ne connaissent que ces interfaces : Supabase en production
 * (`supabaseBackend`), une base en mémoire dans les tests (`memoryBackend`).
 */

export interface AuthUser {
  id: string;
  email: string | null;
}

export interface CreationWrite {
  id: string;
  name: string;
  schemaVersion: number;
  document: Record<string, unknown>;
  deleted: boolean;
}

export type CreateOrganizationResult =
  | { ok: true; organization: Organization }
  | { ok: false; reason: 'slug_taken' | 'limit_reached' };

/** Accès aux données AU NOM d'un utilisateur : chaque requête passe par la RLS avec sa session. */
export interface UserData {
  listOrganizations(): Promise<Organization[]>;
  createOrganization(input: { name: string; slug: string }): Promise<CreateOrganizationResult>;
  listCreations(orgId: string): Promise<CreationSummary[]>;
  getCreation(orgId: string, id: string): Promise<Creation | null>;
  /** `'exists'` si une création porte déjà cet identifiant dans l'organisation. */
  insertCreation(orgId: string, write: CreationWrite): Promise<Creation | 'exists'>;
  /** `null` si aucune ligne n'est à la révision attendue (modifiée ailleurs, ou absente). */
  updateCreation(orgId: string, write: CreationWrite, baseRevision: number): Promise<Creation | null>;
  projects: ProjectData;
  assets: AssetData;
}

/** Pourquoi la base a refusé une opération sur un projet. */
export type ProjectFailure =
  | 'not_found'
  /** Le projet est en fabrication : sa version est verrouillée. */
  | 'in_production'
  | 'creation_missing'
  /** L'enchaînement n'est pas respecté (pas de version approuvée, pas de relevé…). */
  | 'not_ready'
  /** La version visée a été remplacée par une plus récente. */
  | 'superseded'
  /** La création a changé depuis qu'elle a été mesurée. */
  | 'stale'
  | 'invalid';

export type ProjectResult<T> = { ok: true; value: T } | { ok: false; reason: ProjectFailure };

export interface ProjectWrite {
  title?: string;
  clientName?: string;
  space?: Space;
  door?: Door;
}

export interface Dimensions {
  width: number;
  depth: number;
  height: number;
}

/**
 * Projets clients. Les méthodes de l'atelier passent par la RLS de l'utilisateur ; celles du
 * client final (`guest*`) par les fonctions de la base qui vérifient son invitation.
 */
export interface ProjectData {
  list(orgId: string): Promise<ProjectSummary[]>;
  get(orgId: string, projectId: string): Promise<ProjectDetail | null>;
  /** Rend l'identifiant du projet créé. */
  create(orgId: string, input: Required<Pick<ProjectWrite, 'title' | 'clientName'>> & ProjectWrite): Promise<string>;
  update(orgId: string, projectId: string, patch: ProjectWrite): Promise<ProjectResult<null>>;
  addVariant(orgId: string, projectId: string, input: { label: string; creationId: string }): Promise<ProjectResult<null>>;
  /** Fige la création de la variante, mesurée à `expectedRevision`, en une nouvelle version. */
  shareVersion(variantId: string, expectedRevision: number, note: string, dimensions: Dimensions): Promise<ProjectResult<VersionSummary>>;
  getVersion(orgId: string, projectId: string, versionId: string): Promise<Version | null>;
  inviteGuest(projectId: string, email: string, name: string): Promise<ProjectResult<Guest>>;
  revokeGuest(guestId: string): Promise<ProjectResult<null>>;
  addComment(projectId: string, versionId: string | null, body: string): Promise<ProjectResult<ProjectComment>>;
  confirmSurvey(projectId: string, space: Space, door: Door): Promise<ProjectResult<null>>;
  startProduction(projectId: string): Promise<ProjectResult<null>>;
  guestProject(projectId: string): Promise<GuestProject | null>;
  guestComment(projectId: string, versionId: string | null, body: string): Promise<ProjectResult<ProjectComment>>;
  guestDecide(projectId: string, versionId: string, decision: Decision, comment: string): Promise<ProjectResult<Approval>>;
}

/* ── Fichiers importés (phase 3) ─────────────────────────────────────────────────────── */

/** Un fichier importé et ses clés de stockage. Les clés ne sortent jamais de l'API. */
export interface StoredAsset {
  asset: Asset;
  originalKey: string;
  keys: Partial<Record<DerivativeKind, string>>;
}

/** Job tout juste créé. Le secret n'est rendu qu'ici, une fois : la base n'en garde que l'empreinte. */
export interface LaunchedJob {
  id: string;
  kind: 'cad_analysis' | 'cad_conversion';
  secret: string;
  deadlineAt: string;
}

export type AssetFailure =
  | 'not_found'
  /** L'enchaînement n'est pas respecté (pas encore analysé, déjà prêt…). */
  | 'not_ready'
  | 'limit_reached'
  | 'quota_reached'
  | 'invalid';

export type AssetResult<T> = { ok: true; value: T } | { ok: false; reason: AssetFailure };

export interface AssetConfirmation {
  /** Mètres par unité du fichier. */
  unitScale: number;
  front: AssetFront;
  furnitureKind: string;
  /** Cotes attendues, calculées par l'API sur les cotes analysées. */
  dimensions: Dimensions;
}

/** `job` est `null` quand la même demande a déjà été traitée : rien n'est relancé. */
export interface AssetStep {
  stored: StoredAsset;
  job: LaunchedJob | null;
}

export interface AssetData {
  list(orgId: string): Promise<{ assets: StoredAsset[]; usage: { used: number; limit: number } }>;
  get(orgId: string, assetId: string): Promise<StoredAsset | null>;
  create(orgId: string, input: { name: string; format: AssetFormat; sizeBytes: number }): Promise<AssetResult<StoredAsset>>;
  uploaded(assetId: string, idempotencyKey: string): Promise<AssetResult<AssetStep>>;
  confirm(assetId: string, confirmation: AssetConfirmation, idempotencyKey: string): Promise<AssetResult<AssetStep>>;
  /** Fichier d'une version partagée, pour le client invité à ce projet. */
  guestAsset(projectId: string, assetId: string): Promise<StoredAsset | null>;
}

export type JobReportOutcome = 'recorded' | 'duplicate' | 'expired' | 'not_found';

/**
 * Seule écriture faite sans session : le résultat d'un job. Le droit vient du secret du job,
 * vérifié par la base ; l'API n'a toujours aucun droit propre.
 */
export interface WorkerData {
  reportJob(jobId: string, secret: string, succeeded: boolean, result: Record<string, unknown>): Promise<JobReportOutcome>;
}

export interface Backend {
  worker: WorkerData;
  /** Vérifie le jeton de session. `null` s'il est absent, expiré ou falsifié. */
  authenticate(token: string): Promise<AuthUser | null>;
  forUser(token: string, user: AuthUser): UserData;
}
