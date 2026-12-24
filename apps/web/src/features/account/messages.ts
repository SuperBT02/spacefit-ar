import type { ApiErrorCode } from '@spacefit/contracts';

/** Textes de la connexion et de l'atelier, regroupés ici pour être traduits plus tard. */
export const ACCOUNT_TEXT = {
  brand: 'spacefit',
  taglineLeft: ['atelier', 'sur mesure'],
  taglineCenter: ['votre meuble chez le client,', 'à sa taille réelle'],
  heroBadge: 'Sur mesure',
  heroName: 'Fauteuil Coque',
  heroScale: 'Échelle 1:1',
  emailLabel: 'Votre adresse e-mail, pour recevoir un code de connexion',
  emailPlaceholder: 'vous@votre-atelier.com',
  sendCode: 'Recevoir mon code',
  sending: 'Envoi du code…',
  tryWithoutAccount: 'Essayer sans compte',
  codeTitle: ['Saisissez', 'votre code'],
  codeSentTo: 'Envoyé à',
  codeValidity: 'Il reste valable 10 minutes, sans mot de passe à retenir.',
  codeLabel: 'Code à 6 chiffres',
  verify: 'Continuer',
  verifying: 'Vérification…',
  resendIn: (seconds: number) => `Nouveau code dans 0:${String(seconds).padStart(2, '0')}`,
  resend: 'Renvoyer un code',
  spamHint: 'Rien reçu ? Regardez vos courriers indésirables.',
  changeEmail: 'Changer d’adresse',
  workshopTitle: ['Créez', 'votre atelier'],
  workshopIntro: 'L’espace de votre entreprise. Vos créations y sont enregistrées et vous pourrez y inviter votre équipe.',
  workshopName: 'Nom de l’atelier',
  workshopNamePlaceholder: 'Menuiserie Ben Salah',
  workshopSlug: 'Adresse de votre espace',
  workshopSlugHint: 'Lettres minuscules, chiffres et tirets. 3 à 40 caractères.',
  workshopPrivacy: 'Données hébergées dans l’Union européenne, visibles par votre atelier seulement.',
  createWorkshop: 'Créer mon atelier',
  creating: 'Création…',
  step: (current: number, total: number) => `Étape ${current} sur ${total}`,
  back: 'Retour',
  close: 'Fermer',
  notConfigured: 'La connexion n’est pas configurée sur cette version de l’application.',
} as const;

export type AccountErrorKey = 'email_invalid' | 'send_failed' | 'rate_limited' | 'code_invalid' | 'slug_invalid' | 'name_invalid' | ApiErrorCode | 'network';

const ERRORS: Partial<Record<AccountErrorKey, string>> = {
  email_invalid: 'Cette adresse e-mail ne semble pas valide.',
  send_failed: 'Le code n’a pas pu être envoyé. Réessayez dans un instant.',
  rate_limited: 'Trop de demandes. Patientez une minute avant de réessayer.',
  code_invalid: 'Ce code est incorrect ou a expiré. Demandez-en un nouveau.',
  slug_invalid: 'Adresse invalide : lettres minuscules, chiffres et tirets, 3 à 40 caractères.',
  name_invalid: 'Le nom de l’atelier doit compter entre 2 et 80 caractères.',
  slug_taken: 'Cette adresse est déjà utilisée. Essayez-en une autre.',
  limit_reached: 'Vous avez atteint le nombre maximal d’ateliers.',
  network: 'Connexion au serveur impossible. Vérifiez votre réseau, puis réessayez.',
  unauthenticated: 'Votre session a expiré. Reconnectez-vous.',
};

export function accountError(key: AccountErrorKey): string {
  return ERRORS[key] ?? 'Une erreur est survenue. Réessayez dans un instant.';
}
