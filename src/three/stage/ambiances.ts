/**
 * Données des ambiances lumineuses. Module sans dépendance au moteur 3D : importable par
 * l'interface sans charger Three.js.
 */

/** Ambiances lumineuses : l'objet se réfléchit et se colore selon le lieu envisagé. */
export type AmbianceId = 'studio' | 'day' | 'evening';

export interface Ambiance {
  id: AmbianceId;
  label: string;
  hint: string;
  key: { color: string; intensity: number; direction: [number, number, number] };
  fill: { color: string; intensity: number };
  sky: { color: string; ground: string; intensity: number };
  /** Intensité des reflets de l'environnement (PMREM). */
  environment: number;
  /** Dégradé de fond de la vue (haut, bas). */
  backdrop: [string, string];
  shadowOpacity: number;
}

export const AMBIANCES: Record<AmbianceId, Ambiance> = {
  studio: {
    id: 'studio',
    label: 'Studio',
    hint: 'Lumière neutre de prise de vue',
    key: { color: '#fff4e6', intensity: 2.4, direction: [1.6, 3, 2.2] },
    fill: { color: '#dfe9ff', intensity: 0.55 },
    sky: { color: '#ffffff', ground: '#d8d2c6', intensity: 0.5 },
    environment: 0.85,
    backdrop: ['#ffffff', '#efece5'],
    shadowOpacity: 0.2,
  },
  day: {
    id: 'day',
    label: 'Plein jour',
    hint: 'Pièce lumineuse, soleil par la fenêtre',
    key: { color: '#fffaf0', intensity: 3.3, direction: [2.6, 2.6, 1.2] },
    fill: { color: '#cfe2ff', intensity: 0.8 },
    sky: { color: '#dcebff', ground: '#cdbfa8', intensity: 0.75 },
    environment: 1.1,
    backdrop: ['#f4f8fd', '#e6ebf0'],
    shadowOpacity: 0.28,
  },
  evening: {
    id: 'evening',
    label: 'Soirée',
    hint: 'Éclairage chaud et tamisé',
    key: { color: '#ffc98a', intensity: 1.9, direction: [-1.8, 1.7, 2.4] },
    fill: { color: '#ff9d5c', intensity: 0.35 },
    sky: { color: '#ffd9b0', ground: '#5b4a3c', intensity: 0.32 },
    environment: 0.42,
    backdrop: ['#f1e6d8', '#cdbba6'],
    shadowOpacity: 0.34,
  },
};

export const AMBIANCE_LIST: readonly Ambiance[] = Object.values(AMBIANCES);
