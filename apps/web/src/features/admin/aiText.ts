import { formatDate, formatUsd } from './format';

/** Textes du bloc « Assistant et rendus » de l'espace admin. */
export const AI_TEXT = {
  title: 'Assistant et rendus',
  sub: 'Coût réel de chaque tâche, limites par atelier, et arrêt automatique quand le plafond du mois est atteint.',
  ceiling: 'Plafond du mois',
  spent: (spent: number, ceiling: number): string => `${formatUsd(spent)} sur ${formatUsd(ceiling)}`,
  running: (resumesAt: string): string => `Au plafond, l’assistant et les rendus s’arrêtent pour tous les ateliers jusqu’au ${formatDate(resumesAt)}. Le reste de l’application continue.`,
  paused: (resumesAt: string): string => `Plafond atteint : l’assistant et les rendus sont arrêtés pour tous les ateliers jusqu’au ${formatDate(resumesAt)}.`,
  newCeiling: 'Nouveau plafond, en dollars',
  reason: 'Motif du changement',
  reasonHint: 'Inscrit au journal. Cinq caractères au moins.',
  saveCeiling: 'Changer le plafond',
  ceilingSaved: 'Plafond modifié.',
  colWorkshop: 'Atelier',
  colAssistant: 'Demandes à l’assistant',
  colRenders: 'Rendus par mois',
  colFailed: 'Échecs non décomptés',
  colCost: 'Coût réel du mois',
  used: (used: number): string => `${used} ce mois, sur`,
  limitFor: (kind: string, name: string): string => `${kind} : limite de ${name}`,
  save: 'Enregistrer',
  saved: 'Limites enregistrées.',
  empty: 'Aucun atelier.',
  note: 'Le coût réel additionne les jetons facturés de chaque demande. Une demande en échec n’est pas comptée dans la limite de l’atelier ; son coût éventuel l’est dans la dépense du mois.',
} as const;
