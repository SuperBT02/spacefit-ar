import { describe, expect, it } from 'vitest';
import { checkPlacement, computeFitVerdict } from '@spacefit/core/fit';
import { cm } from '@spacefit/core/units';
import { describeVerdict, shortVerdict } from './fitMessages';

const sofa = { width: cm(220), depth: cm(92), height: cm(80) };

describe('verdict « Ça rentre » — textes', () => {
  it('ne dit rien tant qu’aucune cote n’est saisie', () => {
    expect(describeVerdict(computeFitVerdict(sofa, { width: null, depth: null, height: null }, { width: null, height: null }))).toBeNull();
  });

  it('annonce les marges quand le meuble tient', () => {
    const summary = describeVerdict(computeFitVerdict(sofa, { width: cm(240), depth: cm(100), height: cm(250) }, { width: cm(83), height: cm(204) }));
    expect(summary?.headline).toBe('Ça rentre');
    expect(summary?.summary).toBe('Il reste 10 cm de chaque côté, 8 cm devant, 170 cm au-dessus.');
    expect(summary?.lines.map((line) => line.id)).toEqual(['placement', 'door']);
    expect(summary?.lines[1]?.detail).toBe('En le basculant sur le côté : 80 cm à faire passer, 3 cm de jeu.');
  });

  it('chiffre le dépassement quand il ne tient pas', () => {
    const summary = describeVerdict(computeFitVerdict(sofa, { width: cm(200), depth: cm(90), height: null }, { width: null, height: null }));
    expect(summary?.headline).toBe('Ça ne rentre pas');
    expect(summary?.summary).toBe('Le meuble est trop large de 20 cm et trop profond de 2 cm.');
  });

  it('prévient quand la pose est très ajustée', () => {
    const summary = describeVerdict(computeFitVerdict(sofa, { width: cm(221), depth: null, height: null }, { width: null, height: null }));
    expect(summary?.headline).toBe('Ça rentre, tout juste');
    expect(summary?.lines.map((line) => line.id)).toEqual(['placement', 'clearance']);
  });
});

describe('verdict court des cartes du catalogue', () => {
  const short = (width: number, depth: number, height: number | null) => {
    const placement = checkPlacement(sofa, { width: cm(width), depth: cm(depth), height: height === null ? null : cm(height) });
    return placement ? shortVerdict(placement) : null;
  };

  it('dit que le meuble rentre, tout juste, ou en le tournant', () => {
    expect(short(240, 100, 250)).toBe('Ça rentre');
    expect(short(221, 100, null)).toBe('Tout juste');
    expect(short(100, 240, null)).toBe('Rentre en le tournant');
  });

  it('chiffre le premier dépassement', () => {
    expect(short(200, 100, null)).toBe('Trop large de 20 cm');
    expect(short(240, 100, 75)).toBe('Trop haut de 5 cm');
  });
});
