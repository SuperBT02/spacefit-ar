import { describe, expect, it } from 'vitest';
import { applyEditPlan, type AssetSubject, type EditPlan, type EditPlanOperation, type ParametricSubject } from './index';

/** Étagère d'essai : la largeur borne le nombre de travées (90 cm au plus par travée). */
const shelf = (values: Record<string, number> = {}): ParametricSubject => ({
  kind: 'parametric',
  params: [
    { key: 'l', label: 'Largeur', kind: 'length', step: 1 },
    { key: 'h', label: 'Hauteur', kind: 'length', step: 0.5 },
    { key: 't', label: 'Travées', kind: 'count' },
    { key: 'portes', label: 'Portes', kind: 'toggle' },
  ],
  finishIds: ['chene', 'noyer'],
  range: (key, current) => {
    if (key === 'l') return { min: 60, max: 240 };
    if (key === 'h') return { min: 70, max: 240 };
    if (key === 't') return { min: Math.ceil((current.l ?? 0) / 90), max: 8 };
    return { min: 0, max: 1 };
  },
  values: { l: 160, h: 200, t: 2, portes: 1, ...values },
  finishId: 'chene',
});

const apply = (...operations: EditPlanOperation[]): EditPlan => ({ outcome: 'apply', operations, message: '' });
const set = (key: string, value: number, unit: 'mm' | 'cm' | 'm' | 'count' | 'bool', mode: 'absolute' | 'relative' = 'absolute'): EditPlanOperation => ({ op: 'set_param', key, mode, value, unit });

describe('applyEditPlan, meuble réglable (EF-30)', () => {
  it('applique une cote dans son unité, sans bruit de flottant', () => {
    const result = applyEditPlan(shelf(), apply(set('l', 1.8, 'm'), set('h', 2100, 'mm')));
    expect(result).toMatchObject({ status: 'applied', values: { l: 180, h: 210, t: 2 }, changedKeys: ['l', 'h'] });
  });

  it('calcule lui-même un écart relatif', () => {
    expect(applyEditPlan(shelf(), apply(set('l', -300, 'mm', 'relative')))).toMatchObject({ status: 'applied', values: { l: 130 } });
    expect(applyEditPlan(shelf(), apply(set('t', 1, 'count', 'relative')))).toMatchObject({ status: 'applied', values: { t: 3 } });
  });

  it('accepte un demi-centimètre quand le pas le permet', () => {
    expect(applyEditPlan(shelf(), apply(set('h', 76.5, 'cm')))).toMatchObject({ status: 'applied', values: { h: 76.5 } });
  });

  it("n'arrondit jamais au pas : 1825 mm est rejeté", () => {
    const result = applyEditPlan(shelf(), apply(set('l', 1825, 'mm')));
    expect(result).toEqual({ status: 'rejected', errors: [{ code: 'off_step', key: 'l', value: 182.5, step: 1 }] });
  });

  it('ne rabat jamais dans les bornes : 2,50 m est rejeté', () => {
    const result = applyEditPlan(shelf(), apply(set('h', 2.5, 'm')));
    expect(result).toEqual({ status: 'rejected', errors: [{ code: 'out_of_range', key: 'h', value: 250, min: 70, max: 240, touched: true }] });
  });

  it("rejette un plan qui rend impossible un réglage qu'il n'a pas touché", () => {
    const result = applyEditPlan(shelf(), apply(set('l', 240, 'cm')));
    expect(result).toEqual({ status: 'rejected', errors: [{ code: 'out_of_range', key: 't', value: 2, min: 3, max: 8, touched: false }] });
    expect(applyEditPlan(shelf(), apply(set('l', 240, 'cm'), set('t', 3, 'count')))).toMatchObject({ status: 'applied', values: { l: 240, t: 3 } });
  });

  it('rejette une unité qui ne convient pas au réglage', () => {
    expect(applyEditPlan(shelf(), apply(set('l', 3, 'count')))).toMatchObject({ status: 'rejected', errors: [{ code: 'wrong_unit', expected: 'length' }] });
    expect(applyEditPlan(shelf(), apply(set('t', 3, 'cm')))).toMatchObject({ status: 'rejected', errors: [{ code: 'wrong_unit', expected: 'count' }] });
    expect(applyEditPlan(shelf(), apply(set('t', 2.5, 'count')))).toMatchObject({ status: 'rejected', errors: [{ code: 'wrong_unit', expected: 'count' }] });
    expect(applyEditPlan(shelf(), apply(set('portes', 2, 'bool')))).toMatchObject({ status: 'rejected', errors: [{ code: 'wrong_unit', expected: 'toggle' }] });
    expect(applyEditPlan(shelf(), apply(set('portes', 1, 'bool', 'relative')))).toMatchObject({ status: 'rejected' });
  });

  it('rejette un réglage inconnu, changé deux fois, ou une valeur illisible', () => {
    expect(applyEditPlan(shelf(), apply(set('tiroirs', 1, 'count')))).toEqual({ status: 'rejected', errors: [{ code: 'unknown_param', key: 'tiroirs' }] });
    expect(applyEditPlan(shelf(), apply(set('l', 170, 'cm'), set('l', 180, 'cm')))).toMatchObject({ status: 'rejected', errors: [{ code: 'duplicate', target: 'l' }] });
    expect(applyEditPlan(shelf(), apply(set('l', Number.NaN, 'cm')))).toMatchObject({ status: 'rejected', errors: [{ code: 'unreadable_value' }] });
  });

  it('change la finition si elle existe', () => {
    expect(applyEditPlan(shelf(), apply({ op: 'set_finish', finish_id: 'noyer' }))).toMatchObject({ status: 'applied', finishId: 'noyer', changedKeys: [] });
    expect(applyEditPlan(shelf(), apply({ op: 'set_finish', finish_id: 'vert-sauge' }))).toEqual({ status: 'rejected', errors: [{ code: 'unknown_finish', finishId: 'vert-sauge' }] });
  });

  it("rejette tout le plan dès qu'une opération est fausse, et ne touche pas l'état reçu", () => {
    const subject = shelf();
    const result = applyEditPlan(subject, apply(set('l', 180, 'cm'), set('h', 2.5, 'm')));
    expect(result.status).toBe('rejected');
    expect(subject.values).toEqual({ l: 160, h: 200, t: 2, portes: 1 });
  });

  it("n'applique rien pour une question ou un refus (EF-32)", () => {
    expect(applyEditPlan(shelf(), { outcome: 'clarify', operations: [], message: '10 cm ou 10 mm ?' })).toEqual({ status: 'none', outcome: 'clarify' });
    expect(applyEditPlan(shelf(), { outcome: 'refuse', operations: [], message: '' })).toEqual({ status: 'none', outcome: 'refuse' });
    expect(applyEditPlan(shelf(), { outcome: 'clarify', operations: [set('l', 170, 'cm')], message: '' })).toMatchObject({ status: 'rejected', errors: [{ code: 'operations_with_answer' }] });
    expect(applyEditPlan(shelf(), apply())).toEqual({ status: 'rejected', errors: [{ code: 'apply_without_operation' }] });
  });
});

describe('applyEditPlan, fichier importé (EF-33)', () => {
  const asset: AssetSubject = { kind: 'asset', parts: ['caisson', 'portes'], materials: ['walnut', 'laque-noire'] };

  it('change la matière des pièces, dans la palette seulement', () => {
    const plan = apply({ op: 'set_part_material', part: 'caisson', material: 'walnut', finish: 'huile' }, { op: 'set_part_material', part: 'portes', material: 'laque-noire' });
    expect(applyEditPlan(asset, plan)).toEqual({
      status: 'materials',
      changes: [
        { part: 'caisson', material: 'walnut', finish: 'huile' },
        { part: 'portes', material: 'laque-noire' },
      ],
    });
    expect(applyEditPlan(asset, apply({ op: 'set_part_material', part: 'caisson', material: 'oak' }))).toEqual({
      status: 'rejected',
      errors: [{ code: 'material_not_allowed', part: 'caisson', material: 'oak' }],
    });
    expect(applyEditPlan(asset, apply({ op: 'set_part_material', part: 'pieds', material: 'walnut' }))).toMatchObject({ status: 'rejected', errors: [{ code: 'unknown_part' }] });
  });

  it('rejette tout plan qui touche une cote, même accompagné de matières valides', () => {
    const plan = apply({ op: 'set_part_material', part: 'caisson', material: 'walnut' }, set('h', 230, 'cm'));
    expect(applyEditPlan(asset, plan)).toEqual({ status: 'rejected', errors: [{ code: 'asset_dimensions_locked', op: 'set_param' }] });
    expect(applyEditPlan(asset, apply({ op: 'set_finish', finish_id: 'noyer' }))).toMatchObject({ status: 'rejected', errors: [{ code: 'asset_dimensions_locked', op: 'set_finish' }] });
  });

  it('un meuble réglable ne change pas de matière pièce par pièce', () => {
    expect(applyEditPlan(shelf(), apply({ op: 'set_part_material', part: 'caisson', material: 'walnut' }))).toMatchObject({ status: 'rejected', errors: [{ code: 'unsupported_operation' }] });
  });
});
