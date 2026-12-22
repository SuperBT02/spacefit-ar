import { computeExactBounds } from '@/core/csg';
import type { SceneDocument } from '@/core/scene';
import type { Dimensions } from '@/core/units';
import { MANUFACTURERS } from '@/features/catalog/data/manufacturers';
import { findFinish, findProduct, PRODUCTS } from '@/features/catalog/data/products';
import type { Finish, Product } from '@/features/catalog/data/types';
import { getCreation, listCreations } from '@/lib/persistence/creations';

/** L'objet essayé en situation : un meuble du catalogue (avec finition) ou une création. */
export interface ArSubject {
  /** Clé stable : `produit:<id>` ou `creation:<id>`. */
  key: string;
  name: string;
  /** Ligne de contexte : fabricant et type, ou « Création sur-mesure ». */
  caption: string;
  doc: SceneDocument;
  size: Dimensions;
  product?: Product;
  finish?: Finish;
}

export function productSubject(product: Product, finishId?: string | null): ArSubject {
  const finish = findFinish(product, finishId);
  return {
    key: `produit:${product.id}`,
    name: product.name,
    caption: `${MANUFACTURERS[product.manufacturerId].name} · ${product.kind}`,
    doc: product.build(finish.materials),
    size: product.dimensions,
    product,
    finish,
  };
}

export function creationSubject(doc: SceneDocument): ArSubject {
  return {
    key: `creation:${doc.id}`,
    name: doc.name,
    caption: 'Création sur-mesure',
    doc,
    size: computeExactBounds(doc).size,
  };
}

/** La création demandée n'existe pas sur cet appareil (lien ouvert ailleurs, ou supprimée). */
export class CreationNotFoundError extends Error {
  constructor() {
    super('Création introuvable sur cet appareil.');
    this.name = 'CreationNotFoundError';
  }
}

/** Objet demandé par l'URL (`?produit=…&finition=…` ou `?creation=…`), sinon le premier du catalogue. */
export async function resolveSubject(params: URLSearchParams): Promise<ArSubject> {
  const creationId = params.get('creation');
  if (creationId) {
    const stored = await getCreation(creationId).catch(() => undefined);
    if (stored && stored.doc.rootIds.length > 0) return creationSubject(stored.doc);
    // Les créations vivent dans le navigateur où elles ont été faites : plutôt que de montrer
    // un autre meuble sans rien dire, on l'explique.
    throw new CreationNotFoundError();
  }
  const product = findProduct(params.get('produit') ?? undefined) ?? PRODUCTS[0];
  if (!product) throw new Error('Catalogue vide.');
  return productSubject(product, params.get('finition'));
}

export interface SubjectChoice {
  key: string;
  name: string;
  caption: string;
  load: () => ArSubject;
}

/** Tout ce qu'on peut essayer sans quitter la caméra : créations d'abord, puis catalogue. */
export async function listSubjectChoices(): Promise<SubjectChoice[]> {
  const creations = await listCreations().catch(() => []);
  return [
    ...creations
      .filter((creation) => creation.doc.rootIds.length > 0)
      .map((creation) => ({
        key: `creation:${creation.doc.id}`,
        name: creation.doc.name,
        caption: 'Ma création',
        load: () => creationSubject(creation.doc),
      })),
    ...PRODUCTS.map((product) => ({
      key: `produit:${product.id}`,
      name: product.name,
      caption: product.kind,
      load: () => productSubject(product),
    })),
  ];
}
