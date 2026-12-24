import type { MaterialSpec, SceneDocument } from '@spacefit/core/scene';
import { FurnitureBuilder, splitSpan, type Span } from './parts';

type Slots = Readonly<Record<string, MaterialSpec>>;

/** Bibliothèque modulaire « Trame » — 160 × 34 × 200 cm. */
export function buildBookshelf(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Bibliothèque Trame', slots);
  const T = 2; // épaisseur des panneaux (cm)
  const bays = splitSpan([-80 + T, 80 - T], 3, T);
  // Hauteur (cm) du dessus de chaque tablette, par travée : rythme volontairement décalé.
  const shelfLevels: readonly number[][] = [
    [46, 84, 122, 160],
    [46, 96, 134, 166],
    [46, 78, 116, 160],
  ];

  f.group('Caisse', () => {
    f.block('Côté gauche', 'caisse', [-80, -80 + T], [0, 200], [-17, 17]);
    f.block('Côté droit', 'caisse', [80 - T, 80], [0, 200], [-17, 17]);
    f.block('Dessus', 'caisse', [-80 + T, 80 - T], [200 - T, 200], [-17, 17]);
    f.block('Socle', 'caisse', [-80 + T, 80 - T], [0, 8], [-17, 15]);
    f.block('Fond de caisse', 'caisse', [-80 + T, 80 - T], [8, 8 + T], [-16, 17]);
    bays.slice(0, -1).forEach((bay, i) => {
      f.block(`Montant ${i + 1}`, 'caisse', [bay[1], bay[1] + T], [8 + T, 200 - T], [-16, 17]);
    });
    f.block('Panneau arrière', 'fond', [-80 + T, 80 - T], [8, 200 - T], [-17, -16]);
  });

  f.group('Tablettes', () => {
    bays.forEach((bay, column) => {
      (shelfLevels[column] ?? []).forEach((top, row) => {
        f.block(`Tablette ${column + 1}.${row + 1}`, 'caisse', bay, [top - T, top], [-16, 16]);
      });
    });
  });

  f.group('Portes basses', () => {
    bays.forEach((bay, column) => {
      if (column === 1) return; // travée centrale ouverte
      f.block(`Porte ${column + 1}`, 'portes', [bay[0] + 0.2, bay[1] - 0.2], [10.3, 43.8], [15.2, 17]);
    });
  });

  return f.build();
}

/** Armoire 3 portes « Havre » — 150 × 60 × 210 cm. */
export function buildWardrobe(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Armoire Havre', slots);

  f.block('Socle', 'socle', [-73, 73], [0, 8], [-30, 23]);
  f.block('Caisse', 'caisse', [-75, 75], [8, 210], [-30, 26.2]);

  f.group('Portes', () => {
    splitSpan([-74.7, 74.7], 3, 0.4).forEach((x, i) => {
      f.block(`Porte ${i + 1}`, 'portes', x, [8.4, 209.6], [26.2, 28], 0.3);
      // Poignée verticale côté ouverture : les portes 1 et 2 s'ouvrent vers la gauche.
      const handleX = i === 2 ? x[0] + 4 : x[1] - 4;
      f.block(`Poignée ${i + 1}`, 'poignees', [handleX - 0.7, handleX + 0.7], [92, 128], [28, 30], 0.5);
    });
  });

  return f.build();
}

/** Façade à tasseaux verticaux : panneau de fond + lames régulières. */
function slattedFront(f: FurnitureBuilder, name: string, x: Span, y: Span, zBack: number): void {
  const slat = 1.6;
  const count = Math.floor((x[1] - x[0] + 1) / (slat + 1));
  const gap = (x[1] - x[0] - count * slat) / (count - 1);
  f.block(`${name} — panneau`, 'facades', x, y, [zBack, zBack + 0.8]);
  for (let i = 0; i < count; i += 1) {
    const x0 = x[0] + i * (slat + gap);
    f.block(`${name} — tasseau ${i + 1}`, 'facades', [x0, x0 + slat], y, [zBack + 0.8, zBack + 2]);
  }
}

/** Meuble TV « Horizon » — 180 × 42 × 48 cm. */
export function buildTvUnit(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Meuble TV Horizon', slots);
  const T = 2;
  const bays = splitSpan([-90 + T, 90 - T], 3, T);

  f.group('Piètement', () => {
    for (const [i, [x, z]] of ([[-82, 14], [82, 14], [-82, -14], [82, -14]] as const).entries()) {
      f.leg(`Pied ${i + 1}`, 'pieds', x, z, [0, 14], 1.25);
    }
  });

  f.group('Caisse', () => {
    f.block('Dessus', 'caisse', [-90, 90], [48 - T, 48], [-21, 21], 0.3);
    f.block('Dessous', 'caisse', [-90, 90], [14, 14 + T], [-21, 21], 0.3);
    f.block('Côté gauche', 'caisse', [-90, -90 + T], [14 + T, 48 - T], [-21, 21]);
    f.block('Côté droit', 'caisse', [90 - T, 90], [14 + T, 48 - T], [-21, 21]);
    f.block('Panneau arrière', 'caisse', [-90 + T, 90 - T], [14 + T, 48 - T], [-21, -20]);
    bays.slice(0, -1).forEach((bay, i) => {
      f.block(`Séparation ${i + 1}`, 'caisse', [bay[1], bay[1] + T], [14 + T, 48 - T], [-20, 19]);
    });
    const center = bays[1];
    if (center) f.block('Tablette centrale', 'caisse', center, [30, 31.6], [-20, 18]);
  });

  f.group('Façades', () => {
    const [left, , right] = bays;
    if (left) slattedFront(f, 'Porte gauche', [left[0] + 0.2, left[1] - 0.2], [16.3, 45.7], 19);
    if (right) slattedFront(f, 'Porte droite', [right[0] + 0.2, right[1] - 0.2], [16.3, 45.7], 19);
  });

  return f.build();
}

/** Buffet « Rive » — 160 × 45 × 80 cm. */
export function buildSideboard(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Buffet Rive', slots);

  f.group('Piètement', () => {
    for (const [i, [x, z]] of ([[-72, 15], [72, 15], [-72, -15], [72, -15]] as const).entries()) {
      f.leg(`Pied ${i + 1}`, 'pieds', x, z, [0, 18], 1.3, 2.2);
    }
  });

  f.block('Caisse', 'caisse', [-80, 80], [18, 80], [-22.5, 20.5], 0.4);

  f.group('Portes', () => {
    splitSpan([-78, 78], 4, 0.4).forEach((x, i) => {
      f.block(`Porte ${i + 1}`, 'portes', x, [20, 78], [20.5, 22.5], 0.3);
    });
  });

  return f.build();
}

/** Îlot de cuisine « Monolithe » — 180 × 90 × 92 cm. */
export function buildKitchenIsland(id: string, slots: Slots): SceneDocument {
  const f = new FurnitureBuilder(id, 'Îlot Monolithe', slots);

  f.group('Plan de travail', () => {
    f.block('Plan', 'plan', [-90, 90], [88, 92], [-45, 45], 0.4);
    f.block('Jambage gauche', 'plan', [-90, -86], [0, 88], [-45, 45], 0.4);
    f.block('Jambage droit', 'plan', [86, 90], [0, 88], [-45, 45], 0.4);
  });

  // Côté cuisine (tiroirs) vers +Z ; côté séjour, 12 cm de débord pour les tabourets.
  f.block('Socle', 'socle', [-86, 86], [0, 10], [-30, 38]);
  f.block('Caisson', 'facades', [-86, 86], [10, 88], [-33, 41]);

  f.group('Façades tiroirs', () => {
    splitSpan([-85.6, 85.6], 3, 0.4).forEach((x, column) => {
      splitSpan([10.4, 84], 3, 0.4).forEach((y, row) => {
        f.block(`Tiroir ${column + 1}.${row + 1}`, 'facades', x, y, [41, 43]);
      });
    });
    f.block('Gorge de préhension', 'socle', [-86, 86], [84, 88], [41, 42]);
  });

  return f.build();
}
