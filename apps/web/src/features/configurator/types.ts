import type { SceneDocument } from '@spacefit/core/scene';
import type { Dimensions } from '@spacefit/core/units';
import type { Finish } from '@/features/catalog/data/types';

/** Valeurs des réglages d'un modèle : cotes en CENTIMÈTRES, nombres entiers, bascules en 0 / 1. */
export type ParamValues = Readonly<Record<string, number>>;

interface ParamBase {
  /** Clé courte, utilisée telle quelle dans l'adresse (`?l=160&h=200`). */
  key: string;
  label: string;
  hint?: string;
}

/** Cote réglable au curseur (cm). */
export interface LengthParam extends ParamBase {
  kind: 'length';
  min: number;
  max: number;
  step: number;
  default: number;
}

/** Nombre entier réglable par boutons + / −. */
export interface CountParam extends ParamBase {
  kind: 'count';
  min: number;
  max: number;
  default: number;
}

export interface ToggleParam extends ParamBase {
  kind: 'toggle';
  default: boolean;
}

export type ParamDef = LengthParam | CountParam | ToggleParam;

export interface ParamRange {
  min: number;
  max: number;
}

/**
 * Meuble réglable : la même construction procédurale que le catalogue, mais pilotée par des
 * paramètres. Le modèle connaît ses propres règles (portée maximale d'une tablette, écart
 * minimal entre deux niveaux…) et les applique : on ne peut pas configurer un meuble infaisable.
 */
export interface ParametricModel {
  id: string;
  name: string;
  /** Type d'objet, ex. « Bibliothèque sur-mesure ». */
  kind: string;
  maker: string;
  tagline: string;
  params: readonly ParamDef[];
  finishes: readonly [Finish, ...Finish[]];
  /**
   * Bornes réelles d'un réglage compte tenu des autres (ex. le nombre de travées possibles
   * dépend de la largeur). Absent = bornes de la définition.
   */
  range: (key: string, values: ParamValues) => ParamRange;
  /** Hors-tout exact du meuble configuré (m). */
  dimensions: (values: ParamValues) => Dimensions;
  /**
   * Règles de fabrication, en phrases : ce que l'assistant de cotes doit savoir des bornes croisées.
   * Texte éprouvé par l'essai des 20 demandes : le rejouer après toute modification.
   */
  rules: readonly string[];
  /** Explications affichées sous les réglages (répartition des travées, hauteur utile…). */
  describe: (values: ParamValues) => string[];
  /** Estimation indicative du prix (€), arrondie à la dizaine. */
  price: (values: ParamValues) => number;
  build: (values: ParamValues, materials: Finish['materials']) => SceneDocument;
}
