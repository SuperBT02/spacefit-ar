import { computeExactBounds } from '@spacefit/core/csg';
import { isShareable, packDocument, unpackDocument, type SceneDocument } from '@spacefit/core/scene';
import type { Dimensions } from '@spacefit/core/units';
import { MANUFACTURERS } from '@/features/catalog/data/manufacturers';
import { findFinish, findProduct, PRODUCTS } from '@/features/catalog/data/products';
import type { Finish, Product } from '@/features/catalog/data/types';
import { findModel, readConfiguration } from '@/features/configurator/models';
import type { ParametricModel, ParamValues } from '@/features/configurator/types';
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
  /** Finitions proposées sans quitter l'essai (catalogue et modèles réglables). */
  finishes?: readonly Finish[];
  /** Le même objet dans une autre finition. */
  withFinish?: (finishId: string) => ArSubject;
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
    finishes: product.finishes,
    withFinish: (id) => productSubject(product, id),
  };
}

/** Un modèle réglable, dans la configuration donnée. */
export function modelSubject(model: ParametricModel, values: ParamValues, finish: Finish): ArSubject {
  return {
    key: `modele:${model.id}`,
    name: `${model.name} sur-mesure`,
    caption: `${model.maker} · ${model.kind}`,
    doc: model.build(values, finish.materials),
    size: model.dimensions(values),
    finish,
    finishes: model.finishes,
    withFinish: (id) => modelSubject(model, values, model.finishes.find((item) => item.id === id) ?? finish),
  };
}

export function creationSubject(doc: SceneDocument, caption = 'Création sur-mesure'): ArSubject {
  return {
    key: `creation:${doc.id}`,
    name: doc.name,
    caption,
    doc,
    size: computeExactBounds(doc).size,
  };
}

/**
 * Objets remis à l'essai sans passer par l'adresse : un meuble importé ne tient pas dans un lien
 * (son modèle vit derrière un compte). Ils sont gardés le temps de la visite, pas au-delà.
 */
const handedOver = new Map<string, ArSubject>();

/** Adresse de l'essai en situation pour un document : dans le lien s'il s'y prête, sinon remis en mémoire. */
export function arPath(doc: SceneDocument, caption: string): string {
  if (isShareable(doc)) return `/ar?doc=${packDocument(doc)}`;
  handedOver.set(doc.id, creationSubject(doc, caption));
  return `/ar?remise=${encodeURIComponent(doc.id)}`;
}

/** La création demandée n'existe pas sur cet appareil (lien ouvert ailleurs, ou supprimée). */
export class CreationNotFoundError extends Error {
  constructor() {
    super('Création introuvable sur cet appareil.');
    this.name = 'CreationNotFoundError';
  }
}

/**
 * Objet demandé par l'URL, sinon le premier du catalogue :
 * - `?doc=…` : création encodée dans le lien (partage sans serveur) ;
 * - `?creation=…` : création enregistrée sur cet appareil ;
 * - `?remise=…` : document remis en mémoire par une autre page (meuble importé) ;
 * - `?modele=…&l=…` : modèle réglable et ses cotes ;
 * - `?produit=…&finition=…` : meuble du catalogue.
 * @throws InvalidShareLinkError | CreationNotFoundError
 */
export async function resolveSubject(params: URLSearchParams): Promise<ArSubject> {
  const shared = params.get('doc');
  if (shared) return creationSubject(unpackDocument(shared), 'Création partagée');
  const handed = params.get('remise');
  if (handed) {
    const subject = handedOver.get(handed);
    // Page rechargée : la remise est perdue, on le dit plutôt que de montrer un autre meuble.
    if (!subject) throw new CreationNotFoundError();
    return subject;
  }
  const model = findModel(params.get('modele'));
  if (model) {
    const { values, finish } = readConfiguration(model, params);
    return modelSubject(model, values, finish);
  }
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
