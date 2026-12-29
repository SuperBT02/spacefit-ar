import { describe, expect, it } from 'vitest';
import { placeCard } from './placement';

const desktop = { width: 1280, height: 800 };
const phone = { width: 390, height: 844 };
const card = { width: 400, height: 320 };

describe('placeCard', () => {
  it('puts the card at the bottom of a phone, or at the top when the target is low', () => {
    expect(placeCard(null, phone, card)).toEqual({ mode: 'sheet', edge: 'bottom' });
    expect(placeCard({ left: 18, top: 130, width: 354, height: 52 }, phone, card)).toEqual({ mode: 'sheet', edge: 'bottom' });
    expect(placeCard({ left: 18, top: 760, width: 354, height: 62 }, phone, card)).toEqual({ mode: 'sheet', edge: 'top' });
  });

  it('centres the card on a computer when nothing is pointed at', () => {
    expect(placeCard(null, desktop, card)).toEqual({ mode: 'float', left: 440, top: 240 });
  });

  it('floats beside the target without covering it', () => {
    // Barre d'outils à gauche : la carte va à droite.
    expect(placeCard({ left: 24, top: 104, width: 84, height: 400 }, desktop, card)).toEqual({ mode: 'float', left: 126, top: 104 });
    // Panneau à droite : la carte va à gauche.
    expect(placeCard({ left: 948, top: 100, width: 308, height: 676 }, desktop, card)).toEqual({ mode: 'float', left: 530, top: 100 });
    // Barre en haut sur toute la largeur : dessous.
    expect(placeCard({ left: 24, top: 20, width: 1232, height: 56 }, desktop, card)).toEqual({ mode: 'float', left: 24, top: 94 });
    // Barre en bas : dessus.
    expect(placeCard({ left: 24, top: 730, width: 1232, height: 52 }, desktop, card)).toEqual({ mode: 'float', left: 24, top: 392 });
  });

  it('stays inside the window, even around a target that fills it', () => {
    const placed = placeCard({ left: 0, top: 0, width: 1280, height: 800 }, desktop, card);
    expect(placed).toEqual({ mode: 'float', left: 864, top: 464 });
    const low = placeCard({ left: 24, top: 700, width: 84, height: 80 }, desktop, card);
    expect(low).toEqual({ mode: 'float', left: 126, top: 464 });
  });
});
