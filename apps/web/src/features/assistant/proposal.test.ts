import { furnitureSheetSchema } from '@spacefit/contracts';
import { describe, expect, it } from 'vitest';
import { defaultValues, findModel, PARAMETRIC_MODELS } from '@/features/configurator/models';
import type { ParametricModel } from '@/features/configurator/types';
import { REFERENCE_PLANS, TRAP_PLANS } from './editCases.fixture';
import { failureText, counterText } from './messages';
import { resolveProposal } from './proposal';
import { furnitureSheet } from './sheet';

function model(id: string): ParametricModel {
  const found = findModel(id);
  if (!found) throw new Error(id);
  return found;
}
const plan = (id: number, from = REFERENCE_PLANS) => {
  const found = from[String(id)];
  if (!found) throw new Error(String(id));
  return found;
};

describe('fiche envoyée à l’assistant', () => {
  it('reprend les réglages, les bornes croisées, les règles et les finitions du modèle', () => {
    const bookcase = model('bibliotheque');
    const sheet = furnitureSheet(bookcase, defaultValues(bookcase), bookcase.finishes[0]);
    expect(sheet.params.find((param) => param.key === 'l')).toEqual({ key: 'l', label: 'Largeur', kind: 'length', value: 160, min: 60, max: 240, step: 1 });
    expect(sheet.params.find((param) => param.key === 't')).toEqual({ key: 't', label: 'Travées', kind: 'count', value: 3, min: 2, max: 5 });
    expect(sheet.rules[0]).toContain('Chaque travée doit faire entre 25 et 90 cm de large');
    expect(sheet.finishId).toBe(bookcase.finishes[0].id);
    expect(furnitureSheetSchema.safeParse(sheet).success).toBe(true);
    expect(Object.keys(sheet).sort()).toEqual(['finishId', 'finishes', 'kind', 'name', 'params', 'rules']);
  });

  it('chaque modèle réglable a ses règles de fabrication', () => {
    for (const candidate of PARAMETRIC_MODELS) expect(candidate.rules.length, candidate.id).toBeGreaterThan(0);
  });
});

describe('avant et après (EF-31)', () => {
  const bookcase = model('bibliotheque');
  const start = defaultValues(bookcase);
  const finish = bookcase.finishes[0];

  it('prépare un changement avec les cotes mesurées sur les deux modèles', () => {
    const proposal = resolveProposal(bookcase, start, finish, plan(2));
    if (proposal.kind !== 'change') throw new Error(proposal.kind);
    expect(proposal.values).toMatchObject({ l: 180, h: 210, t: 3 });
    expect(proposal.sizeBefore.width).toBeCloseTo(1.6, 6);
    expect(proposal.sizeBefore.height).toBeCloseTo(2.0, 6);
    expect(proposal.sizeAfter.width).toBeCloseTo(1.8, 6);
    expect(proposal.sizeAfter.height).toBeCloseTo(2.1, 6);
    expect(proposal.sizeAfter.depth).toBeCloseTo(proposal.sizeBefore.depth, 6);
    expect(proposal.rows.find((row) => row.label === 'Largeur')).toEqual({ label: 'Largeur', before: '160 cm', after: '180 cm', delta: '+ 20 cm', changed: true });
    expect(proposal.rows.find((row) => row.label === 'Profondeur')).toMatchObject({ before: '34 cm', after: '34 cm', delta: '', changed: false });
    // Le réglage de départ n'est pas touché : appliquer reste le geste de l'artisan.
    expect(start.l).toBe(160);
  });

  it('montre un changement de finition et un écart négatif', () => {
    const table = model('table');
    const proposal = resolveProposal(table, defaultValues(table), table.finishes[0], plan(18));
    if (proposal.kind !== 'change') throw new Error(proposal.kind);
    expect(proposal.finish.id).toBe('chene');
    expect(proposal.rows.find((row) => row.label === 'Longueur')).toMatchObject({ before: '200 cm', after: '170 cm', delta: '− 30 cm' });
    expect(proposal.rows.find((row) => row.label === 'Finition')?.changed).toBe(true);
    expect(proposal.sizeAfter.width).toBeCloseTo(1.7, 6);
  });

  it('une question ou un refus ne prépare aucun changement (EF-32)', () => {
    expect(resolveProposal(bookcase, start, finish, plan(4))).toEqual({ kind: 'question', message: '10 cm ou 10 mm de plus ?' });
    expect(resolveProposal(bookcase, start, finish, plan(7)).kind).toBe('refusal');
  });

  it('écarte un plan hors bornes ou hors pas, avec la raison en clair', () => {
    const outOfRange = resolveProposal(bookcase, start, finish, plan(5, TRAP_PLANS));
    expect(outOfRange).toMatchObject({ kind: 'rejected', reasons: ['« Hauteur » va de 80 cm à 240 cm : 250 cm n’est pas possible.'] });
    const offStep = resolveProposal(bookcase, start, finish, { outcome: 'apply', operations: [{ op: 'set_param', key: 'l', mode: 'absolute', value: 1825, unit: 'mm' }], message: 'x' });
    expect(offStep).toMatchObject({ kind: 'rejected', reasons: ['« Largeur » se règle par pas de 1 cm : 182,5 cm n’est pas possible.'] });
  });
});

describe('textes', () => {
  it('compte les demandes et explique un refus sans montant', () => {
    expect(counterText(1, 50)).toBe('1 demande sur 50 ce mois');
    expect(counterText(12, 50)).toBe('12 demandes sur 50 ce mois');
    expect(failureText('assistant_quota_reached', '2027-01-01T00:00:00+00:00')).toContain('1 janvier');
    expect(failureText('assistant_unavailable', null)).toContain('pas décomptée');
    expect(failureText('assistant_paused', null)).not.toMatch(/\$|€/);
  });
});
