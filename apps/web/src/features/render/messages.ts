import { RENDER_TOLERANCE_M, type Render, type RenderRecipe } from '@spacefit/contracts';

/** Textes du rendu photoréaliste (EF-34). Aucun prix : seulement des nombres de rendus. */
export const RENDER_TEXT = {
  title: 'Rendu photoréaliste',
  intro: 'Une image calculée à partir du modèle exact : mêmes cotes, mêmes matières. Comptez une à deux minutes, parfois plus si le moteur est occupé.',
  ambiance: 'Ambiance',
  angle: 'Angle',
  format: 'Format',
  launch: 'Lancer le rendu',
  preparing: 'Préparation du modèle…',
  sending: 'Envoi du modèle…',
  starting: 'Lancement…',
  failedFree: 'Un rendu qui échoue n’est pas décompté.',
  list: 'Rendus de l’atelier',
  empty: 'Aucun rendu pour l’instant.',
  disabled: 'Le rendu photoréaliste n’est pas disponible dans cet environnement.',
  open: 'Voir l’image',
  download: 'Télécharger',
  close: 'Fermer l’image',
  versionTitle: 'Images pour le client',
  versionIntro: 'Un rendu réussi aux cotes de cette version peut être montré au client invité du projet.',
  versionEmpty: 'Aucun rendu aux cotes de cette version. Lancez-en un depuis le modèle réglable, avec ces mêmes cotes.',
  show: 'Montrer au client',
  hide: 'Retirer',
  shown: 'Visible par le client',
  guestTitle: 'Images de l’atelier',
  guestCaption: 'Image calculée à partir du modèle exact de cette version.',
} as const;

export const AMBIANCE_LABEL: Record<RenderRecipe['ambiance'], string> = { studio: 'Studio clair', living: 'Salon de jour', workshop: 'Atelier' };
export const ANGLE_LABEL: Record<RenderRecipe['angle'], string> = { three_quarter: 'Trois quarts', front: 'Face', detail: 'Détail de matière' };
export const FORMAT_LABEL: Record<RenderRecipe['format'], string> = { landscape: 'Paysage', square: 'Carré', portrait: 'Portrait' };

export const renderCounter = (used: number, limit: number): string => `${used} ${used > 1 ? 'rendus' : 'rendu'} sur ${limit} ce mois`;

export const recipeLabel = (recipe: RenderRecipe): string => `${AMBIANCE_LABEL[recipe.ambiance]}, ${ANGLE_LABEL[recipe.angle].toLowerCase()}`;

const REASONS: Record<string, string> = {
  dimension_mismatch: 'Le modèle reçu n’avait pas les cotes attendues : aucune image n’a été produite.',
  renderer_unavailable: 'Le moteur de rendu était injoignable.',
  renderer_failed: 'Le calcul a été interrompu.',
  image_missing: 'L’image n’a pas été reçue.',
  'deadline exceeded': 'Le moteur n’a pas répondu à temps.',
};

/** État d'un rendu, en clair. Un échec dit toujours qu'il n'est pas décompté. */
export function stateText(render: Pick<Render, 'state' | 'error'>): string {
  switch (render.state) {
    case 'queued':
      return 'En cours';
    case 'succeeded':
      return 'Prêt';
    case 'failed':
    case 'expired':
      return `Échec, non décompté. ${REASONS[render.error] ?? 'Le rendu n’a pas abouti.'}`;
  }
}

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

/** Message d'un refus de l'API, par code. `resumesAt` : début du mois suivant. */
export function renderFailureText(code: string, resumesAt: string | null): string {
  const until = resumesAt ? ` Les rendus reprennent le ${dateFormat.format(new Date(resumesAt))}.` : '';
  switch (code) {
    case 'render_quota_reached':
      return `Limite du mois atteinte.${until}`;
    case 'renders_paused':
      return `Les rendus sont en pause pour tous les ateliers.${until}`;
    case 'renderer_unavailable':
      return 'Le moteur de rendu est injoignable. Ce rendu n’est pas décompté : réessayez dans un instant.';
    case 'file_too_large':
      return 'Ce modèle est trop lourd pour être rendu.';
    case 'network':
    case 'upload_missing':
      return 'L’envoi du modèle a échoué. Ce rendu n’est pas décompté : réessayez.';
    default:
      return 'Le rendu n’a pas pu être lancé. Réessayez.';
  }
}

/** Deux jeux de cotes sont-ils les mêmes, à 1 mm près ? Un rendu ne se joint qu'à la version qu'il montre. */
export function sameDimensions(a: { width: number; depth: number; height: number }, b: { width: number; depth: number; height: number }): boolean {
  return Math.max(Math.abs(a.width - b.width), Math.abs(a.depth - b.depth), Math.abs(a.height - b.height)) <= RENDER_TOLERANCE_M;
}
