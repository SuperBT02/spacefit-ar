import { describe, expect, it } from 'vitest';
import { editPlanSchema } from './index';

describe('editPlanSchema (EF-30 to EF-33)', () => {
  const setWidth = { op: 'set_param', key: 'l', mode: 'absolute', value: 180, unit: 'cm' };

  it('accepts the three outcomes', () => {
    expect(editPlanSchema.safeParse({ outcome: 'apply', operations: [setWidth, { op: 'set_finish', finish_id: 'noyer-noir' }], message: 'Largeur 180 cm.' }).success).toBe(true);
    expect(editPlanSchema.safeParse({ outcome: 'clarify', operations: [], message: '10 cm ou 10 mm ?' }).success).toBe(true);
    expect(editPlanSchema.safeParse({ outcome: 'refuse', operations: [], message: 'Hors du modèle.' }).success).toBe(true);
  });

  it('accepts a part material, the only change allowed on an imported file', () => {
    const plan = { outcome: 'apply', operations: [{ op: 'set_part_material', part: 'Caisson', material: 'walnut', finish: 'huile' }], message: 'Caisson en noyer.' };
    expect(editPlanSchema.safeParse(plan).success).toBe(true);
  });

  it('refuses a length without unit, an unknown unit and an unknown field', () => {
    const base = { outcome: 'apply', message: 'x' };
    expect(editPlanSchema.safeParse({ ...base, operations: [{ op: 'set_param', key: 'l', mode: 'absolute', value: 180 }] }).success).toBe(false);
    expect(editPlanSchema.safeParse({ ...base, operations: [{ ...setWidth, unit: 'in' }] }).success).toBe(false);
    expect(editPlanSchema.safeParse({ ...base, operations: [{ ...setWidth, snap: true }] }).success).toBe(false);
    expect(editPlanSchema.safeParse({ ...base, operations: [{ ...setWidth, value: Number.POSITIVE_INFINITY }] }).success).toBe(false);
    expect(editPlanSchema.safeParse({ ...base, operations: [{ op: 'run_script', code: 'x' }] }).success).toBe(false);
  });

  it('refuses a plan without message or with a stray field', () => {
    expect(editPlanSchema.safeParse({ outcome: 'apply', operations: [setWidth] }).success).toBe(false);
    expect(editPlanSchema.safeParse({ outcome: 'apply', operations: [setWidth], message: 'ok', code: 'x' }).success).toBe(false);
  });
});
