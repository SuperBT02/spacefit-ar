import { describe, expect, it } from 'vitest';
import { cm } from '@spacefit/core/units';
import { checkDoor, checkPlacement, computeFitVerdict } from './fit';

const sofa = { width: cm(220), depth: cm(92), height: cm(80) };
const none = { width: null, depth: null, height: null };

describe('verdict « Ça rentre »', () => {
  it('ne conclut rien sans cote renseignée', () => {
    expect(computeFitVerdict(sofa, none, { width: null, height: null })).toEqual({ status: null, placement: null, door: null });
  });

  it('accepte un meuble dans un emplacement plus grand et donne les jeux', () => {
    const check = checkPlacement(sofa, { width: cm(240), depth: cm(100), height: cm(250) });
    expect(check?.status).toBe('ok');
    expect(check?.rotated).toBe(false);
    expect(check?.slack.width).toBeCloseTo(cm(20), 6);
    expect(check?.slack.depth).toBeCloseTo(cm(8), 6);
  });

  it('accepte un meuble exactement à la cote, mais le signale « juste »', () => {
    expect(checkPlacement(sofa, { width: cm(220), depth: null, height: null })?.status).toBe('tight');
  });

  it('refuse un meuble trop large et nomme l’axe en cause', () => {
    const check = checkPlacement(sofa, { width: cm(200), depth: cm(100), height: null });
    expect(check?.status).toBe('no');
    expect(check?.exceeded).toEqual(['width']);
    expect(check?.slack.width).toBeCloseTo(-cm(20), 6);
  });

  it('propose le quart de tour quand il résout le problème', () => {
    const check = checkPlacement(sofa, { width: cm(100), depth: cm(230), height: null });
    expect(check?.status).toBe('ok');
    expect(check?.rotated).toBe(true);
    expect(check?.footprint).toEqual({ width: cm(92), depth: cm(220) });
  });

  it('fait passer un canapé par une porte de 83 cm en le basculant', () => {
    const check = checkDoor(sofa, { width: cm(83), height: cm(204) });
    expect(check?.status).toBe('ok');
    expect(check?.carry).toBe('tilted');
    expect(check?.across).toBeCloseTo(cm(80), 6);
  });

  it('préfère la façon la plus naturelle quand elle passe', () => {
    const shelf = { width: cm(160), depth: cm(34), height: cm(200) };
    expect(checkDoor(shelf, { width: cm(83), height: cm(204) })?.carry).toBe('upright-lengthwise');
  });

  it('refuse un meuble qui ne passe d’aucune façon', () => {
    const island = { width: cm(180), depth: cm(90), height: cm(92) };
    const check = checkDoor(island, { width: cm(73), height: cm(204) });
    expect(check?.status).toBe('no');
    expect(check?.slack.width).toBeLessThan(0);
  });

  it('retient le pire des deux contrôles', () => {
    const verdict = computeFitVerdict(sofa, { width: cm(240), depth: cm(100), height: null }, { width: cm(70), height: cm(204) });
    expect(verdict.placement?.status).toBe('ok');
    expect(verdict.door?.status).toBe('no');
    expect(verdict.status).toBe('no');
  });
});
