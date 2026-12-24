import { orgSlugSchema } from '@spacefit/contracts';
import { describe, expect, it } from 'vitest';
import { toWorkshopSlug } from './slug';

describe('toWorkshopSlug', () => {
  it('turns a workshop name into an address the API accepts', () => {
    for (const [name, slug] of [
      ['Menuiserie Ben Salah', 'menuiserie-ben-salah'],
      ['  Ébénisterie d’Été & Fils ', 'ebenisterie-d-ete-fils'],
      ['Atelier 21', 'atelier-21'],
    ] as const) {
      expect(toWorkshopSlug(name)).toBe(slug);
      expect(orgSlugSchema.safeParse(slug).success).toBe(true);
    }
  });

  it('never ends with a dash, even when cut at 40 characters', () => {
    const slug = toWorkshopSlug('a'.repeat(39) + ' menuiserie');
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith('-')).toBe(false);
  });

  it('returns an empty string when nothing usable remains', () => {
    expect(toWorkshopSlug('  ’’ ')).toBe('');
  });
});
