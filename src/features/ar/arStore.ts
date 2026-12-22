import { create } from 'zustand';
import type { ArSubject } from './subject';

/** Position de l'objet sur le sol (m) et orientation autour de la verticale (rad). */
export interface Placement {
  x: number;
  z: number;
  rotation: number;
  /** Hauteur du sol sous l'objet : 0 en mode caméra, niveau du sol détecté en AR native. */
  y: number;
}

/** Un meuble posé dans la scène, en plus de celui que l'on manipule. */
export interface PlacedItem {
  id: string;
  subject: ArSubject;
  placement: Placement;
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

/**
 * Pourquoi le sol n'est pas encore trouvé, en AR native : le guidage affiche une consigne
 * adaptée à la cause plutôt qu'une phrase unique.
 */
export type ScanHint = 'searching' | 'stalled' | 'too-fast' | 'aim-lower' | 'tracking-lost';

/** Fonctions réellement accordées par le navigateur à la session AR en cours. */
export interface XrSupport {
  anchors: boolean;
  /** Accès à l'image de la caméra : la photo composite devient possible. */
  photo: boolean;
  /** Carte de profondeur : un objet réel peut passer devant le meuble virtuel. */
  occlusion: boolean;
}

export const DEFAULT_PLACEMENT: Placement = { x: 0, z: -2.6, rotation: 0, y: 0 };
export const DEFAULT_CALIBRATION: Calibration = { height: 1.4, pitch: 22, fov: 60 };
const NEUTRAL_LIGHT: LightEstimate = { intensity: 1, color: '#ffffff' };
const NO_XR_SUPPORT: XrSupport = { anchors: false, photo: false, occlusion: false };

/** Au-delà, la scène devient illisible sur un écran de téléphone (et lourde à rendre). */
export const MAX_ITEMS = 6;
/** Espace laissé entre deux meubles quand on en ajoute un (m). */
const ADD_GAP = 0.3;

interface ArState {
  /** Le meuble manipulé : gestes, cotes, finition et capture s'appliquent à lui. */
  subject: ArSubject | null;
  placement: Placement;
  /** Identifiant du meuble manipulé parmi ceux de la scène. */
  activeId: string;
  /** Les autres meubles posés. */
  others: PlacedItem[];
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
  scanHint: ScanHint;
  xr: XrSupport;
  /** Incrémenté par « Placer ici » : la scène WebXR ancre l'objet sur le réticule. */
  placeRequest: number;
  /** Rapport largeur / hauteur de la vue, pour cadrer l'objet à son arrivée. */
  viewAspect: number;
  /** Guide de capture : actif, et points de vue déjà photographiés. */
  guide: { active: boolean; done: string[] };

  setSubject: (subject: ArSubject) => void;
  /** Ajoute un meuble à la scène ; il devient le meuble manipulé. */
  addItem: (subject: ArSubject) => void;
  /** Rend la main à un meuble déjà posé. */
  selectItem: (id: string) => void;
  /** Retire le meuble manipulé (il en reste toujours au moins un). */
  removeActive: () => void;
  /** Repart d'une scène vide (nouvelle visite de la page). */
  resetScene: () => void;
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
  setScanHint: (hint: ScanHint) => void;
  setXrSupport: (support: Partial<XrSupport>) => void;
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
  // Un meuble haut (bibliothèque, armoire) doit aussi tenir en hauteur dans le cadre.
  const forHeight = (size.height * 0.75) / Math.tan((state.calibration.fov * Math.PI) / 360);
  return Math.min(8, Math.max(1.6, halfWidth / Math.tan(horizontalFov / 2), forHeight));
}

let itemCounter = 0;
const nextItemId = (): string => {
  itemCounter += 1;
  return `item-${itemCounter}`;
};

export const useArStore = create<ArState>()((set) => ({
  subject: null,
  placement: DEFAULT_PLACEMENT,
  activeId: nextItemId(),
  others: [],
  calibration: DEFAULT_CALIBRATION,
  placed: false,
  showDimensions: true,
  showGrid: true,
  showReference: false,
  gyro: false,
  light: NEUTRAL_LIGHT,
  surfaceFound: false,
  surface: 'none',
  scanHint: 'searching',
  xr: NO_XR_SUPPORT,
  placeRequest: 0,
  viewAspect: 0.5,
  guide: { active: false, done: [] },

  setSubject: (subject) =>
    set((state) => {
      // Premier objet : on le pose à la bonne distance. Ensuite, l'article change sur place.
      if (state.subject) return { subject };
      return { subject, placement: { x: 0, z: -fitDistance({ ...state, subject }), rotation: 0, y: 0 } };
    }),

  addItem: (subject) =>
    set((state) => {
      if (!state.subject) return { subject, placement: { x: 0, z: -fitDistance({ ...state, subject }), rotation: 0, y: 0 } };
      if (state.others.length + 1 >= MAX_ITEMS) return state;
      const current: PlacedItem = { id: state.activeId, subject: state.subject, placement: state.placement };
      // Le nouveau meuble arrive devant le précédent, côté utilisateur, sans le toucher : il
      // est donc dans le cadre (une table basse devant un canapé). En AR native, cette
      // position est remplacée par celle du réticule au moment de « Placer ici ».
      const shift = state.subject.size.depth / 2 + subject.size.depth / 2 + ADD_GAP;
      const rotation = state.placement.rotation;
      return {
        others: [...state.others, current],
        activeId: nextItemId(),
        subject,
        placement: {
          x: state.placement.x + Math.sin(rotation) * shift,
          z: state.placement.z + Math.cos(rotation) * shift,
          rotation,
          y: state.placement.y,
        },
        placed: false,
        guide: { active: false, done: [] },
      };
    }),

  selectItem: (id) =>
    set((state) => {
      const target = state.others.find((item) => item.id === id);
      if (!target || !state.subject) return state;
      const current: PlacedItem = { id: state.activeId, subject: state.subject, placement: state.placement };
      return {
        others: [...state.others.filter((item) => item.id !== id), current],
        activeId: target.id,
        subject: target.subject,
        placement: target.placement,
        placed: true,
        guide: { active: false, done: [] },
      };
    }),

  removeActive: () =>
    set((state) => {
      const next = state.others.at(-1);
      if (!next) return state;
      return {
        others: state.others.slice(0, -1),
        activeId: next.id,
        subject: next.subject,
        placement: next.placement,
        placed: true,
        guide: { active: false, done: [] },
      };
    }),

  resetScene: () => set({ subject: null, others: [], activeId: nextItemId(), placement: DEFAULT_PLACEMENT, placed: false, guide: { active: false, done: [] } }),
  setPlacement: (placement) => set((state) => ({ placement: { ...state.placement, ...placement } })),
  rotateBy: (radians) => set((state) => ({ placement: { ...state.placement, rotation: state.placement.rotation + radians } })),
  resetPlacement: () => set((state) => ({ placement: { x: 0, z: -fitDistance(state), rotation: 0, y: state.placement.y } })),
  setCalibration: (calibration) => set((state) => ({ calibration: { ...state.calibration, ...calibration } })),
  setPlaced: (placed) => set({ placed }),
  requestPlace: () => set((state) => ({ placeRequest: state.placeRequest + 1 })),
  toggle: (key) => set((state) => ({ [key]: !state[key] })),
  setGyro: (gyro) => set({ gyro }),
  setLight: (light) => set({ light }),
  setSurface: (surface) =>
    set((state) => (state.surface === surface ? state : { surface, surfaceFound: surface === 'floor' || surface === 'raised' })),
  setScanHint: (scanHint) => set((state) => (state.scanHint === scanHint ? state : { scanHint })),
  setXrSupport: (support) => set((state) => ({ xr: { ...state.xr, ...support } })),
  // Activer le guide repart d'une série vierge.
  setGuideActive: (active) => set({ guide: { active, done: [] } }),
  markAngleDone: (id) => set((state) => ({ guide: { ...state.guide, done: state.guide.done.includes(id) ? state.guide.done : [...state.guide.done, id] } })),
  setViewAspect: (viewAspect) => set((state) => (Math.abs(state.viewAspect - viewAspect) < 0.01 ? state : { viewAspect })),
}));
