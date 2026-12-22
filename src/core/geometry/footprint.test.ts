import { describe, expect, it } from 'vitest';
import { footprintContains, footprintCorners, footprintOverlap, footprintsCollide, type Footprint } from './footprint';

const at = (x: number, z: number, width = 2, depth = 1, rotation = 0): Footprint => ({ x, z, width, depth, rotation });

describe('emprise au sol', () => {
  it('calcule les coins d’une emprise tournée d’un quart de tour', () => {
    const corners = footprintCorners(at(0, 0, 2, 1, Math.PI / 2));
    const xs = corners.map(([x]) => x);
    const zs = corners.map(([, z]) => z);
    // Tournée de 90°, l'emprise occupe 1 m en X et 2 m en Z.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(1, 6);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(2, 6);
  });

  it('détecte deux meubles qui se chevauchent et mesure de combien', () => {
    expect(footprintOverlap(at(0, 0), at(1.5, 0))).toBeCloseTo(0.5, 6);
    expect(footprintsCollide(at(0, 0), at(1.5, 0))).toBe(true);
  });

  it('accepte deux meubles côte à côte ou simplement accolés', () => {
    expect(footprintsCollide(at(0, 0), at(2.4, 0))).toBe(false);
    expect(footprintsCollide(at(0, 0), at(2, 0))).toBe(false);
  });

  it('tient compte de la rotation : un meuble tourné libère la place', () => {
    // Côte à côte à 1,6 m : deux largeurs de 2 m se chevauchent…
    expect(footprintsCollide(at(0, 0), at(1.6, 0))).toBe(true);
    // …mais pas si le second est tourné d'un quart de tour (il ne fait plus que 1 m de large).
    expect(footprintsCollide(at(0, 0), at(1.6, 0, 2, 1, Math.PI / 2))).toBe(false);
  });

  it('détecte le chevauchement de deux emprises en biais', () => {
    expect(footprintsCollide(at(0, 0, 2, 2, Math.PI / 4), at(2.2, 0, 2, 2, Math.PI / 4))).toBe(true);
    expect(footprintsCollide(at(0, 0, 2, 2, Math.PI / 4), at(2.2, 0, 2, 2, 0))).toBe(true);
    expect(footprintsCollide(at(0, 0, 2, 2, Math.PI / 4), at(2.5, 0, 2, 2, 0))).toBe(false);
  });

  it('sait si un point du sol est sous un meuble', () => {
    expect(footprintContains(at(1, 1), 1.9, 1.4)).toBe(true);
    expect(footprintContains(at(1, 1), 2.1, 1)).toBe(false);
    // Tourné de 90° : la grande dimension est maintenant le long de Z.
    expect(footprintContains(at(0, 0, 2, 1, Math.PI / 2), 0, 0.9)).toBe(true);
    expect(footprintContains(at(0, 0, 2, 1, Math.PI / 2), 0.9, 0)).toBe(false);
  });
});
