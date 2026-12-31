import type { GuidedPage } from './pages';

/**
 * Textes du guide de première connexion (validés par Rayen le 29/12/2026).
 *
 * `target` désigne l'élément que l'étape montre, par un sélecteur CSS qui s'appuie sur ce que
 * la page expose déjà (rôle, libellé, lien). Le premier élément VISIBLE qui lui correspond est
 * entouré. Si la page change et que rien ne correspond, l'étape s'affiche sans rien entourer.
 */
export interface GuideStep {
  title: string;
  body: string;
  target?: string;
}

export interface PageGuide {
  /** Nom de la page, rappelé au-dessus de chaque étape. */
  label: string;
  steps: readonly [GuideStep, ...GuideStep[]];
}

export const GUIDE_TEXT = {
  skip: 'Ignorer',
  previous: 'Précédent',
  next: 'Suivant',
  finish: 'Terminer',
  stopAll: 'Ne plus afficher le guide',
  stopAllEverywhere: 'Ne plus afficher le guide, sur aucune page',
  close: 'Fermer le guide de cette page',
  dialogLabel: (page: string) => `Guide de la page ${page}`,
  progress: (page: string, step: number, total: number) => `${page} · ${step} sur ${total}`,
  progressSpoken: (step: number, total: number) => `Étape ${step} sur ${total}`,
  keys: { escape: 'Échap', skip: 'ignorer', steps: 'étapes' },
  loading: 'Chargement',
  replay: 'Revoir le guide',
  replayHint: 'Le guide de première connexion reprend depuis le début.',
} as const;

export const WELCOME_TEXT = {
  eyebrow: 'Première connexion',
  title: ['Bienvenue dans', 'votre atelier'],
  intro: 'Choisissez par où commencer. À votre première visite, chaque page vous montre en quelques secondes ce qu’elle contient. Vous pouvez ignorer une page, ou tout le guide.',
  pagesLabel: 'Pages de l’atelier',
  start: 'Commencer par mes projets',
  skip: 'Passer le guide',
  note: 'Vous retrouverez ce guide à tout moment dans Mon atelier.',
  keyboard: 'Au clavier : Tab pour parcourir, Échap pour passer.',
} as const;

export interface WelcomeEntry {
  page: GuidedPage;
  to: string;
  title: string;
  detail: string;
}

/** Pages proposées à l'accueil, dans l'ordre d'un premier projet. */
export const WELCOME_ENTRIES: readonly WelcomeEntry[] = [
  { page: 'projects', to: '/projets', title: 'Projets clients', detail: 'Suivre un meuble, du plan à la fabrication' },
  { page: 'configurator', to: '/sur-mesure', title: 'Sur mesure', detail: 'Régler un modèle aux cotes du client' },
  { page: 'studio', to: '/studio', title: 'Studio', detail: 'Dessiner un meuble pièce par pièce' },
  { page: 'import', to: '/import', title: 'Import de fichiers', detail: 'Reprendre vos plans STEP, DXF ou GLB' },
  { page: 'ar', to: '/ar', title: 'Essayer chez le client', detail: 'Voir le meuble à taille réelle, à la caméra' },
  { page: 'showcase', to: '/vitrine', title: 'Vitrine', detail: 'Publier vos meubles, recevoir des demandes de devis' },
];

export const PAGE_GUIDES: Readonly<Record<GuidedPage, PageGuide>> = {
  projects: {
    label: 'Projets clients',
    steps: [
      {
        title: 'Un projet par client',
        body: 'Créez un projet pour chaque commande. Vous y rangez le meuble, ses versions et les échanges avec votre client.',
        target: 'a[href$="/projets/nouveau"]',
      },
      {
        title: 'Invitez votre client',
        body: 'Il reçoit un lien et un code, sans créer de compte. Il voit le meuble en 3D, l’essaie chez lui et vous répond.',
      },
      {
        title: 'Rien ne part en fabrication par erreur',
        body: 'Il faut une version approuvée par le client et votre relevé sur place confirmé.',
      },
    ],
  },
  configurator: {
    label: 'Sur mesure',
    steps: [
      { title: 'Partez d’un modèle', body: 'Choisissez un meuble de base : étagère, bureau, dressing.' },
      {
        title: 'Réglez les cotes',
        body: 'Saisissez largeur, profondeur et hauteur en centimètres. Le modèle reste dans des cotes réalisables.',
        target: 'section[aria-label="Réglages"]',
      },
      {
        title: 'Ou demandez-le en une phrase',
        body: 'Écrivez « mets-la à 1m80 de large » : l’assistant propose, vous relisez l’avant et l’après, puis vous appliquez. Rien ne change sans vous.',
      },
      { title: 'Gardez-le', body: 'Enregistrez le meuble dans vos créations, ou ajoutez-le à un projet client.' },
      {
        title: 'Faites-en une image',
        body: 'Le rendu photoréaliste part du modèle exact, aux mêmes cotes. Vous pourrez le montrer à votre client depuis son projet.',
      },
    ],
  },
  studio: {
    label: 'Studio',
    steps: [
      {
        title: 'Votre meuble est au centre',
        body: 'Tournez autour avec un doigt ou la souris, zoomez pour voir un détail.',
      },
      {
        title: 'Vos outils sont ici',
        body: 'Ajoutez un bloc, puis coupez, videz ou attachez. Chaque geste est une étape : vous pouvez toujours l’annuler, rien n’est perdu.',
        target: '[role="toolbar"][aria-label="Outils"]',
      },
      {
        title: 'Les cotes exactes',
        body: 'Sélectionnez une pièce et saisissez ses dimensions en centimètres.',
        target: 'aside[aria-label="Propriétés et outils"]',
      },
      {
        title: 'Tout est enregistré',
        body: 'Le Studio sauvegarde seul. Quand le meuble est prêt, essayez-le à taille réelle.',
      },
    ],
  },
  import: {
    label: 'Import de fichiers',
    steps: [
      {
        title: 'Déposez votre plan',
        body: 'Formats acceptés : STEP, DXF, GLB. Un fichier DWG doit d’abord être exporté en STEP ou en DXF.',
        target: 'section[aria-labelledby="drop-title"]',
      },
      {
        title: 'Confirmez l’échelle et la face avant',
        body: 'Nous vous montrons les cotes lues dans le fichier : vérifiez-les avant de continuer.',
      },
      {
        title: 'Lisez le rapport',
        body: 'Il indique l’écart mesuré et le nombre de pièces. Votre fichier d’origine reste intact : c’est lui qui sert à la fabrication.',
      },
    ],
  },
  ar: {
    label: 'Essayer chez le client',
    steps: [
      { title: 'Le meuble à taille réelle', body: 'La caméra pose le meuble dans la pièce, à l’échelle 1:1.' },
      { title: 'Visez le sol', body: 'Bougez lentement le téléphone, puis touchez l’endroit où poser le meuble.' },
      {
        title: 'Une mesure à confirmer',
        body: 'L’affichage donne une idée juste, avec une marge. Avant de fabriquer, le relevé sur place reste nécessaire.',
      },
    ],
  },
  showcase: {
    label: 'Vitrine',
    steps: [
      {
        title: 'Votre page publique',
        body: 'Les visiteurs y voient en 3D les meubles que vous publiez. Aucun prix n’est affiché.',
        target: 'a[href*="/v/"]',
      },
      {
        title: 'Publiez un meuble',
        body: 'Choisissez une création, sa description et les matières que le client peut essayer. Elles viennent des matières de votre atelier.',
        target: 'a[href$="/atelier/matieres"]',
      },
      {
        title: 'Répondez aux demandes de devis',
        body: 'Chaque demande arrive dans « Demandes ». Vous pouvez inviter le visiteur : il pourra alors essayer le meuble chez lui.',
        target: 'a[href$="/demandes"]',
      },
    ],
  },
  materials: {
    label: 'Matières de l’atelier',
    steps: [
      {
        title: 'Votre palette',
        body: 'Cochez les matières que vous travaillez. Ce sont les seules que vous proposerez au client sur un meuble publié.',
      },
      {
        title: 'Vos propres noms',
        body: 'Renommez une matière comme vous l’appelez à l’atelier. Tant que la palette est vide, toute la bibliothèque reste proposée.',
      },
    ],
  },
  cutlist: {
    label: 'Fiche de débit',
    steps: [
      { title: 'La liste des pièces', body: 'Elle est calculée à partir du meuble : dimensions, matière, quantité.' },
      {
        title: 'Les plaques',
        body: 'Les panneaux sont placés sur des plaques pour limiter les chutes. Imprimez la fiche pour l’atelier.',
        target: 'section[aria-labelledby="sheets-title"]',
      },
    ],
  },
  creations: {
    label: 'Mes créations',
    steps: [
      { title: 'Tous vos meubles', body: 'Ouvrez une création pour la modifier, la dupliquer ou l’essayer.' },
      {
        title: 'Sur tous vos appareils',
        body: 'Vos créations suivent votre compte. Chacune indique si elle est à jour ou en attente du réseau.',
      },
    ],
  },
};

/** Carte unique du client invité, à sa première ouverture du projet. */
export const GUEST_GUIDE_TEXT = {
  label: 'Présentation de votre projet',
  title: ['Votre meuble,', 'en trois gestes'],
  steps: [
    { title: 'Regardez-le en 3D', body: 'Tournez autour du meuble, vérifiez ses cotes et sa matière.' },
    { title: 'Essayez-le chez vous', body: 'Votre caméra le pose à taille réelle, à l’endroit prévu.' },
    { title: 'Donnez votre avis', body: 'Laissez un commentaire ou approuvez la version proposée.' },
  ],
  action: 'Voir mon meuble',
} as const;
