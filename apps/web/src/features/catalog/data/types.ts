import type { MaterialSpec, SceneDocument } from '@spacefit/core/scene';
import type { Dimensions } from '@spacefit/core/units';

export type ProductId = string & { readonly __brand: 'ProductId' };
export type ManufacturerId = 'nordhem' | 'atelier-brume' | 'linea-systeme' | 'maison-severin' | 'cucina-forma';
export type CategoryId = 'assises' | 'tables' | 'rangements' | 'bureau' | 'cuisine' | 'multimedia';

export interface Manufacturer {
  id: ManufacturerId;
  name: string;
  origin: string;
  tagline: string;
}

export interface Category {
  id: CategoryId;
  label: string;
}

/** Une finition = un jeu complet de matières pour les emplacements du modèle. */
export interface Finish {
  id: string;
  label: string;
  /** Deux couleurs représentatives pour la pastille du sélecteur. */
  swatch: readonly [string, string];
  materials: Readonly<Record<string, MaterialSpec>>;
}

export interface Product {
  id: ProductId;
  reference: string;
  name: string;
  /** Type d'objet, ex. « Canapé 3 places ». */
  kind: string;
  manufacturerId: ManufacturerId;
  category: CategoryId;
  tagline: string;
  description: string;
  /** Dimensions hors-tout exactes, en mètres (L = X, P = Z, H = Y). */
  dimensions: Dimensions;
  priceEUR: number;
  leadTimeWeeks: number;
  highlights: readonly string[];
  finishes: readonly [Finish, ...Finish[]];
  /** Génère le modèle 3D procédural avec les matières d'une finition. */
  build: (materials: Finish['materials']) => SceneDocument;
}
