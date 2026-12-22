import { create } from 'zustand';
import type { ArSubject } from './subject';

/** Position de l'objet sur le sol (m) et orientation autour de la verticale (rad). */
export interface Placement {
  x: number;
  z: number;
  rotation: number;
}

/** Réglages de la caméra virtuelle du mode Caméra Live. */
export interface Calibration {
  /** Hauteur du téléphone au-dessus du sol (m). */
  height: number;
  /** Inclinaison vers le bas (degrés) ; pilotée par le gyroscope s'il est actif. */
  pitch: number;
  /** Champ de vision vertical (degrés). */
  fov: number;
}

/** Lumière ambiante estimée depuis l'image caméra. */
export interface LightEstimate {
  /** Luminosité relative : 1 = pièce normalement éclairée. */
  intensity: number;
  /** Teinte dominante (`#rrggbb`). */
  color: string;
}

/**
 * Surface sous le réticule en AR native : rien, le sol, une surface horizontale surélevée
 * (table, lit…) ou une surface non horizontale (mur), sur laquelle on ne pose pas de meuble.
 */
export type SurfaceKind = 'none' | 'floor' | 'raised' | 'wall';

export const DEFAULT_PLACEMENT: Placement = { x: 0, z: -2.6, rotation: 0 };
export const DEFAULT_CALIBRATION: Calibration = { height: 1.4, pitch: 22, fov: 60 };
const NEUTRAL_LIGHT: LightEstimate = { intensity: 1, color: '#ffffff' };

interface ArState {
  subject: ArSubject | null;
  placement: Placement;
  calibration: Calibration;
  /** WebXR : l'objet est-il ancré (sinon, on vise le sol avec le réticule) ? */
  placed: boolean;
  showDimensions: boolean;
  showGrid: boolean;
  showReference: boolean;
  /** Le gyroscope pilote l'orientation de la caméra virtuelle. */
  gyro: boolean;
  light: LightEstimate;
  /** WebXR : une surface est-elle détectée sous le réticule ? */
  surfaceFound: boolean;
  /** WebXR : nature de la surface visée (seules les surfaces horizontales sont acceptées). */
  surface: SurfaceKind;
  /** Incrémenté par « Placer ici » : la scène WebXR ancre l'objet sur le réticule. */
  placeRequest: number;
  /** Rapport largeur / hauteur de la vue, pour cadrer l'objet à son arrivée. */
  viewAspect: number;
  /** Guide de capture : actif, et points de vue déjà photographiés. */
  guide: { active: boolean; done: string[] };

  setSubject: (subject: ArSubject) => void;
  setPlacement: (placement: Partial<Placement>) => void;
  rotateBy: (radians: number) => void;
  resetPlacement: () => void;
  setCalibration: (calibration: Partial<Calibration>) => void;
  setPlaced: (placed: boolean) => void;
  requestPlace: () => void;
  toggle: (key: 'showDimensions' | 'showGrid' | 'showReference') => void;
  setGyro: (gyro: boolean) => void;
  setLight: (light: LightEstimate) => void;
  setSurface: (surface: SurfaceKind) => void;
  setViewAspect: (aspect: number) => void;
  setGuideActive: (active: boolean) => void;
  markAngleDone: (id: string) => void;
}

/**
 * Distance (m) à laquelle poser l'objet pour qu'il tienne en largeur dans la vue :
 * un canapé de 2,20 m demande plus de recul qu'un fauteuil, surtout en portrait.
 */
function fitDistance(state: Pick<ArState, 'subject' | 'calibration' | 'viewAspect'>): number {
  const size = state.subject?.size;
  if (!size) return -DEFAULT_PLACEMENT.z;
  // Demi-largeur à montrer : l'objet, ses lignes de cote (20 cm de part et d'autre), puis
  // 45 % de marge pour les étiquettes et la colonne de boutons, qui mordent sur les bords.
  const halfWidth = (Math.max(size.width, size.depth) / 2 + 0.2) * 1.45;
  const horizontalFov = 2 * Math.atan(Math.tan((state.calibration.fov * Math.PI) / 360) * state.viewAspect);
  return Math.min(8, Math.max(1.6, halfWidth / Math.tan(horizontalFov / 2)));
}

export const useArStore = create<ArState>()((set) => ({
  subject: null,
  placement: DEFAULT_PLACEMENT,
  calibration: DEFAULT_CALIBRATION,
  placed: false,
  showDimensions: true,
  showGrid: true,
  showReference: false,
  gyro: false,
  light: NEUTRAL_LIGHT,
  surfaceFound: false,
  surface: 'none',
  placeRequest: 0,
  viewAspect: 0.5,
  guide: { active: false, done: [] },

  setSubject: (subject) =>
    set((state) => {
      // Premier objet : on le pose à la bonne distance. Ensuite, l'article change sur place.
      if (state.subject) return { subject };
      return { subject, placement: { x: 0, z: -fitDistance({ ...state, subject }), rotation: 0 } };
    }),
  setPlacement: (placement) => set((state) => ({ placement: { ...state.placement, ...placement } })),
  rotateBy: (radians) => set((state) => ({ placement: { ...state.placement, rotation: state.placement.rotation + radians } })),
  resetPlacement: () => set((state) => ({ placement: { x: 0, z: -fitDistance(state), rotation: 0 } })),
  setCalibration: (calibration) => set((state) => ({ calibration: { ...state.calibration, ...calibration } })),
  setPlaced: (placed) => set({ placed }),
  requestPlace: () => set((state) => ({ placeRequest: state.placeRequest + 1 })),
  toggle: (key) => set((state) => ({ [key]: !state[key] })),
  setGyro: (gyro) => set({ gyro }),
  setLight: (light) => set({ light }),
  setSurface: (surface) =>
    set((state) => (state.surface === surface ? state : { surface, surfaceFound: surface === 'floor' || surface === 'raised' })),
  // Activer le guide repart d'une série vierge.
  setGuideActive: (active) => set({ guide: { active, done: [] } }),
  markAngleDone: (id) => set((state) => ({ guide: { ...state.guide, done: state.guide.done.includes(id) ? state.guide.done : [...state.guide.done, id] } })),
  setViewAspect: (viewAspect) => set((state) => (Math.abs(state.viewAspect - viewAspect) < 0.01 ? state : { viewAspect })),
}));
