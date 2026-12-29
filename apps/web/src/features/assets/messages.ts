import type { ApiErrorCode, AssetRejection, AssetStatus, FileUnit, FurnitureKind } from '@spacefit/contracts';
import type { ScaleAlert } from '@spacefit/core/import';
import { maxAssetMegabytes } from './limits';

/** Textes de l'import de fichiers CAO. Regroupés ici pour être traduits plus tard. */
export const ASSET_TEXT = {
  back: 'Créations',
  backToFiles: 'Fichiers importés',
  title: 'Importer un fichier',
  titlePhone: ['Importer', 'un fichier'],
  intro: 'Votre meuble dessiné ailleurs, à la bonne taille chez votre client.',
  importButton: 'Importer un fichier',

  dropTitle: 'Déposez votre fichier d’atelier',
  dropDetail: 'Il est envoyé tel quel et conservé intact : c’est lui qui reste la référence de fabrication.',
  dropHere: 'Relâchez pour envoyer',
  choose: 'Choisir un fichier',
  dwgHint: 'Le DWG n’est pas lu : exportez en STEP ou en DXF.',
  phoneHint: 'L’original est conservé intact. Le DWG n’est pas lu : exportez en STEP ou en DXF.',
  sending: (percent: number) => `Envoi… ${percent} %`,
  sendingName: (name: string) => `Envoi de ${name}`,
  closed: 'L’import de fichiers n’est pas encore ouvert sur cet environnement.',

  nextTitle: 'Ce qui se passe ensuite',
  steps: [
    ['Envoi', 'Votre fichier part directement dans votre espace.'],
    ['Analyse', 'Nous lisons l’unité, les cotes et les pièces.'],
    ['Vous confirmez', 'Cotes et face avant. Rien n’est converti avant.'],
    ['Conversion', 'Modèle web, version iPhone, niveaux de détail.'],
    ['Rapport', 'Écart mesuré face à l’original.'],
  ] as const,

  filesTitle: 'Vos fichiers',
  filesCount: (count: number, waiting: number) =>
    `${count === 1 ? '1 fichier' : `${count} fichiers`}${waiting === 0 ? '' : waiting === 1 ? ' · 1 demande votre attention' : ` · ${waiting} demandent votre attention`}`,
  usage: (used: number, limit: number) => `${used} conversion${used > 1 ? 's' : ''} sur ${limit} ce mois-ci`,
  empty: 'Aucun fichier importé pour l’instant.',
  loading: 'Chargement…',
  open: (name: string) => `Ouvrir ${name}`,
  confirm: 'Confirmer',
  typeDimension: 'Saisir une cote',
  report: 'Rapport',
  why: 'Voir pourquoi',
  retry: 'Relancer',
  readDimensions: (dimensions: string) => `${dimensions} lus dans le fichier`,
  noUnit: 'ce format n’indique pas son unité',
  partsAndDeviation: (parts: number, deviation: string) => `${parts === 1 ? '1 pièce' : `${parts} pièces`} · écart maximal ${deviation}`,
  rejectedLine: (deviation: string) => `Écart mesuré ${deviation}, au-delà de 0,5 mm. Votre quota n’a pas été débité.`,
  remaining: 'en cours, moins de deux minutes en général',

  checkTitle: 'Vérifions les cotes',
  checkTitlePhone: ['Vérifions', 'les cotes'],
  analysed: (name: string, size: string) => `${name} · ${size}`,
  previewNote: 'Aperçu en gris neutre. Les matières se choisissent après la conversion.',
  solids: 'solides exacts',
  mesh: 'maillage',
  parts: (count: number) => (count === 1 ? '1 pièce' : `${count} pièces`),
  measureQuestion: 'Votre meuble mesure bien ?',
  width: 'Largeur',
  depth: 'Profondeur',
  height: 'Hauteur',
  exactUnit: 'Mesuré sur la géométrie exacte du fichier, qui écrit son unité.',
  declaredUnit: (unit: string) => `Le fichier déclare ${unit}.`,
  noDeclaredUnit: 'Ce format n’écrit pas son unité : choisissez-la, ou saisissez une cote que vous connaissez.',
  plausible: (kind: string) => `Taille plausible pour ${kind}.`,
  unitLabel: 'Unité du fichier',
  knownLabel: 'Une cote ne colle pas ? Saisissez la largeur réelle',
  knownApplied: (unit: string) => `Unité retrouvée : ${unit}.`,
  knownFree: 'Aucune unité standard ne correspond : le meuble prendra exactement cette largeur.',
  kindLabel: 'Type de meuble',
  frontQuestion: 'Où est la face avant ?',
  frontNote: 'Elle fera face au client en réalité augmentée.',
  frontUnsure: 'Proposition incertaine : regardez les quatre vues.',
  proposed: 'Proposée',
  convert: 'Confirmer et convertir',
  converting: 'Lancement…',
  rule: 'Rien n’est converti sans cote validée. L’original n’est jamais modifié.',
  chooseUnitFirst: 'Choisissez d’abord l’unité du fichier.',

  workingAnalysis: 'Analyse du fichier',
  workingAnalysisDetail: 'Nous lisons l’unité, les cotes et les pièces. Rien n’est converti à ce stade.',
  workingConversion: 'Conversion en cours',
  workingConversionDetail: 'Modèle web, modèle téléphone, version iPhone, puis remesure de chaque sortie face à l’original.',
  workingUpload: 'Envoi interrompu',
  workingUploadDetail: 'Ce fichier n’est pas arrivé en entier. Renvoyez-le depuis la page d’import.',
  stepOf: (step: number) => `Étape ${step} sur 5`,

  reportTitle: 'Rapport de fidélité',
  reportTitlePhone: ['Rapport', 'de fidélité'],
  convertedIn: (name: string, date: string, seconds: string) => `${name} · converti le ${date} en ${seconds}`,
  compliant: 'Conforme',
  maxDeviation: 'Écart maximal',
  tolerance: (value: string) => `Tolérance ${value}`,
  measuredNote: 'Mesuré sur chaque fichier produit, face à l’original.',
  partsFound: 'Pièces',
  partsFoundNote: (exact: boolean) => (exact ? 'Toutes lues comme solides fermés.' : 'Pièces séparées du maillage.'),
  ignored: 'Éléments ignorés',
  ignoredNone: 'Rien n’a été laissé de côté.',
  ignoredNote: 'Ils restent dans l’original.',
  tableCaption: 'Cotes hors tout, en millimètres',
  tableHead: ['Cote', 'Original', 'Modèle web', 'Écart'] as const,
  materialsTitle: 'Matières par pièce',
  materialsNote: 'Un fichier d’atelier n’a pas de matière fiable. Celles-ci sont les vôtres, signalées comme choisies.',
  chosen: 'Choisie',
  pick: 'Choisir',
  neutral: 'gris neutre, à choisir',
  removeMaterial: 'Retirer',
  pickFor: (name: string) => `Matière pour ${name}`,
  groupParts: (count: number) => (count === 1 ? '1 pièce' : `${count} pièces`),
  moreParts: (count: number) => `et ${count} autres pièces, à régler dans le Studio`,
  outputsTitle: 'Fichiers produits',
  output: { web: 'Modèle web', mobile: 'Modèle téléphone', usdz: 'Version iPhone', preview: 'Aperçu' } as const,
  outputMeta: { web: 'GLB', mobile: 'GLB allégé', usdz: 'USDZ validé pour Quick Look', preview: 'GLB' } as const,
  triangles: (count: number) => `${new Intl.NumberFormat('fr-FR').format(count)} triangles`,
  originalTitle: 'Original conservé intact',
  originalDetail: (name: string, size: string, hash: string) => `${name} · ${size} · empreinte ${hash}. Il reste la référence de fabrication : tout ce que voit votre client en est dérivé.`,
  downloadOriginal: 'Télécharger l’original',
  canDo: 'Ce que vous pouvez faire',
  canDoSolid: ['Solide importé.', 'Matières par pièce, essai chez le client et projets. Les cotes se modifient dans votre logiciel, puis vous réimportez.'] as const,
  canDoMesh: ['Maillage importé.', 'Matières par pièce, essai chez le client et projets. Les cotes se modifient dans votre logiciel, puis vous réimportez.'] as const,
  seeAtHome: 'Voir chez moi',
  addToProject: 'Ajouter à un projet',
  toProject: 'Vers un projet',
  pickProject: 'Dans quel projet ?',
  noProject: 'Aucun projet ouvert. Créez-en un d’abord.',
  newProject: 'Nouveau projet',
  adding: 'Ajout…',
  savedAs: 'Enregistré dans vos créations.',

  refusedTitle: ['Conversion', 'refusée'] as const,
  refusedFile: ['Fichier', 'refusé'] as const,
  failedTitle: ['Conversion', 'interrompue'] as const,
  measured: 'Écart mesuré',
  outOfTolerance: 'Hors tolérance',
  notCharged: ['Votre quota n’a pas été débité.', 'L’original est conservé.'] as const,
  solutionsTitle: 'Ce que vous pouvez faire',
  sendAnother: 'Envoyer un autre fichier',
  retryConversion: 'Relancer la conversion',
  retryAnalysis: 'Relancer l’analyse',
} as const;

export const UNIT_LABEL: Record<FileUnit, string> = { mm: 'mm', cm: 'cm', m: 'm', in: 'pouce' };
export const UNIT_NAME: Record<FileUnit, string> = { mm: 'le millimètre', cm: 'le centimètre', m: 'le mètre', in: 'le pouce' };

export const KIND_LABEL: Record<FurnitureKind, string> = {
  chaise: 'Chaise',
  table: 'Table',
  'table basse': 'Table basse',
  bureau: 'Bureau',
  étagère: 'Étagère',
  commode: 'Commode',
  buffet: 'Buffet',
  armoire: 'Armoire',
  canapé: 'Canapé',
  lit: 'Lit',
  'meuble TV': 'Meuble TV',
  chevet: 'Chevet',
  autre: 'Autre meuble',
};
/** « un buffet », « une chaise » : pour la phrase de vraisemblance. */
export const KIND_ARTICLE: Record<FurnitureKind, string> = {
  chaise: 'une chaise',
  table: 'une table',
  'table basse': 'une table basse',
  bureau: 'un bureau',
  étagère: 'une étagère',
  commode: 'une commode',
  buffet: 'un buffet',
  armoire: 'une armoire',
  canapé: 'un canapé',
  lit: 'un lit',
  'meuble TV': 'un meuble TV',
  chevet: 'un chevet',
  autre: 'un meuble',
};

export const FRONT_LABEL = { front: 'Ce côté', right: 'Côté droit', back: 'Côté opposé', left: 'Côté gauche' } as const;

export const STATUS_LABEL: Record<AssetStatus, string> = {
  uploading: 'Envoi à reprendre',
  analysing: 'Analyse en cours',
  needs_confirmation: 'Cotes à confirmer',
  converting: 'Conversion en cours',
  ready: 'Prêt',
  rejected: 'Refusé',
  failed: 'À relancer',
};

export const REJECTION_LABEL: Record<AssetRejection, string> = {
  empty: 'Refusé : fichier vide',
  unreadable: 'Refusé : illisible',
  wrong_type: 'Refusé : format',
  out_of_tolerance: 'Refusé : hors tolérance',
  timeout: 'Sans réponse',
  failed: 'À relancer',
};

/** Pourquoi le fichier a été refusé, et quoi faire : toujours une cause et une sortie. */
export const REJECTION_DETAIL: Record<AssetRejection, { cause: string; solutions: readonly (readonly [string, string])[] }> = {
  empty: {
    cause: 'Ce fichier ne contient aucune géométrie mesurable. Il a pu être exporté sans le meuble, ou avec des calques masqués.',
    solutions: [['Réexporter le meuble', 'Depuis votre logiciel, en sélectionnant toutes les pièces avant l’export.']],
  },
  unreadable: {
    cause: 'Le contenu du fichier n’a pas pu être lu. Il est abîmé, ou il ne contient que des surfaces ouvertes.',
    solutions: [
      ['Exporter en STEP', 'En solides, depuis votre logiciel. Les formes exactes se convertissent sans perte.'],
      ['Essayer un autre format', 'GLB, OBJ ou STL si votre logiciel n’écrit pas de STEP.'],
    ],
  },
  wrong_type: {
    cause: 'Le contenu du fichier ne correspond pas à son extension : il a sans doute été renommé.',
    solutions: [['Exporter à nouveau', 'Depuis votre logiciel, au format STEP, GLB, OBJ ou STL.']],
  },
  out_of_tolerance: {
    cause: 'Une des sorties s’écarte de l’original de plus de 0,5 mm. Nous ne montrons pas un meuble faux à votre client.',
    solutions: [
      ['Exporter en STEP', 'Depuis votre logiciel. Les formes exactes se convertissent sans perte.'],
      ['Alléger le maillage vous-même', 'Un fichier de moins de 150 000 triangles passe sans retouche.'],
    ],
  },
  timeout: {
    cause: 'Le convertisseur n’a pas répondu à temps. Votre fichier est intact et rien n’a été débité.',
    solutions: [['Relancer', 'Le même fichier repart sans être renvoyé.']],
  },
  failed: {
    cause: 'Le convertisseur a rencontré une erreur. Votre fichier est intact et rien n’a été débité.',
    solutions: [['Relancer', 'Le même fichier repart sans être renvoyé.']],
  },
};

export const IGNORED_LABEL: Record<string, (count: number) => string> = {
  open_surface: (count) => (count === 1 ? '1 surface ouverte' : `${count} surfaces ouvertes`),
  free_edge: (count) => (count === 1 ? '1 trait libre' : `${count} traits libres`),
  empty_shape: (count) => (count === 1 ? '1 forme vide' : `${count} formes vides`),
  not_a_mesh: (count) => (count === 1 ? '1 objet sans surface' : `${count} objets sans surface`),
  invalid_geometry: (count) => (count === 1 ? '1 pièce illisible' : `${count} pièces illisibles`),
  texture: () => 'textures d’origine',
};

export const NOTE_LABEL: Record<string, string> = {
  materials_not_imported: 'Les matières du fichier ne sont pas reprises : vous choisissez les vôtres.',
  simplified_mesh: 'Le maillage a été allégé pour le téléphone, sous la tolérance.',
  heavy_for_phone: 'Modèle lourd pour un téléphone : aucun allègement ne tenait sous 0,5 mm, l’original est gardé.',
  heavy_model: 'Modèle très détaillé : l’affichage peut être lent sur un ordinateur ancien.',
  usdz_failed: 'La version iPhone n’a pas pu être produite.',
  usdz_not_compliant: 'La version iPhone n’a pas passé la validation et n’est pas servie.',
  too_many_parts: 'Plus de 2 000 pièces : seules les premières sont listées.',
};

export const ALERT_TEXT: Record<ScaleAlert, string> = {
  ambiguous_unit: 'Plusieurs unités donnent un meuble plausible : choisissez la bonne, ou saisissez une cote connue.',
  implausible_size: 'Avec cette unité, la taille n’est pas celle d’un meuble. Vérifiez l’unité.',
  outside_template: 'Taille inhabituelle pour ce type de meuble. Vérifiez l’unité, ou confirmez si c’est voulu.',
};

const ERRORS: Partial<Record<ApiErrorCode | 'network', string>> = {
  network: 'Connexion impossible. Vérifiez le réseau, puis réessayez.',
  unauthenticated: 'Votre session a expiré. Reconnectez-vous.',
  not_found: 'Ce fichier est introuvable.',
  unsupported_format: 'Format non pris en charge. Formats acceptés : STEP, GLB, OBJ et STL.',
  file_too_large: `Ce fichier dépasse ${maxAssetMegabytes()} Mo.`,
  upload_missing: 'Le fichier n’est pas arrivé en entier. Renvoyez-le.',
  quota_reached: 'Le nombre de conversions du mois est atteint.',
  limit_reached: 'Le nombre maximal de fichiers est atteint pour cet atelier.',
  converter_unavailable: 'Le convertisseur est injoignable pour le moment. Réessayez dans un instant.',
  not_ready: 'Ce fichier n’en est pas à cette étape. Rechargez la page.',
  invalid_request: 'Avec cette unité, le meuble aurait une taille impossible.',
};

export function assetError(code: ApiErrorCode | 'network'): string {
  return ERRORS[code] ?? 'Une erreur est survenue. Réessayez dans un instant.';
}

export const FBX_REFUSAL = 'Le FBX n’est pas encore lu. Exportez votre meuble en STEP ou en GLB depuis votre logiciel.';
export const DWG_REFUSAL = 'Le DWG n’est pas lu. Exportez votre plan en STEP (3D) ou en DXF depuis votre logiciel.';
