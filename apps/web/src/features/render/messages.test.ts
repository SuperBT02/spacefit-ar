import { describe, expect, it } from 'vitest';
import { recipeLabel, renderCounter, renderFailureText, sameDimensions, stateText } from './messages';

describe('textes du rendu', () => {
  it('compte les rendus et nomme la recette', () => {
    expect(renderCounter(1, 20)).toBe('1 rendu sur 20 ce mois');
    expect(renderCounter(7, 20)).toBe('7 rendus sur 20 ce mois');
    expect(recipeLabel({ ambiance: 'living', angle: 'detail', format: 'square' })).toBe('Salon de jour, détail de matière');
  });

  it('dit toujours qu’un échec n’est pas décompté, et pourquoi', () => {
    expect(stateText({ state: 'succeeded', error: '' })).toBe('Prêt');
    expect(stateText({ state: 'failed', error: 'dimension_mismatch' })).toBe('Échec, non décompté. Le modèle reçu n’avait pas les cotes attendues : aucune image n’a été produite.');
    expect(stateText({ state: 'expired', error: 'deadline exceeded' })).toContain('non décompté');
    expect(stateText({ state: 'failed', error: 'autre' })).toContain('non décompté');
  });

  it('explique un refus sans montant', () => {
    expect(renderFailureText('render_quota_reached', '2027-01-01T00:00:00+00:00')).toContain('1 janvier');
    for (const code of ['render_quota_reached', 'renders_paused', 'renderer_unavailable', 'network']) expect(renderFailureText(code, null)).not.toMatch(/\$|€/);
  });

  it('ne rapproche un rendu que de la version aux mêmes cotes, à 1 mm près', () => {
    const version = { width: 1.8, depth: 0.34, height: 2.1 };
    expect(sameDimensions({ width: 1.8004, depth: 0.34, height: 2.1 }, version)).toBe(true);
    expect(sameDimensions({ width: 1.8, depth: 0.34, height: 2.105 }, version)).toBe(false);
  });
});
