import { cm } from '@spacefit/core/units';
import { findProduct } from '@/features/catalog/data/products';
import type { Finish } from '@/features/catalog/data/types';
import { FurnitureBuilder, splitSpan } from '@/features/catalog/models/parts';
import type { ParamDef, ParamRange, ParamValues, ParametricModel } from './types';

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const fmt = (value: number): string => numberFormat.format(value);
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

/** Les finitions d'un modèle réglable sont celles du meuble du catalogue dont il dérive. */
function finishesOf(productId: string): readonly [Finish, ...Finish[]] {
  const product = findProduct(productId);
  if (!product) throw new Error(`Produit de référence introuvable : ${productId}`);
  return product.finishes;
}

const staticRange = (params: readonly ParamDef[], key: string): ParamRange => {
  const def = params.find((param) => param.key === key);
  if (!def) return { min: 0, max: 0 };
  return def.kind === 'toggle' ? { min: 0, max: 1 } : { min: def.min, max: def.max };
};

/* ── Bibliothèque ─────────────────────────────────────────────────────────────────────── */

/** Épaisseur des panneaux (cm). */
const T = 2;
/** Socle (cm) : la première tablette repose dessus. */
const PLINTH = 8;
/** Portée maximale d'une tablette de 2 cm avant qu'elle ne fléchisse sous les livres. */
const MAX_BAY = 90;
const MIN_BAY = 25;
/** Hauteur libre minimale entre deux niveaux : un livre de poche debout. */
const MIN_CLEAR = 20;
/** Dessus de la tablette qui ferme le rangement bas, quand il y a des portes. */
const DOOR_SHELF_TOP = 46;

const BOOKCASE_PARAMS: readonly ParamDef[] = [
  { key: 'l', kind: 'length', label: 'Largeur', min: 60, max: 240, step: 1, default: 160 },
  { key: 'h', kind: 'length', label: 'Hauteur', min: 80, max: 240, step: 1, default: 200 },
  { key: 'p', kind: 'length', label: 'Profondeur', min: 24, max: 45, step: 1, default: 34 },
  { key: 't', kind: 'count', label: 'Travées', min: 1, max: 8, default: 3 },
  { key: 's', kind: 'count', label: 'Tablettes par travée', min: 1, max: 8, default: 4 },
  { key: 'portes', kind: 'toggle', label: 'Portes basses', hint: 'Un rangement fermé de 36 cm de haut au pied de chaque travée', default: true },
];

function bookcaseRange(key: string, values: ParamValues): ParamRange {
  const inner = (values.l ?? 160) - 2 * T;
  if (key === 't') {
    // n travées : (inner − (n − 1)·T) / n doit rester entre MIN_BAY et MAX_BAY.
    const min = Math.max(1, Math.ceil((inner + T) / (MAX_BAY + T)));
    const max = Math.max(min, Math.floor((inner + T) / (MIN_BAY + T)));
    return { min, max: Math.min(8, max) };
  }
  if (key === 's') {
    const doors = (values.portes ?? 0) === 1;
    const clear = (values.h ?? 200) - T - (PLINTH + T);
    // n tablettes → n + 1 niveaux d'au moins MIN_CLEAR.
    const max = Math.floor((clear + T) / (MIN_CLEAR + T)) - 1;
    return { min: doors ? 1 : 0, max: clamp(max, doors ? 1 : 0, 8) };
  }
  if (key === 'portes') return { min: 0, max: (values.h ?? 200) >= DOOR_SHELF_TOP + T + MIN_CLEAR ? 1 : 0 };
  return staticRange(BOOKCASE_PARAMS, key);
}

/** Hauteur (cm) du dessus de chaque tablette d'une travée, de bas en haut. */
export function bookcaseShelfTops(values: ParamValues): number[] {
  const height = values.h ?? 200;
  const count = values.s ?? 4;
  const doors = (values.portes ?? 0) === 1;
  const top = height - T;
  if (count <= 0) return [];
  if (doors) {
    // La première tablette ferme le rangement bas ; les autres se répartissent au-dessus.
    const above = count - 1;
    const clear = (top - DOOR_SHELF_TOP - above * T) / (above + 1);
    return [DOOR_SHELF_TOP, ...Array.from({ length: above }, (_, i) => DOOR_SHELF_TOP + (i + 1) * (clear + T))];
  }
  const base = PLINTH + T;
  const clear = (top - base - count * T) / (count + 1);
  return Array.from({ length: count }, (_, i) => base + (i + 1) * clear + (i + 1) * T);
}

const bookcase: ParametricModel = {
  id: 'bibliotheque',
  name: 'Trame',
  kind: 'Bibliothèque sur-mesure',
  maker: 'Linéa Système',
  tagline: 'La bibliothèque Trame, à vos cotes exactes : au centimètre près, du sol au plafond.',
  params: BOOKCASE_PARAMS,
  finishes: finishesOf('bibliotheque-trame'),
  range: bookcaseRange,
  rules: [
    'Les panneaux font 2 cm. Chaque travée doit faire entre 25 et 90 cm de large : le nombre de travées possible dépend donc de la largeur.',
    'Il faut au moins 20 cm libres entre deux niveaux : le nombre de tablettes possible dépend de la hauteur.',
    'Avec les portes basses, il faut au moins 1 tablette par travée.',
  ],
  dimensions: (values) => ({ width: cm(values.l ?? 160), depth: cm(values.p ?? 34), height: cm(values.h ?? 200) }),
  describe: (values) => {
    const bays = values.t ?? 3;
    const bayWidth = ((values.l ?? 160) - 2 * T - (bays - 1) * T) / bays;
    const tops = bookcaseShelfTops(values);
    const levels = tops.length + 1;
    const lines = [`${bays} ${bays > 1 ? 'travées' : 'travée'} de ${fmt(bayWidth)} cm de large, ${levels} niveaux par travée.`];
    const minBays = bookcaseRange('t', values).min;
    if (minBays > 1 && bays === minBays) lines.push(`Une tablette de 2 cm ne dépasse pas ${MAX_BAY} cm de portée : à cette largeur, il faut au moins ${minBays} travées.`);
    return lines;
  },
  price: (values) => {
    const width = (values.l ?? 160) / 100;
    const height = (values.h ?? 200) / 100;
    const depth = (values.p ?? 34) / 100;
    const bays = values.t ?? 3;
    const shelves = bays * (values.s ?? 4);
    const doors = (values.portes ?? 0) === 1 ? bays : 0;
    const panels = 2 * height * depth + 2 * width * depth + width * height * 0.35 + (bays - 1) * height * depth + shelves * (width / bays) * depth;
    return roundTo(140 + panels * 165 + doors * 68, 10);
  },
  build: (values, materials) => {
    const width = values.l ?? 160;
    const height = values.h ?? 200;
    const depth = values.p ?? 34;
    const bayCount = values.t ?? 3;
    const doors = (values.portes ?? 0) === 1;
    const x0 = -width / 2;
    const x1 = width / 2;
    const z0 = -depth / 2;
    const z1 = depth / 2;
    const f = new FurnitureBuilder('modele-bibliotheque', 'Bibliothèque Trame sur-mesure', materials);
    const bays = splitSpan([x0 + T, x1 - T], bayCount, T);
    const tops = bookcaseShelfTops(values);

    f.group('Caisse', () => {
      f.block('Côté gauche', 'caisse', [x0, x0 + T], [0, height], [z0, z1]);
      f.block('Côté droit', 'caisse', [x1 - T, x1], [0, height], [z0, z1]);
      f.block('Dessus', 'caisse', [x0 + T, x1 - T], [height - T, height], [z0, z1]);
      f.block('Socle', 'caisse', [x0 + T, x1 - T], [0, PLINTH], [z0, z1 - 2]);
      f.block('Fond de caisse', 'caisse', [x0 + T, x1 - T], [PLINTH, PLINTH + T], [z0 + 1, z1]);
      bays.slice(0, -1).forEach((bay, i) => {
        f.block(`Montant ${i + 1}`, 'caisse', [bay[1], bay[1] + T], [PLINTH + T, height - T], [z0 + 1, z1]);
      });
      f.block('Panneau arrière', 'fond', [x0 + T, x1 - T], [PLINTH, height - T], [z0, z0 + 1]);
    });

    if (tops.length > 0) {
      f.group('Tablettes', () => {
        bays.forEach((bay, column) => {
          tops.forEach((top, row) => {
            f.block(`Tablette ${column + 1}.${row + 1}`, 'caisse', bay, [top - T, top], [z0 + 1, z1 - 1]);
          });
        });
      });
    }

    if (doors) {
      f.group('Portes basses', () => {
        bays.forEach((bay, column) => {
          f.block(`Porte ${column + 1}`, 'portes', [bay[0] + 0.2, bay[1] - 0.2], [PLINTH + T + 0.3, DOOR_SHELF_TOP - T - 0.2], [z1 - 1.8, z1]);
        });
      });
    }
    return f.build();
  },
};

/* ── Buffet ───────────────────────────────────────────────────────────────────────────── */

const PANEL = 1.9;
const LEG_HEIGHT = 18;
const MAX_DOOR = 62;
const MIN_DOOR = 30;

const SIDEBOARD_PARAMS: readonly ParamDef[] = [
  { key: 'l', kind: 'length', label: 'Largeur', min: 80, max: 240, step: 1, default: 160 },
  { key: 'h', kind: 'length', label: 'Hauteur', min: 60, max: 110, step: 1, default: 80 },
  { key: 'p', kind: 'length', label: 'Profondeur', min: 35, max: 55, step: 1, default: 45 },
  { key: 't', kind: 'count', label: 'Portes', min: 2, max: 8, default: 4 },
  { key: 's', kind: 'count', label: 'Tablettes intérieures', min: 0, max: 3, default: 1 },
];

function sideboardRange(key: string, values: ParamValues): ParamRange {
  if (key === 't') {
    const inner = (values.l ?? 160) - 4;
    const min = Math.max(2, Math.ceil(inner / MAX_DOOR));
    return { min, max: clamp(Math.floor(inner / MIN_DOOR), min, 8) };
  }
  if (key === 's') {
    const clear = (values.h ?? 80) - LEG_HEIGHT - 2 * PANEL;
    return { min: 0, max: clamp(Math.floor((clear + PANEL) / (18 + PANEL)) - 1, 0, 3) };
  }
  return staticRange(SIDEBOARD_PARAMS, key);
}

const sideboard: ParametricModel = {
  id: 'buffet',
  name: 'Rive',
  kind: 'Buffet sur-mesure',
  maker: 'Maison Séverin',
  tagline: 'Le buffet Rive ajusté à votre mur : sous une fenêtre, dans une alcôve, le long d’un couloir.',
  params: SIDEBOARD_PARAMS,
  finishes: finishesOf('buffet-rive'),
  range: sideboardRange,
  rules: [
    'Chaque porte doit faire entre 30 et 62 cm de large : le nombre de portes possible dépend de la largeur.',
    'Le nombre de tablettes intérieures possible dépend de la hauteur (pieds de 18 cm, environ 20 cm par niveau).',
  ],
  dimensions: (values) => ({ width: cm(values.l ?? 160), depth: cm(values.p ?? 45), height: cm(values.h ?? 80) }),
  describe: (values) => {
    const doors = values.t ?? 4;
    const doorWidth = ((values.l ?? 160) - 4 - (doors - 1) * 0.4) / doors;
    const body = (values.h ?? 80) - LEG_HEIGHT;
    return [`${doors} portes de ${fmt(doorWidth)} cm, caisse de ${fmt(body)} cm de haut sur pieds de ${LEG_HEIGHT} cm.`];
  },
  price: (values) => {
    const width = (values.l ?? 160) / 100;
    const body = ((values.h ?? 80) - LEG_HEIGHT) / 100;
    const depth = (values.p ?? 45) / 100;
    const panels = 2 * width * depth + 2 * body * depth + width * body * 1.4 + (values.s ?? 1) * width * depth;
    return roundTo(190 + panels * 175 + (values.t ?? 4) * 42, 10);
  },
  build: (values, materials) => {
    const width = values.l ?? 160;
    const height = values.h ?? 80;
    const depth = values.p ?? 45;
    const doorCount = values.t ?? 4;
    const shelfCount = values.s ?? 1;
    const x0 = -width / 2;
    const x1 = width / 2;
    const z0 = -depth / 2;
    const z1 = depth / 2;
    /** Avant de la caisse : les portes (2 cm) viennent en applique devant. */
    const front = z1 - 2;
    const f = new FurnitureBuilder('modele-buffet', 'Buffet Rive sur-mesure', materials);

    f.group('Piètement', () => {
      const inset = 8;
      const legZ = Math.min(depth / 2 - 7.5, 15);
      for (const [i, [x, z]] of ([[x0 + inset, legZ], [x1 - inset, legZ], [x0 + inset, -legZ], [x1 - inset, -legZ]] as const).entries()) {
        f.leg(`Pied ${i + 1}`, 'pieds', x, z, [0, LEG_HEIGHT], 1.3, 2.2);
      }
      // Au-delà de 1,80 m, deux pieds centraux reprennent la charge.
      if (width > 180) {
        f.leg('Pied 5', 'pieds', 0, legZ, [0, LEG_HEIGHT], 1.3, 2.2);
        f.leg('Pied 6', 'pieds', 0, -legZ, [0, LEG_HEIGHT], 1.3, 2.2);
      }
    });

    // Une cloison toutes les deux portes : chaque compartiment s'ouvre par une paire de portes.
    const compartments = Math.max(1, Math.round(doorCount / 2));
    const cells = splitSpan([x0 + PANEL, x1 - PANEL], compartments, PANEL);
    f.group('Caisse', () => {
      f.block('Dessus', 'caisse', [x0, x1], [height - PANEL, height], [z0, front], 0.3);
      f.block('Dessous', 'caisse', [x0, x1], [LEG_HEIGHT, LEG_HEIGHT + PANEL], [z0, front], 0.3);
      f.block('Côté gauche', 'caisse', [x0, x0 + PANEL], [LEG_HEIGHT + PANEL, height - PANEL], [z0, front]);
      f.block('Côté droit', 'caisse', [x1 - PANEL, x1], [LEG_HEIGHT + PANEL, height - PANEL], [z0, front]);
      f.block('Panneau arrière', 'caisse', [x0 + PANEL, x1 - PANEL], [LEG_HEIGHT + PANEL, height - PANEL], [z0, z0 + 0.8]);
      cells.slice(0, -1).forEach((cell, i) => {
        f.block(`Cloison ${i + 1}`, 'caisse', [cell[1], cell[1] + PANEL], [LEG_HEIGHT + PANEL, height - PANEL], [z0 + 0.8, front - 0.5]);
      });
    });

    if (shelfCount > 0) {
      f.group('Tablettes', () => {
        const levels = splitSpan([LEG_HEIGHT + PANEL, height - PANEL], shelfCount + 1, PANEL);
        cells.forEach((cell, column) => {
          levels.slice(0, -1).forEach((level, row) => {
            f.block(`Tablette ${column + 1}.${row + 1}`, 'caisse', cell, [level[1], level[1] + PANEL], [z0 + 0.8, front - 2]);
          });
        });
      });
    }

    f.group('Portes', () => {
      splitSpan([x0 + 2, x1 - 2], doorCount, 0.4).forEach((x, i) => {
        f.block(`Porte ${i + 1}`, 'portes', x, [LEG_HEIGHT + 2, height - 2], [front, z1], 0.3);
      });
    });
    return f.build();
  },
};

/* ── Table ────────────────────────────────────────────────────────────────────────────── */

const TABLE_PARAMS: readonly ParamDef[] = [
  { key: 'l', kind: 'length', label: 'Longueur', min: 120, max: 280, step: 1, default: 200 },
  { key: 'p', kind: 'length', label: 'Largeur du plateau', min: 70, max: 120, step: 1, default: 95 },
  { key: 'h', kind: 'length', label: 'Hauteur', min: 70, max: 78, step: 0.5, default: 75 },
  { key: 'e', kind: 'length', label: 'Épaisseur du plateau', min: 3, max: 6, step: 0.5, default: 4 },
];

/** Nombre de convives : 60 cm par personne sur les longueurs, une place en bout si la table est assez large. */
export function tableSeats(values: ParamValues): number {
  const length = values.l ?? 200;
  const width = values.p ?? 95;
  const perSide = Math.floor((length - 16) / 60);
  return perSide * 2 + (width >= 85 ? 2 : 0);
}

const table: ParametricModel = {
  id: 'table',
  name: 'Banquet',
  kind: 'Table sur-mesure',
  maker: 'Maison Séverin',
  tagline: 'La table Banquet à la longueur de votre salle à manger, de quatre à dix convives.',
  params: TABLE_PARAMS,
  finishes: finishesOf('table-banquet'),
  range: (key) => staticRange(TABLE_PARAMS, key),
  rules: ['Compter 60 cm par convive sur chaque longueur, et une place à chaque bout si le plateau fait au moins 85 cm de large.'],
  dimensions: (values) => ({ width: cm(values.l ?? 200), depth: cm(values.p ?? 95), height: cm(values.h ?? 75) }),
  describe: (values) => {
    const lines = [`${tableSeats(values)} convives à l’aise, ${fmt((values.h ?? 75) - (values.e ?? 4) - 9)} cm de hauteur libre sous la ceinture.`];
    if ((values.l ?? 200) > 220) lines.push('Au-delà de 2,20 m, une traverse centrale raidit le plateau.');
    return lines;
  },
  price: (values) => {
    const area = ((values.l ?? 200) / 100) * ((values.p ?? 95) / 100);
    return roundTo(420 + area * (values.e ?? 4) * 165, 10);
  },
  build: (values, materials) => {
    const length = values.l ?? 200;
    const width = values.p ?? 95;
    const height = values.h ?? 75;
    const top = values.e ?? 4;
    const x1 = length / 2;
    const z1 = width / 2;
    const under = height - top;
    const leg = 7;
    /** Retrait des pieds par rapport au bord du plateau. */
    const inset = 5.5;
    const legX = x1 - inset - leg / 2;
    const legZ = z1 - inset - leg / 2;
    const f = new FurnitureBuilder('modele-table', 'Table Banquet sur-mesure', materials);

    f.block('Plateau', 'plateau', [-x1, x1], [under, height], [-z1, z1], 0.8);
    f.group('Piètement', () => {
      for (const [i, [x, z]] of ([[-legX, legZ], [legX, legZ], [-legX, -legZ], [legX, -legZ]] as const).entries()) {
        f.block(`Pied ${i + 1}`, 'pieds', [x - leg / 2, x + leg / 2], [0, under], [z - leg / 2, z + leg / 2], 0.5);
      }
      const apronX = legX - leg / 2;
      const apronZ = legZ - leg / 2;
      f.block('Ceinture avant', 'pieds', [-apronX, apronX], [under - 9, under], [legZ - 1.25, legZ + 1.25]);
      f.block('Ceinture arrière', 'pieds', [-apronX, apronX], [under - 9, under], [-legZ - 1.25, -legZ + 1.25]);
      f.block('Ceinture gauche', 'pieds', [-legX - 1.25, -legX + 1.25], [under - 9, under], [-apronZ, apronZ]);
      f.block('Ceinture droite', 'pieds', [legX - 1.25, legX + 1.25], [under - 9, under], [-apronZ, apronZ]);
      if (length > 220) f.block('Traverse centrale', 'pieds', [-1.25, 1.25], [under - 9, under], [-legZ + 1.25, legZ - 1.25]);
    });
    return f.build();
  },
};

export const PARAMETRIC_MODELS: readonly ParametricModel[] = [bookcase, sideboard, table];

export function findModel(id: string | undefined | null): ParametricModel | undefined {
  return PARAMETRIC_MODELS.find((model) => model.id === id);
}

/** Meuble du catalogue → sa version réglable, quand elle existe. */
const MODEL_OF_PRODUCT: Readonly<Record<string, string>> = {
  'bibliotheque-trame': 'bibliotheque',
  'buffet-rive': 'buffet',
  'table-banquet': 'table',
};

export function findModelForProduct(productId: string): ParametricModel | undefined {
  return findModel(MODEL_OF_PRODUCT[productId]);
}

/** Valeurs par défaut d'un modèle. */
export function defaultValues(model: ParametricModel): ParamValues {
  return Object.fromEntries(model.params.map((param) => [param.key, param.kind === 'toggle' ? (param.default ? 1 : 0) : param.default]));
}

/**
 * Ramène des valeurs quelconques (adresse saisie à la main, lien ancien) dans le domaine du
 * modèle : bornes, pas, puis règles croisées — dans l'ordre des réglages, car les derniers
 * (travées, tablettes) dépendent des premiers (largeur, hauteur).
 */
export function normalizeValues(model: ParametricModel, input: Readonly<Record<string, number | undefined>>): ParamValues {
  const values: Record<string, number> = { ...defaultValues(model) };
  for (const param of model.params) {
    const raw = input[param.key];
    const current = raw !== undefined && Number.isFinite(raw) ? raw : (values[param.key] ?? 0);
    const range = model.range(param.key, values);
    if (param.kind === 'length') values[param.key] = clamp(Math.round(roundTo(current, param.step) * 100) / 100, range.min, range.max);
    else if (param.kind === 'count') values[param.key] = clamp(Math.round(current), range.min, range.max);
    else values[param.key] = clamp(current >= 0.5 ? 1 : 0, range.min, range.max);
  }
  // Second passage : une bascule (portes) peut resserrer les bornes d'un réglage situé avant elle.
  for (const param of model.params) {
    const range = model.range(param.key, values);
    values[param.key] = clamp(values[param.key] ?? 0, range.min, range.max);
  }
  return values;
}

/* ── Adresse ──────────────────────────────────────────────────────────────────────────── */

/** Lit les réglages et la finition d'une adresse (`?l=160&h=200&finition=…`). */
export function readConfiguration(model: ParametricModel, params: URLSearchParams): { values: ParamValues; finish: Finish } {
  const input: Record<string, number | undefined> = {};
  for (const param of model.params) {
    const raw = params.get(param.key);
    if (raw !== null && raw !== '') input[param.key] = Number(raw.replace(',', '.'));
  }
  const finishId = params.get('finition');
  return {
    values: normalizeValues(model, input),
    finish: model.finishes.find((finish) => finish.id === finishId) ?? model.finishes[0],
  };
}

/** Écrit les réglages dans une chaîne de requête stable (mêmes réglages = même adresse). */
export function writeConfiguration(model: ParametricModel, values: ParamValues, finish: Finish): string {
  const query = new URLSearchParams();
  for (const param of model.params) query.set(param.key, String(values[param.key] ?? 0));
  query.set('finition', finish.id);
  return query.toString();
}
