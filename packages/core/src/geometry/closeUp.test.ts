import { describe, expect, it } from 'vitest';
import { DocBuilder } from '@spacefit/core/scene/builder';
import type { MaterialId } from '@spacefit/core/scene';
import { closeUpFrame } from './closeUp';

const table = new DocBuilder('t', 'Table')
  .material('plateau', { preset: 'chene' })
  .material('pieds', { preset: 'acier-thermolaque' })
  .material('inutilisee', { preset: 'lin' })
  .box('Plateau', { w: 2, d: 0.9, h: 0.04 }, [0, 0.73, 0], 'plateau')
  .box('Pied', { w: 0.06, d: 0.06, h: 0.71 }, [-0.9, 0.355, -0.38], 'pieds')
  .box('Pied', { w: 0.06, d: 0.06, h: 0.71 }, [0.9, 0.355, -0.38], 'pieds')
  .box('Pied', { w: 0.06, d: 0.06, h: 0.71 }, [-0.9, 0.355, 0.38], 'pieds')
  .box('Pied', { w: 0.06, d: 0.06, h: 0.71 }, [0.9, 0.355, 0.38], 'pieds')
  .build({ source: 'studio' });

describe('closeUpFrame', () => {
  it('aims at one leg, the front right one, never at the empty middle of the four', () => {
    const frame = closeUpFrame(table, 'pieds' as MaterialId);
    expect(frame).not.toBeNull();
    const [x, y, z] = frame?.center ?? [0, 0, 0];
    expect(x).toBeCloseTo(0.9, 1);
    expect(z).toBeCloseTo(0.38, 1);
    expect(y).toBeGreaterThan(0.355);
    expect(y).toBeLessThanOrEqual(0.71);
  });

  it('stays on a large top, near its front right corner, and shows at most 30 cm around', () => {
    const frame = closeUpFrame(table, 'plateau' as MaterialId);
    expect(frame?.radius).toBe(0.3);
    const [x, y, z] = frame?.center ?? [0, 0, 0];
    expect(x).toBeGreaterThan(0.7);
    expect(x).toBeLessThan(1);
    expect(z).toBeGreaterThan(0.2);
    expect(z).toBeLessThan(0.45);
    expect(y).toBeCloseTo(0.73, 2);
  });

  it('never gets closer than 10 cm of matter, and gives up when nothing carries the material', () => {
    const knob = new DocBuilder('k', 'Bouton').material('laiton', { preset: 'laiton-poli' }).box('Bouton', { w: 0.02, d: 0.02, h: 0.02 }, [0, 0.5, 0], 'laiton').build({ source: 'studio' });
    expect(closeUpFrame(knob, 'laiton' as MaterialId)?.radius).toBe(0.1);
    expect(closeUpFrame(table, 'inutilisee' as MaterialId)).toBeNull();
    expect(closeUpFrame(table, 'absente' as MaterialId)).toBeNull();
  });
});
