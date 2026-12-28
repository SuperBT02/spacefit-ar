import { describe, expect, it } from 'vitest';
import { computeBounds } from '@spacefit/core/geometry';
import { isSceneDocument } from '@spacefit/core/scene';
import { computeCutList } from '@spacefit/core/cutlist';
import { bookcaseShelfTops, defaultValues, findModel, normalizeValues, PARAMETRIC_MODELS, readConfiguration, tableSeats, writeConfiguration } from './models';

/** Jeux de réglages : défaut, minimum, maximum et quelques valeurs intermédiaires. */
function samples(model: (typeof PARAMETRIC_MODELS)[number]) {
  const defaults = defaultValues(model);
  const corner = (pick: 'min' | 'max') => normalizeValues(model, Object.fromEntries(model.params.map((param) => [param.key, param.kind === 'toggle' ? 1 : pick === 'min' ? -1e6 : 1e6])));
  return [
    defaults,
    corner('min'),
    corner('max'),
    normalizeValues(model, { l: 133, h: 97, p: 41, t: 2, s: 2, portes: 0 }),
    normalizeValues(model, { l: 221, h: 77, p: 52, t: 5, s: 3, portes: 1, e: 5.5 }),
  ];
}

describe.each(PARAMETRIC_MODELS.map((model) => [model.kind, model] as const))('modèle réglable — %s', (_kind, model) => {
  it.each(samples(model).map((values) => [JSON.stringify(values), values] as const))('a le hors-tout exact demandé pour %s', (_label, values) => {
    const doc = model.build(values, model.finishes[0].materials);
    const bounds = computeBounds(doc);
    const expected = model.dimensions(values);
    expect(isSceneDocument(doc)).toBe(true);
    expect(bounds.size.width).toBeCloseTo(expected.width, 4);
    expect(bounds.size.depth).toBeCloseTo(expected.depth, 4);
    expect(bounds.size.height).toBeCloseTo(expected.height, 4);
    // Posé au sol, centré : prêt pour l'AR sans retouche.
    expect(bounds.min[1]).toBeCloseTo(0, 6);
    expect(bounds.center[0]).toBeCloseTo(0, 6);
    expect(bounds.center[2]).toBeCloseTo(0, 6);
  });

  it('fournit toutes les matières de chaque finition', () => {
    const doc = model.build(defaultValues(model), model.finishes[0].materials);
    for (const finish of model.finishes) expect(Object.keys(finish.materials).sort()).toEqual(Object.keys(doc.materials).sort());
  });

  it('ramène des valeurs hors bornes dans le domaine du modèle', () => {
    const values = normalizeValues(model, Object.fromEntries(model.params.map((param) => [param.key, 1e6])));
    for (const param of model.params) {
      const range = model.range(param.key, values);
      expect(values[param.key]).toBeGreaterThanOrEqual(range.min);
      expect(values[param.key]).toBeLessThanOrEqual(range.max);
    }
    expect(normalizeValues(model, { l: Number.NaN })).toEqual(defaultValues(model));
  });

  it('se retrouve à l’identique après un passage par l’adresse', () => {
    const values = normalizeValues(model, { l: 187, h: 96, t: 3 });
    const finish = model.finishes.at(-1) ?? model.finishes[0];
    const restored = readConfiguration(model, new URLSearchParams(writeConfiguration(model, values, finish)));
    expect(restored.values).toEqual(values);
    expect(restored.finish.id).toBe(finish.id);
  });

  it('donne un prix qui augmente avec la taille', () => {
    const small = normalizeValues(model, Object.fromEntries(model.params.map((param) => [param.key, -1e6])));
    const large = normalizeValues(model, Object.fromEntries(model.params.map((param) => [param.key, 1e6])));
    expect(model.price(large)).toBeGreaterThan(model.price(small));
    expect(model.price(small)).toBeGreaterThan(0);
  });
});

describe('bibliothèque réglable — règles de fabrication', () => {
  const model = findModel('bibliotheque')!;

  it('impose assez de travées pour qu’aucune tablette ne dépasse 90 cm', () => {
    const values = normalizeValues(model, { l: 240, t: 1 });
    expect(values.t).toBe(3);
    expect((240 - 4 - (values.t! - 1) * 2) / values.t!).toBeLessThanOrEqual(90);
  });

  it('limite le nombre de tablettes à la hauteur disponible', () => {
    const values = normalizeValues(model, { h: 80, s: 8, portes: 0 });
    const tops = bookcaseShelfTops(values);
    const levels = [10, ...tops.map((top) => top), 80 - 2];
    for (let i = 1; i < levels.length; i += 1) expect(levels[i]! - levels[i - 1]! - 2).toBeGreaterThanOrEqual(20 - 2 - 1e-9);
  });

  it('répartit les tablettes à intervalles égaux', () => {
    const tops = bookcaseShelfTops(normalizeValues(model, { h: 200, s: 4, portes: 0 }));
    const gaps = tops.slice(1).map((top, i) => top - tops[i]!);
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0]!, 6);
  });

  it('garde une hauteur suffisante pour le rangement fermé', () => {
    expect(normalizeValues(model, { h: 60, portes: 1 }).h).toBe(80);
    expect(normalizeValues(model, { h: 80, portes: 1 }).portes).toBe(1);
  });

  it('produit une fiche de débit cohérente avec les réglages', () => {
    const values = normalizeValues(model, { l: 160, h: 200, t: 3, s: 4, portes: 1 });
    const list = computeCutList(model.build(values, model.finishes[0].materials));
    const shelves = list.parts.find((part) => part.name === 'Tablette');
    expect(shelves?.quantity).toBe(12);
    expect(list.parts.find((part) => part.name === 'Porte')?.quantity).toBe(3);
  });
});

describe('table réglable', () => {
  it('estime le nombre de convives', () => {
    expect(tableSeats({ l: 200, p: 95 })).toBe(8);
    expect(tableSeats({ l: 140, p: 80 })).toBe(4);
  });
});
