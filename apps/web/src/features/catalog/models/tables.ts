import type { MaterialSpec, SceneDocument } from '@spacefit/core/scene';
import { FurnitureBuilder } from './parts';

type Slots = Readonly<Record<string, MaterialSpec>>;

/** Table basse « Galet » — 110 × 60 × 36 cm. */
export function buildCoffeeTable(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Table basse Galet', slots);

  f.block('Plateau', 'plateau', [-55, 55], [32, 36], [-30, 30], 1.2);

  f.group('Piètement', () => {
    for (const [i, [x, z]] of ([[-49, 24], [49, 24], [-49, -24], [49, -24]] as const).entries()) {
      f.post(`Montant ${i + 1}`, 'structure', x, z, [0, 32], 2.5);
    }
    f.block('Traverse avant', 'structure', [-47.75, 47.75], [29.5, 32], [22.75, 25.25]);
    f.block('Traverse arrière', 'structure', [-47.75, 47.75], [29.5, 32], [-25.25, -22.75]);
    f.block('Traverse gauche', 'structure', [-50.25, -47.75], [29.5, 32], [-22.75, 22.75]);
    f.block('Traverse droite', 'structure', [47.75, 50.25], [29.5, 32], [-22.75, 22.75]);
  });

  f.block('Tablette basse', 'tablette', [-47.75, 47.75], [9, 10.8], [-22.75, 22.75]);

  return f.build();
}

/** Table à manger « Banquet » — 200 × 95 × 75 cm. */
export function buildDiningTable(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Table Banquet', slots);

  f.block('Plateau', 'plateau', [-100, 100], [71, 75], [-47.5, 47.5], 0.8);

  f.group('Piètement', () => {
    for (const [i, [x, z]] of ([[-91, 38.5], [91, 38.5], [-91, -38.5], [91, -38.5]] as const).entries()) {
      f.block(`Pied ${i + 1}`, 'pieds', [x - 3.5, x + 3.5], [0, 71], [z - 3.5, z + 3.5], 0.5);
    }
    f.block('Ceinture avant', 'pieds', [-87.5, 87.5], [62, 71], [37, 39.5]);
    f.block('Ceinture arrière', 'pieds', [-87.5, 87.5], [62, 71], [-39.5, -37]);
    f.block('Ceinture gauche', 'pieds', [-92.25, -89.75], [62, 71], [-35, 35]);
    f.block('Ceinture droite', 'pieds', [89.75, 92.25], [62, 71], [-35, 35]);
  });

  return f.build();
}

/** Bureau « Studio 140 » — 140 × 70 × 75 cm. */
export function buildDesk(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Bureau Studio 140', slots);

  f.block('Plateau', 'plateau', [-70, 70], [72, 75], [-35, 35], 0.5);

  f.group('Piètement', () => {
    for (const [i, [x, z]] of ([[-64, 29], [64, 29], [-64, -29], [64, -29]] as const).entries()) {
      f.post(`Montant ${i + 1}`, 'structure', x, z, [0, 72], 4);
    }
    f.block('Traverse gauche', 'structure', [-66, -62], [68, 72], [-27, 27]);
    f.block('Traverse droite', 'structure', [62, 66], [68, 72], [-27, 27]);
    f.block('Patin gauche', 'structure', [-66, -62], [0, 2], [-27, 27]);
    f.block('Patin droit', 'structure', [62, 66], [0, 2], [-27, 27]);
    f.block('Entretoise arrière', 'structure', [-62, 62], [40, 44], [-31, -27]);
  });

  f.group('Caisson tiroirs', () => {
    f.block('Caisson', 'caisson', [22, 60], [56, 72], [-30, 28]);
    f.block('Façade tiroir', 'caisson', [22.3, 59.7], [56.3, 71.5], [28, 29.8]);
    f.block('Poignée', 'structure', [35, 47], [63.2, 64.4], [29.8, 31]);
  });

  f.block('Goulotte passe-câbles', 'structure', [-40, 15], [62, 64], [-30, -18]);

  return f.build();
}
