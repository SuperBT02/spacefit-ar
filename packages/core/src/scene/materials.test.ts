import { describe, expect, it } from 'vitest';
import { DocBuilder } from './builder';
import { finishesFor, isLegacyPreset, MATERIAL_FAMILIES, MATERIAL_LIBRARY, MATERIAL_PRESETS, materialKey, resolveMaterial } from './materials';
import { isSceneDocument } from './validate';

describe('material library', () => {
  it('keeps the ten original materials untouched and adds the library', () => {
    const legacy = Object.values(MATERIAL_PRESETS).filter((preset) => isLegacyPreset(preset.id));
    expect(legacy.map((preset) => preset.id).sort()).toEqual(['blackMetal', 'boucle', 'brushedSteel', 'concrete', 'lacquer', 'linen', 'marble', 'oak', 'tintedGlass', 'walnut']);
    expect(MATERIAL_PRESETS.oak).toMatchObject({ color: '#d6b78c', roughness: 0.62, textureScale: 0.7, bump: 0.35 });
    expect(MATERIAL_LIBRARY).toHaveLength(55);
  });

  it('gives every material a key the API accepts, a known family and a real texture size', () => {
    for (const preset of Object.values(MATERIAL_PRESETS)) {
      // Même forme que `materialRefSchema` des contrats : la clé voyage telle quelle dans l'API.
      expect(preset.id, preset.id).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,39}$/);
      expect(MATERIAL_FAMILIES).toContain(preset.family);
      expect(preset.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(preset.textureScale).toBeGreaterThan(0);
    }
  });

  it('names scanned marbles after their look, never after a quarry', () => {
    for (const preset of MATERIAL_LIBRARY.filter((entry) => entry.source === 'scan')) {
      expect(preset.label).not.toMatch(/thala|carrare|kesra|emperador/i);
    }
  });

  it('offers finishes on library woods only and makes them part of the cache key', () => {
    expect(finishesFor('chene').map((finish) => finish.id)).toContain('verni-satine');
    expect(finishesFor('oak')).toEqual([]);
    expect(finishesFor('velours')).toEqual([]);
    expect(finishesFor('placage-olivier')).toEqual([]);
    expect(materialKey({ preset: 'chene', finish: 'verni-brillant' })).not.toBe(materialKey({ preset: 'chene' }));
    expect(resolveMaterial({ preset: 'velours', finish: 'verni-brillant' }).finish).toBeNull();
    expect(resolveMaterial({ preset: 'chene', color: '#a8744c' }).tint).toBe('#a8744c');
  });
});

describe('documents using the library', () => {
  it('accepts a library material and refuses an unknown finish', () => {
    const doc = new DocBuilder('test', 'Test').build({ source: 'studio' });
    const withLibrary = { ...doc, materials: { m: { preset: 'marbre-beige-veine' }, w: { preset: 'chene', finish: 'huile' } } };
    expect(isSceneDocument(withLibrary)).toBe(true);
    expect(isSceneDocument({ ...doc, materials: { w: { preset: 'chene', finish: 'laque-de-chine' } } })).toBe(false);
    expect(isSceneDocument({ ...doc, materials: { w: { preset: 'toString' } } })).toBe(false);
  });
});
