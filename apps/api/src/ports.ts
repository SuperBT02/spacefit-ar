import type {
  AdminContent,
  AdminOrganization,
  AdminOrganizationDetail,
  AdminOverview,
  AdminStatus,
  AuditKind,
  AuditLine,
  OrgLimits,
  OrgRole,
  UsageRow,
  Brand,
  WorkshopDomain,
  LogoFormat,
  MaterialOptions,
  WorkshopBranding,
  WorkshopMaterial,
  MaterialSelection,
  PublicQuote,
  PublicShowcase,
  PublicShowcaseItemResponse,
  Quote,
  ShowcaseItem,
  ShowcaseListResponse,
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
  AiBudget,
  AiLimits,
  AssistantUsage,
  GuestRender,
  Render,
  RenderRecipe,
  RenderUsage,
  GuideState,
  GuideUpdateRequest,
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


/** Accès aux données AU NOM d'un utilisateur : chaque requête passe par la RLS avec sa session. */
export interface UserData {
  /** Ateliers de l'utilisateur, quel que soit leur état ; rattache au passage ses invitations en attente. */
  listOrganizations(): Promise<Organization[]>;
  /** Compte une connexion ou une ouverture de l'AR pour l'atelier actif. */
  recordActivity(orgId: string, kind: 'sign_in' | 'ar_open' | 'email_sent'): Promise<void>;
  /** Accès de l'administrateur au contenu de l'atelier (EF-44). `null` si l'appelant n'en est pas propriétaire. */
  contentAccessLog(orgId: string): Promise<{ at: string; detail: string; reason: string }[] | null>;
  admin: AdminData;
  guide: GuideData;
  assistant: AssistantData;
  renders: RenderData;
  showcase: ShowcaseData;
  branding: BrandingData;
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
  /** Rend l'identifiant du projet créé, ou `limit_reached` si l'atelier a atteint sa limite de projets actifs. */
  create(orgId: string, input: Required<Pick<ProjectWrite, 'title' | 'clientName'>> & ProjectWrite): Promise<string | 'limit_reached'>;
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
  /** Carte d'accueil du client : déjà vue ? Avec `mark`, elle est notée vue. `null` sans invitation valide. */
  guestGuide(projectId: string, mark: boolean): Promise<boolean | null>;
}

/**
 * Quota de l'assistant de cotes (EF-34) : réserver, puis solder avec le secret rendu à la réservation.
 * Une demande en échec est rendue ; son coût réel est gardé dans les deux cas.
 */
export interface AssistantData {
  usage(orgId: string): Promise<AssistantUsage | null>;
  reserve(orgId: string, idempotencyKey: string, followUp?: string): Promise<{ ok: true; task: string; secret: string } | { ok: false; reason: 'duplicate' | 'quota_reached' | 'paused' | 'forbidden' }>;
  settle(task: string, secret: string, result: AssistantSettlement): Promise<void>;
}

export interface AssistantSettlement {
  succeeded: boolean;
  outcome: 'apply' | 'clarify' | 'refuse' | null;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** Guide de première connexion de l'utilisateur, dans un atelier. `null` s'il n'en est pas membre. */
export interface GuideData {
  get(orgId: string): Promise<GuideState | null>;
  update(orgId: string, request: GuideUpdateRequest): Promise<GuideState | null>;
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
export type RenderReportOutcome = 'ok' | 'duplicate' | 'expired' | 'not_found';

export interface WorkerData {
  reportJob(jobId: string, secret: string, succeeded: boolean, result: Record<string, unknown>): Promise<JobReportOutcome>;
  /** Résultat d'un rendu, écrit sans session avec le secret du rendu. */
  reportRender(renderId: string, secret: string, succeeded: boolean, result: { reason?: string; computeSeconds: number; costUsd: number; outputBytes?: number }): Promise<RenderReportOutcome>;
}

/** Rendus photoréalistes de l'atelier (EF-34) : réserver, lancer, lire. Les clés de stockage viennent de la base. */
export interface StoredRender {
  render: Render;
  orgId: string;
  inputKey: string;
  outputKey: string;
}

export interface RenderData {
  usage(orgId: string): Promise<RenderUsage | null>;
  list(orgId: string): Promise<Render[] | null>;
  create(
    orgId: string,
    input: { idempotencyKey: string; label: string; recipe: RenderRecipe; dimensions: Dimensions },
  ): Promise<{ ok: true; render: Render; inputKey: string } | { ok: false; reason: 'duplicate' | 'quota_reached' | 'paused' | 'forbidden' | 'invalid' }>;
  /** Lance le rendu, une seule fois : tire le secret du worker. */
  start(renderId: string): Promise<{ ok: true; render: Render; secret: string; inputKey: string; outputKey: string; deadlineAt: string } | { ok: false; reason: 'not_found' | 'not_ready' }>;
  /** Un rendu d'un atelier de l'appelant, ou `null`. */
  get(renderId: string): Promise<StoredRender | null>;
  /** Joint le rendu à une version figée, ou l'en détache. `mismatch` : les cotes ne sont pas celles de la version. */
  attach(renderId: string, versionId: string | null): Promise<{ ok: true; render: Render } | { ok: false; reason: 'not_found' | 'not_ready' | 'mismatch' }>;
  /** Rendus que le client invité voit dans son projet. `null` sans invitation valable. */
  guestList(projectId: string): Promise<GuestRender[] | null>;
  /** Clé de l'image d'un rendu visible par le client invité. */
  guestFile(projectId: string, renderId: string): Promise<{ outputKey: string; sizeBytes: number } | null>;
}

/* ── Vitrine publique et demandes de devis (phase 4) ─────────────────────────────────── */

export type ShowcaseFailure =
  | 'not_found'
  | 'creation_missing'
  /** La création a changé depuis qu'elle a été mesurée. */
  | 'stale'
  /** Limite de meubles publiés de l'atelier. */
  | 'limit_reached'
  /** Trop de demandes de devis depuis cette adresse ou vers cet atelier. */
  | 'too_many'
  /** Une matière proposée au client ne vient pas de la palette de l'atelier. */
  | 'outside_palette'
  | 'invalid';

export type ShowcaseResult<T> = { ok: true; value: T } | { ok: false; reason: ShowcaseFailure };

export interface ShowcasePublication {
  creationId: string;
  /** Révision de la création sur laquelle l'API a mesuré les cotes. */
  expectedRevision: number;
  name: string;
  description: string;
  dimensions: Dimensions;
  materialOptions: MaterialOptions;
  showDimensions: boolean;
  acceptQuotes: boolean;
}

/** Jeton du lien de suivi : rendu une fois par la base, qui n'en garde que l'empreinte. */
export interface QuoteReplyResult {
  quote: Quote;
  token: string;
  workshop: string;
}

/** Marque de l'atelier (EF-41). Lecture par un membre, écriture par le propriétaire. */
export interface BrandingData {
  get(orgId: string): Promise<WorkshopBranding | null>;
  /** `null` si l'appelant n'est pas propriétaire, `invalid` pour une couleur refusée par la base. */
  set(orgId: string, primary: string | null, accent: string | null): Promise<Brand | null | 'invalid'>;
  /** Déclare un logo (ou le retire avec `null`) et rend la clé de stockage calculée par la base. */
  setLogo(orgId: string, format: LogoFormat | null): Promise<{ brand: Brand; key: string | null } | null>;
  /** Adresse de l'atelier (EF-42). `null` si l'appelant n'en est pas membre. */
  domain(orgId: string): Promise<WorkshopDomain | null>;
  /** Demande un domaine propre, ou le retire avec `null`. Réservé au propriétaire. */
  requestDomain(orgId: string, hostname: string | null): Promise<WorkshopDomain | 'forbidden' | 'not_allowed' | 'taken' | 'invalid'>;
}

/** Vitrine de l'atelier, par la session d'un membre. */
export interface ShowcaseData {
  list(orgId: string): Promise<ShowcaseListResponse | null>;
  publish(orgId: string, publication: ShowcasePublication): Promise<ShowcaseResult<ShowcaseItem>>;
  unpublish(itemId: string): Promise<ShowcaseResult<ShowcaseItem>>;
  quotes(orgId: string): Promise<Quote[] | null>;
  reply(quoteId: string, reply: { message: string; amount: string; leadTime: string; validUntil: string | null }): Promise<ShowcaseResult<QuoteReplyResult>>;
  /** Classe la demande, ou la rattache au projet ouvert pour ce client. */
  updateQuote(quoteId: string, change: { archive: boolean; projectId: string | null }): Promise<ShowcaseResult<Quote>>;
  /** Palette de l'atelier, dans l'ordre choisi. `null` : pas membre. */
  materials(orgId: string): Promise<WorkshopMaterial[] | null>;
  /** Remplace la palette. */
  setMaterials(orgId: string, materials: WorkshopMaterial[]): Promise<ShowcaseResult<WorkshopMaterial[]>>;
}

export interface QuoteRequestInput {
  name: string;
  email: string;
  message: string;
  space: Dimensions | null;
  selection: MaterialSelection;
}

export interface QuoteRequestReceipt {
  id: string;
  token: string;
  workshop: string;
  item: string;
  /** Propriétaires de l'atelier, à prévenir. Ne sort jamais de l'API. */
  ownerEmails: string[];
}

/**
 * Ce qu'un visiteur sans compte peut lire et faire : la vitrine d'un atelier actif, ses
 * meubles publiés, une demande de devis, et sa propre demande par le jeton de son lien.
 * Aucune session : ces méthodes appellent les fonctions `public_*` de la base.
 */
export interface PublicData {
  showcase(slug: string): Promise<PublicShowcase | null>;
  item(slug: string, itemId: string): Promise<PublicShowcaseItemResponse | null>;
  /** Fichier importé d'un meuble publié. L'API n'en sert que les modèles convertis. */
  asset(slug: string, itemId: string, assetId: string): Promise<StoredAsset | null>;
  requestQuote(slug: string, itemId: string, input: QuoteRequestInput): Promise<ShowcaseResult<QuoteRequestReceipt>>;
  quote(token: string): Promise<PublicQuote | null>;
  /** Clé et format du logo d'une vitrine active, ou `null`. */
  logo(slug: string): Promise<{ key: string; format: LogoFormat } | null>;
  /** Atelier servi sous ce nom d'hôte : seulement un domaine en service. */
  host(hostname: string): Promise<string | null>;
}

/* ── Administrateur de la plateforme (phase 4) ───────────────────────────────────────── */

export type AdminFailure = 'not_found' | 'slug_taken' | 'invalid';
export type AdminResult<T> = { ok: true; value: T } | { ok: false; reason: AdminFailure };

/**
 * Espace admin. Chaque méthode appelle une fonction `admin_*` de la base avec la session de
 * l'appelant : c'est la base qui vérifie qu'il est administrateur ET que sa session porte les
 * deux preuves. Pour tout autre compte, la réponse est `not_found`.
 */
export interface AdminData {
  status(): Promise<AdminStatus>;
  recordSignIn(): Promise<AdminResult<null>>;
  overview(days: number): Promise<AdminResult<AdminOverview>>;
  /** Bornes incluses, au format `AAAA-MM-JJ`. */
  usage(from: string, to: string): Promise<AdminResult<{ organizations: UsageRow[]; users: UsageRow[] }>>;
  organizations(): Promise<AdminResult<AdminOrganization[]>>;
  organization(orgId: string): Promise<AdminResult<AdminOrganizationDetail>>;
  create(input: { name: string; slug: string; ownerEmail: string; activate: boolean; limits: OrgLimits }): Promise<AdminResult<AdminOrganization>>;
  setStatus(orgId: string, status: 'active' | 'suspended', reason: string): Promise<AdminResult<AdminOrganization>>;
  setLimits(orgId: string, limits: OrgLimits): Promise<AdminResult<AdminOrganization>>;
  invite(orgId: string, email: string, role: OrgRole): Promise<AdminResult<AdminOrganization>>;
  openContent(orgId: string, reason: string): Promise<AdminResult<AdminContent>>;
  content(orgId: string): Promise<AdminResult<AdminContent>>;
  log(kind: AuditKind | null, limit: number): Promise<AdminResult<AuditLine[]>>;
  /** Dépense réelle du mois pour l'assistant et les rendus, et usage par atelier. */
  aiBudget(): Promise<AdminResult<AiBudget>>;
  setAiLimits(orgId: string, limits: AiLimits): Promise<AdminResult<AiLimits>>;
  setAiCeiling(ceilingUsd: number, reason: string): Promise<AdminResult<AiBudget>>;
  domain(orgId: string): Promise<AdminResult<WorkshopDomain>>;
  setDomainAllowed(orgId: string, allowed: boolean): Promise<AdminResult<WorkshopDomain>>;
  /** Met le domaine demandé en service, ou l'en retire. */
  setDomainStatus(orgId: string, status: 'pending' | 'active'): Promise<AdminResult<WorkshopDomain>>;
}

export interface Backend {
  worker: WorkerData;
  public: PublicData;
  /** Vérifie le jeton de session. `null` s'il est absent, expiré ou falsifié. */
  authenticate(token: string): Promise<AuthUser | null>;
  forUser(token: string, user: AuthUser): UserData;
}
