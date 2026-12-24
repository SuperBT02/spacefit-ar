import { MATERIAL_PRESETS, type MaterialSpec } from '@spacefit/core/scene';
import { cm } from '@spacefit/core/units';
import {
  buildArmchair,
  buildBookshelf,
  buildCoffeeTable,
  buildDesk,
  buildDiningTable,
  buildKitchenIsland,
  buildSideboard,
  buildSofa,
  buildTvUnit,
  buildWardrobe,
} from '../models';
import type { Finish, Product, ProductId } from './types';

const dims = (width: number, depth: number, height: number) => ({
  width: cm(width),
  depth: cm(depth),
  height: cm(height),
});

const swatchOf = (spec: MaterialSpec): string => spec.color ?? MATERIAL_PRESETS[spec.preset].color;

/** Déclare une finition ; la pastille reprend les deux premières matières citées. */
function finish(id: string, label: string, materials: Record<string, MaterialSpec>): Finish {
  const [first, second] = Object.values(materials);
  if (!first) throw new Error(`Finition « ${label} » sans matière.`);
  return { id, label, swatch: [swatchOf(first), swatchOf(second ?? first)], materials };
}

const oak: MaterialSpec = { preset: 'oak' };
const walnut: MaterialSpec = { preset: 'walnut' };
const blackMetal: MaterialSpec = { preset: 'blackMetal' };
const steel: MaterialSpec = { preset: 'brushedSteel' };
const marble: MaterialSpec = { preset: 'marble' };
const concrete: MaterialSpec = { preset: 'concrete' };
const lacquer = (color: string): MaterialSpec => ({ preset: 'lacquer', color });
const boucle = (color?: string): MaterialSpec => ({ preset: 'boucle', ...(color ? { color } : {}) });
const linen = (color?: string): MaterialSpec => ({ preset: 'linen', ...(color ? { color } : {}) });

export const PRODUCTS: readonly Product[] = [
  {
    id: 'canape-aalto' as ProductId,
    reference: 'NH-AAL-3P',
    name: 'Aalto',
    kind: 'Canapé 3 places',
    manufacturerId: 'nordhem',
    category: 'assises',
    tagline: 'Trois vraies places, assise profonde, lignes arrondies.',
    description:
      'Structure en hêtre massif, suspension à ressorts ensachés et coussins déhoussables. Son assise de 72 cm de profondeur invite à s’y installer en tailleur.',
    dimensions: dims(220, 92, 80),
    priceEUR: 2490,
    leadTimeWeeks: 6,
    highlights: ['Hauteur d’assise 45 cm', 'Coussins déhoussables', 'Pieds en bois massif'],
    finishes: [
      // La première finition est celle des vignettes : une teinte qui se détache du fond clair.
      finish('boucle-terracotta', 'Bouclé terracotta · chêne', { tissu: boucle('#c88a6a'), pieds: oak }),
      finish('boucle-ivoire', 'Bouclé ivoire · chêne', { tissu: boucle(), pieds: oak }),
      finish('lin-ardoise', 'Lin ardoise · noyer', { tissu: linen('#6f7478'), pieds: walnut }),
      finish('lin-sauge', 'Lin sauge · métal noir', { tissu: linen('#9aa58e'), pieds: blackMetal }),
    ],
    build: (materials) => buildSofa('canape-aalto', materials),
  },
  {
    id: 'fauteuil-coque' as ProductId,
    reference: 'NH-COQ-01',
    name: 'Coque',
    kind: 'Fauteuil lounge',
    manufacturerId: 'nordhem',
    category: 'assises',
    tagline: 'Un fauteuil enveloppant au gabarit compact.',
    description:
      'Coque capitonnée d’un seul tenant posée sur quatre pieds fuselés. Pensé pour les angles de séjour et les coins lecture, il s’associe au canapé Aalto.',
    dimensions: dims(78, 82, 76),
    priceEUR: 890,
    leadTimeWeeks: 5,
    highlights: ['Hauteur d’assise 49 cm', 'Pieds fuselés', 'Assorti au canapé Aalto'],
    finishes: [
      finish('boucle-moutarde', 'Bouclé moutarde · noyer', { tissu: boucle('#d1a54e'), pieds: walnut }),
      finish('boucle-ivoire', 'Bouclé ivoire · chêne', { tissu: boucle(), pieds: oak }),
      finish('lin-ardoise', 'Lin ardoise · métal noir', { tissu: linen('#6f7478'), pieds: blackMetal }),
    ],
    build: (materials) => buildArmchair('fauteuil-coque', materials),
  },
  {
    id: 'table-basse-galet' as ProductId,
    reference: 'AB-GAL-110',
    name: 'Galet',
    kind: 'Table basse',
    manufacturerId: 'atelier-brume',
    category: 'tables',
    tagline: 'Plateau minéral sur fine structure en acier.',
    description:
      'Un plateau de 4 cm aux chants adoucis repose sur un piètement en tube carré. La tablette basse accueille livres et plaids sans alourdir la silhouette.',
    dimensions: dims(110, 60, 36),
    priceEUR: 640,
    leadTimeWeeks: 3,
    highlights: ['Plateau 4 cm', 'Tablette basse', 'Patins réglables'],
    finishes: [
      finish('marbre-noir', 'Marbre blanc · métal noir', { plateau: marble, structure: blackMetal, tablette: walnut }),
      finish('chene-acier', 'Chêne · acier brossé', { plateau: oak, structure: steel, tablette: oak }),
      finish('beton-noir', 'Béton ciré · métal noir', { plateau: concrete, structure: blackMetal, tablette: concrete }),
      finish('verre-acier', 'Verre teinté · acier brossé', {
        plateau: { preset: 'tintedGlass' },
        structure: steel,
        tablette: { preset: 'tintedGlass' },
      }),
    ],
    build: (materials) => buildCoffeeTable('table-basse-galet', materials),
  },
  {
    id: 'table-banquet' as ProductId,
    reference: 'MS-BAN-200',
    name: 'Banquet',
    kind: 'Table à manger 8 couverts',
    manufacturerId: 'maison-severin',
    category: 'tables',
    tagline: 'Deux mètres de bois massif pour recevoir.',
    description:
      'Plateau en lamellé-collé de 4 cm sur piètement à ceinture. Accueille huit convives avec 62 cm de hauteur libre sous ceinture.',
    dimensions: dims(200, 95, 75),
    priceEUR: 1780,
    leadTimeWeeks: 7,
    highlights: ['8 couverts', '62 cm sous ceinture', 'Bois massif huilé'],
    finishes: [
      finish('noyer', 'Noyer huilé', { plateau: walnut, pieds: walnut }),
      finish('chene', 'Chêne clair', { plateau: oak, pieds: oak }),
      finish('marbre-noir', 'Marbre blanc · métal noir', { plateau: marble, pieds: blackMetal }),
    ],
    build: (materials) => buildDiningTable('table-banquet', materials),
  },
  {
    id: 'bibliotheque-trame' as ProductId,
    reference: 'LS-TRA-160',
    name: 'Trame',
    kind: 'Bibliothèque modulaire',
    manufacturerId: 'linea-systeme',
    category: 'rangements',
    tagline: 'Trois travées au rythme décalé, portes basses.',
    description:
      'Système de panneaux de 20 mm assemblés sans quincaillerie apparente. Les tablettes à hauteurs décalées dessinent une façade vivante ; deux portes dissimulent le rangement bas.',
    dimensions: dims(160, 34, 200),
    priceEUR: 1390,
    leadTimeWeeks: 4,
    highlights: ['12 tablettes', 'Charge 25 kg par tablette', 'Fixation murale fournie'],
    finishes: [
      finish('chene-argile', 'Chêne · fond argile', { caisse: oak, fond: lacquer('#b8a999'), portes: oak }),
      finish('noyer-noir', 'Noyer · portes noires', { caisse: walnut, fond: walnut, portes: lacquer('#26272a') }),
      finish('blanc-chene', 'Laque blanche · portes chêne', {
        caisse: lacquer('#f2f0ec'),
        fond: lacquer('#e4e0d8'),
        portes: oak,
      }),
    ],
    build: (materials) => buildBookshelf('bibliotheque-trame', materials),
  },
  {
    id: 'armoire-havre' as ProductId,
    reference: 'MS-HAV-150',
    name: 'Havre',
    kind: 'Armoire 3 portes',
    manufacturerId: 'maison-severin',
    category: 'rangements',
    tagline: 'Grande capacité, façade sobre, poignées fines.',
    description:
      'Armoire de chambre à trois portes battantes sur socle en retrait. Intérieur aménagé : penderie double hauteur et quatre tablettes réglables.',
    dimensions: dims(150, 60, 210),
    priceEUR: 1650,
    leadTimeWeeks: 6,
    highlights: ['Penderie + 4 tablettes', 'Charnières à frein', 'Socle en retrait'],
    finishes: [
      finish('sauge', 'Laque sauge · poignées noires', {
        portes: lacquer('#a9b39d'),
        caisse: lacquer('#a9b39d'),
        poignees: blackMetal,
        socle: blackMetal,
      }),
      finish('chene', 'Chêne · poignées acier', { portes: oak, caisse: oak, poignees: steel, socle: blackMetal }),
      finish('blanc', 'Laque blanche · poignées acier', {
        portes: lacquer('#f2f0ec'),
        caisse: lacquer('#f2f0ec'),
        poignees: steel,
        socle: lacquer('#d9d5cd'),
      }),
      finish('noyer', 'Noyer · poignées noires', { portes: walnut, caisse: walnut, poignees: blackMetal, socle: blackMetal }),
    ],
    build: (materials) => buildWardrobe('armoire-havre', materials),
  },
  {
    id: 'buffet-rive' as ProductId,
    reference: 'MS-RIV-160',
    name: 'Rive',
    kind: 'Buffet 4 portes',
    manufacturerId: 'maison-severin',
    category: 'rangements',
    tagline: 'Un buffet bas sur pieds fuselés.',
    description:
      'Quatre portes à ouverture par pression, sans poignée. Deux niveaux de rangement intérieurs sur toute la longueur.',
    dimensions: dims(160, 45, 80),
    priceEUR: 1120,
    leadTimeWeeks: 5,
    highlights: ['Ouverture push', '2 niveaux intérieurs', 'Pieds en bois massif'],
    finishes: [
      finish('noyer', 'Noyer', { portes: walnut, caisse: walnut, pieds: walnut }),
      finish('terracotta-chene', 'Laque terracotta · chêne', { portes: lacquer('#b96f52'), caisse: oak, pieds: oak }),
      finish('nuit-chene', 'Laque bleu nuit · chêne', { portes: lacquer('#2f3e52'), caisse: oak, pieds: oak }),
    ],
    build: (materials) => buildSideboard('buffet-rive', materials),
  },
  {
    id: 'bureau-studio-140' as ProductId,
    reference: 'LS-STU-140',
    name: 'Studio 140',
    kind: 'Bureau avec caisson',
    manufacturerId: 'linea-systeme',
    category: 'bureau',
    tagline: 'Un vrai poste de travail pour la maison.',
    description:
      'Plateau de 140 × 70 cm sur piètement en tube d’acier 40 mm. Caisson suspendu à tiroir et goulotte passe-câbles intégrée sous le plateau.',
    dimensions: dims(140, 70, 75),
    priceEUR: 780,
    leadTimeWeeks: 3,
    highlights: ['Passage de jambes 84 cm', 'Goulotte passe-câbles', 'Tiroir à fermeture douce'],
    finishes: [
      finish('chene-noir', 'Chêne · métal noir', { plateau: oak, structure: blackMetal, caisson: lacquer('#26272a') }),
      finish('noyer-acier', 'Noyer · acier brossé', { plateau: walnut, structure: steel, caisson: walnut }),
      finish('blanc-noir', 'Laque blanche · métal noir', {
        plateau: lacquer('#f2f0ec'),
        structure: blackMetal,
        caisson: lacquer('#f2f0ec'),
      }),
    ],
    build: (materials) => buildDesk('bureau-studio-140', materials),
  },
  {
    id: 'ilot-monolithe' as ProductId,
    reference: 'CF-MON-180',
    name: 'Monolithe',
    kind: 'Îlot de cuisine',
    manufacturerId: 'cucina-forma',
    category: 'cuisine',
    tagline: 'Plan en cascade et neuf tiroirs sans poignée.',
    description:
      'Le plan de travail de 4 cm retombe en jambages sur les deux côtés. Côté cuisine, neuf tiroirs à gorge ; côté séjour, 12 cm de débord pour deux tabourets.',
    dimensions: dims(180, 90, 92),
    priceEUR: 5400,
    leadTimeWeeks: 10,
    highlights: ['Plan en cascade 4 cm', '9 tiroirs à sortie totale', 'Débord snack 12 cm'],
    finishes: [
      finish('marbre-noyer', 'Marbre blanc · noyer', { plan: marble, facades: walnut, socle: blackMetal }),
      finish('beton-chene', 'Béton ciré · chêne', { plan: concrete, facades: oak, socle: blackMetal }),
      finish('marbre-anthracite', 'Marbre blanc · laque anthracite', {
        plan: marble,
        facades: lacquer('#3a3d40'),
        socle: blackMetal,
      }),
    ],
    build: (materials) => buildKitchenIsland('ilot-monolithe', materials),
  },
  {
    id: 'meuble-tv-horizon' as ProductId,
    reference: 'AB-HOR-180',
    name: 'Horizon',
    kind: 'Meuble TV',
    manufacturerId: 'atelier-brume',
    category: 'multimedia',
    tagline: 'Façades à tasseaux et niche centrale ouverte.',
    description:
      'Deux portes à tasseaux verticaux laissent passer le signal des télécommandes. La niche centrale ventilée accueille box et console ; sorties de câbles à l’arrière.',
    dimensions: dims(180, 42, 48),
    priceEUR: 980,
    leadTimeWeeks: 4,
    highlights: ['Pour écrans jusqu’à 75″', 'Niche ventilée', 'Passe-câbles arrière'],
    finishes: [
      finish('chene', 'Chêne · pieds noirs', { caisse: oak, facades: oak, pieds: blackMetal }),
      finish('noyer', 'Noyer · pieds acier', { caisse: walnut, facades: walnut, pieds: steel }),
      finish('noir-chene', 'Laque noire · tasseaux chêne', { caisse: lacquer('#26272a'), facades: oak, pieds: blackMetal }),
    ],
    build: (materials) => buildTvUnit('meuble-tv-horizon', materials),
  },
];

const PRODUCTS_BY_ID = new Map<string, Product>(PRODUCTS.map((product) => [product.id, product]));

export function findProduct(id: string | undefined): Product | undefined {
  return id === undefined ? undefined : PRODUCTS_BY_ID.get(id);
}

export function findFinish(product: Product, finishId: string | null | undefined): Finish {
  return product.finishes.find((finish) => finish.id === finishId) ?? product.finishes[0];
}
