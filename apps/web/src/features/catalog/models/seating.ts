import type { MaterialSpec, SceneDocument } from '@spacefit/core/scene';
import { FurnitureBuilder, splitSpan } from './parts';

type Slots = Readonly<Record<string, MaterialSpec>>;

/** Canapé 3 places « Aalto » — 220 × 92 × 80 cm. */
export function buildSofa(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Canapé Aalto', slots);

  f.group('Piètement', () => {
    for (const [i, [x, z]] of ([[-101, 37], [101, 37], [-101, -37], [101, -37]] as const).entries()) {
      f.leg(`Pied ${i + 1}`, 'pieds', x, z, [0, 14], 1.6, 2.5);
    }
  });

  f.group('Structure', () => {
    f.block('Socle', 'tissu', [-110, 110], [14, 30], [-46, 46], 3);
    f.block('Dossier', 'tissu', [-110, 110], [30, 80], [-46, -27], 6);
    f.block('Accoudoir gauche', 'tissu', [-110, -92], [30, 59], [-27, 46], 6);
    f.block('Accoudoir droit', 'tissu', [92, 110], [30, 59], [-27, 46], 6);
  });

  f.group('Coussins', () => {
    splitSpan([-91.5, 91.5], 3, 0.8).forEach((x, i) => {
      f.block(`Assise ${i + 1}`, 'tissu', x, [30, 45], [-27, 45], 5);
      f.block(`Dosseret ${i + 1}`, 'tissu', x, [45, 74], [-27, -9], 7);
    });
  });

  return f.build();
}

/** Fauteuil « Coque » — 78 × 82 × 76 cm. */
export function buildArmchair(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Fauteuil Coque', slots);

  f.group('Piètement', () => {
    for (const [i, [x, z]] of ([[-31, 33], [31, 33], [-31, -33], [31, -33]] as const).entries()) {
      f.leg(`Pied ${i + 1}`, 'pieds', x, z, [0, 22], 1.4, 2.3);
    }
  });

  f.group('Coque', () => {
    f.block('Assise', 'tissu', [-39, 39], [22, 38], [-41, 41], 6);
    f.block('Dossier', 'tissu', [-39, 39], [38, 76], [-41, -25], 7);
    f.block('Accoudoir gauche', 'tissu', [-39, -27], [38, 57], [-25, 41], 5);
    f.block('Accoudoir droit', 'tissu', [27, 39], [38, 57], [-25, 41], 5);
  });

  f.group('Coussins', () => {
    f.block('Coussin d’assise', 'tissu', [-26.5, 26.5], [38, 49], [-25, 39], 4.5);
    f.block('Coussin de dossier', 'tissu', [-25, 25], [49, 72], [-25, -11], 6);
  });

  return f.build();
}
