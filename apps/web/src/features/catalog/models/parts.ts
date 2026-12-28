import { DocBuilder, type MaterialSpec, type SceneDocument } from '@spacefit/core/scene';
import { cm } from '@spacefit/core/units';

/** Intervalle [min, max] sur un axe, en centimètres. */
export type Span = readonly [min: number, max: number];

/**
 * Surcouche du `DocBuilder` pour décrire un meuble comme un menuisier :
 * chaque pièce est donnée par ses étendues min/max en CENTIMÈTRES sur X (largeur),
 * Y (hauteur depuis le sol) et Z (profondeur, face avant vers +Z).
 * La conversion en mètres est faite ici, une seule fois.
 */
export class FurnitureBuilder {
  private readonly doc: DocBuilder;

  constructor(
    private readonly productId: string,
    name: string,
    slots: Readonly<Record<string, MaterialSpec>>,
  ) {
    this.doc = new DocBuilder(`catalog:${productId}`, name);
    for (const [slot, spec] of Object.entries(slots)) this.doc.material(slot, spec);
  }

  /**
   * Pièce parallélépipédique ; `bevel` (cm) adoucit les arêtes. Par défaut, un chant de
   * 1,5 mm : aucune arête réelle n'est parfaitement vive, et c'est ce liseré de lumière
   * qui distingue un rendu crédible d'un assemblage de boîtes.
   */
  block(name: string, slot: string, x: Span, y: Span, z: Span, bevel = 0.15): this {
    this.doc.box(
      name,
      {
        w: cm(x[1] - x[0]),
        h: cm(y[1] - y[0]),
        d: cm(z[1] - z[0]),
        bevel: cm(bevel),
      },
      [cm((x[0] + x[1]) / 2), cm((y[0] + y[1]) / 2), cm((z[0] + z[1]) / 2)],
      slot,
    );
    return this;
  }

  /** Pied cylindrique vertical, éventuellement fuselé (`rTop` ≠ `r`). */
  leg(name: string, slot: string, x: number, z: number, y: Span, r: number, rTop?: number): this {
    this.doc.cylinder(
      name,
      { r: cm(r), h: cm(y[1] - y[0]), ...(rTop !== undefined ? { rTop: cm(rTop) } : {}) },
      [cm(x), cm((y[0] + y[1]) / 2), cm(z)],
      slot,
    );
    return this;
  }

  /** Montant vertical en tube carré creux. */
  post(name: string, slot: string, x: number, z: number, y: Span, side: number): this {
    this.doc.tube(
      name,
      { profile: 'square', outer: cm(side), wall: cm(0.3), length: cm(y[1] - y[0]) },
      [cm(x), cm((y[0] + y[1]) / 2), cm(z)],
      slot,
    );
    return this;
  }

  group(name: string, content: () => void): this {
    this.doc.group(name, content);
    return this;
  }

  build(): SceneDocument {
    return this.doc.build({ source: 'catalog', productId: this.productId });
  }
}

/** Découpe `[min, max]` en `count` travées égales séparées par `gap` (cm). */
export function splitSpan(span: Span, count: number, gap = 0): Span[] {
  const width = (span[1] - span[0] - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, i) => {
    const start = span[0] + i * (width + gap);
    return [start, start + width] as const;
  });
}
