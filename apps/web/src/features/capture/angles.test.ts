import { describe, expect, it } from 'vitest';
import { angleError, CAPTURE_ANGLES, rotationForAzimuth, viewAzimuth } from './angles';

describe('guide multi-angles', () => {
  const placement = { x: 0, z: -3, rotation: 0 };

  it('voit la face quand l’objet, non tourné, est droit devant', () => {
    expect(viewAzimuth(placement)).toBeCloseTo(0);
  });

  it('tourner l’objet change le point de vue d’autant', () => {
    expect(viewAzimuth({ ...placement, rotation: -Math.PI / 2 })).toBeCloseTo(90);
    expect(viewAzimuth({ ...placement, rotation: Math.PI / 4 })).toBeCloseTo(-45);
  });

  it('calcule la rotation qui présente chaque angle cible', () => {
    for (const angle of CAPTURE_ANGLES) {
      const rotation = rotationForAzimuth({ x: 1.2, z: -2.5, rotation: 0.3 }, angle.azimuth);
      expect(viewAzimuth({ x: 1.2, z: -2.5, rotation })).toBeCloseTo(angle.azimuth, 5);
    }
  });

  it('mesure l’écart au plus court, même autour de ±180°', () => {
    expect(angleError(170, -170)).toBeCloseTo(20);
    expect(angleError(10, 45)).toBeCloseTo(35);
  });
});
