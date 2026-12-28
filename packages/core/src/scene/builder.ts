import type { Meters } from '@spacefit/core/units';
import {
  IDENTITY_TRANSFORM,
  type GroupNode,
  type MaterialId,
  type MaterialSpec,
  type NodeId,
  type PrimitiveNode,
  type PrimitiveShape,
  type SceneDocument,
  type SceneDocumentMeta,
  type SceneNode,
  type Vec3,
} from './types';

interface PartOptions {
  rotation?: Vec3;
}

/**
 * Fabrique fluide de `SceneDocument`, utilisée par les modèles procéduraux du catalogue.
 * Les positions sont celles du CENTRE de chaque pièce, en mètres, dans le repère du parent.
 * Les ids sont déterministes (compteur) : un même modèle produit toujours le même document.
 */
export class DocBuilder {
  private readonly nodes: Record<NodeId, SceneNode> = {};
  private readonly materials: Record<MaterialId, MaterialSpec> = {};
  private readonly rootIds: NodeId[] = [];
  private readonly parentStack: GroupNode[] = [];
  private counter = 0;

  constructor(
    private readonly id: string,
    private readonly name: string,
  ) {}

  /** Déclare un emplacement de matière (ex. `structure`, `assise`). */
  material(slot: string, spec: MaterialSpec): this {
    this.materials[slot as MaterialId] = spec;
    return this;
  }

  /** Bloc centré en `center`. `bevel` arrondit les arêtes. */
  box(
    name: string,
    size: { w: Meters; d: Meters; h: Meters; bevel?: Meters },
    center: Vec3,
    slot: string,
    options: PartOptions = {},
  ): this {
    const shape: PrimitiveShape = {
      type: 'box',
      width: size.w,
      depth: size.d,
      height: size.h,
      ...(size.bevel !== undefined ? { bevel: size.bevel } : {}),
    };
    return this.primitive(name, shape, center, slot, options);
  }

  /** Cylindre d'axe Y centré en `center`. */
  cylinder(
    name: string,
    size: { r: Meters; h: Meters; rTop?: Meters },
    center: Vec3,
    slot: string,
    options: PartOptions = {},
  ): this {
    const shape: PrimitiveShape = {
      type: 'cylinder',
      radius: size.r,
      height: size.h,
      ...(size.rTop !== undefined ? { radiusTop: size.rTop } : {}),
    };
    return this.primitive(name, shape, center, slot, options);
  }

  /** Tube / profilé creux d'axe Y centré en `center`. */
  tube(
    name: string,
    size: { profile: 'round' | 'square'; outer: Meters; wall: Meters; length: Meters },
    center: Vec3,
    slot: string,
    options: PartOptions = {},
  ): this {
    return this.primitive(name, { type: 'tube', ...size }, center, slot, options);
  }

  /** Regroupe les pièces créées dans `content` sous un nœud nommé (calque). */
  group(name: string, content: () => void): this {
    const group: GroupNode = {
      ...this.base(name),
      kind: 'group',
      transform: IDENTITY_TRANSFORM,
      childIds: [],
    };
    this.attach(group);
    this.parentStack.push(group);
    try {
      content();
    } finally {
      this.parentStack.pop();
    }
    return this;
  }

  build(meta: Pick<SceneDocumentMeta, 'source' | 'productId'>): SceneDocument {
    return {
      schemaVersion: 1,
      id: this.id,
      name: this.name,
      rootIds: this.rootIds,
      nodes: this.nodes,
      materials: this.materials,
      meta: { ...meta, createdAt: 0, updatedAt: 0 },
    };
  }

  private primitive(
    name: string,
    shape: PrimitiveShape,
    center: Vec3,
    slot: string,
    options: PartOptions,
  ): this {
    if (!(slot in this.materials)) {
      throw new Error(`Matière « ${slot} » non déclarée dans le modèle « ${this.name} ».`);
    }
    const node: PrimitiveNode = {
      ...this.base(name),
      kind: 'primitive',
      shape,
      materialId: slot as MaterialId,
      transform: {
        position: center,
        rotation: options.rotation ?? [0, 0, 0],
        scale: [1, 1, 1],
      },
    };
    this.attach(node);
    return this;
  }

  private base(name: string) {
    this.counter += 1;
    const parent = this.parentStack.at(-1);
    return {
      id: `n${this.counter}` as NodeId,
      name,
      parentId: parent ? parent.id : null,
      visible: true,
      locked: false,
    };
  }

  private attach(node: SceneNode): void {
    this.nodes[node.id] = node;
    const parent = this.parentStack.at(-1);
    if (parent) parent.childIds.push(node.id);
    else this.rootIds.push(node.id);
  }
}

/** Renvoie une copie du document avec un autre jeu de matières (changement de finition). */
export function withMaterials(
  doc: SceneDocument,
  materials: Readonly<Record<string, MaterialSpec>>,
): SceneDocument {
  return { ...doc, materials: { ...doc.materials, ...(materials as Record<MaterialId, MaterialSpec>) } };
}
