import type { GuideState } from '@spacefit/contracts';
import { describe, expect, it } from 'vitest';
import { guidedPageFor, guideToShow } from './pages';

const fresh: GuideState = { seen: [], stopped: false };

describe('guidedPageFor', () => {
  it('names the guide of each workshop page', () => {
    expect(guidedPageFor('/atelier/creations')).toBe('creations');
    expect(guidedPageFor('/projets')).toBe('projects');
    expect(guidedPageFor('/sur-mesure')).toBe('configurator');
    expect(guidedPageFor('/sur-mesure/etagere')).toBe('configurator');
    expect(guidedPageFor('/studio')).toBe('studio');
    expect(guidedPageFor('/import/')).toBe('import');
    expect(guidedPageFor('/ar')).toBe('ar');
    expect(guidedPageFor('/vitrine')).toBe('showcase');
    expect(guidedPageFor('/atelier/matieres')).toBe('materials');
    expect(guidedPageFor('/debit')).toBe('cutlist');
  });

  it('has no guide on sign-in, detail, public, client and admin pages', () => {
    for (const path of ['/', '/connexion', '/atelier', '/reprise', '/projets/nouveau', '/projets/abc', '/import/abc', '/client/abc', '/v/atelier', '/devis/t', '/admin', '/admin/comptes']) {
      expect(guidedPageFor(path)).toBeNull();
    }
  });
});

describe('guideToShow', () => {
  it('shows nothing while the state is unknown, or once the guide is stopped', () => {
    expect(guideToShow(null, '/studio')).toEqual({ kind: 'none' });
    expect(guideToShow({ seen: [], stopped: true }, '/studio')).toEqual({ kind: 'none' });
  });

  it('welcomes a new account on its first workshop page, before any page guide', () => {
    expect(guideToShow(fresh, '/atelier/creations')).toEqual({ kind: 'welcome' });
    expect(guideToShow(fresh, '/studio')).toEqual({ kind: 'welcome' });
    expect(guideToShow(fresh, '/connexion')).toEqual({ kind: 'none' });
  });

  it('then shows each page once, even days later', () => {
    const welcomed: GuideState = { seen: ['welcome'], stopped: false };
    expect(guideToShow(welcomed, '/studio')).toEqual({ kind: 'page', page: 'studio' });
    expect(guideToShow({ seen: ['welcome', 'studio'], stopped: false }, '/studio')).toEqual({ kind: 'none' });
    expect(guideToShow({ seen: ['welcome', 'studio'], stopped: false }, '/projets')).toEqual({ kind: 'page', page: 'projects' });
  });

  it('never puts the welcome before the camera: the try-on page shows its own guide', () => {
    expect(guideToShow(fresh, '/ar')).toEqual({ kind: 'page', page: 'ar' });
  });
});
