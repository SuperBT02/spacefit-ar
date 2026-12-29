import { describe, expect, it } from 'vitest';
import { resolveTenant, showcaseAddress } from './tenant';

const BASE = 'spacefit.app';

describe('which workshop an address serves (EF-42)', () => {
  it('reads the workshop from its subdomain', () => {
    expect(resolveTenant('atelier-rive.spacefit.app', BASE)).toEqual({ kind: 'subdomain', slug: 'atelier-rive' });
    expect(resolveTenant('Atelier-Rive.SpaceFit.app.', BASE)).toEqual({ kind: 'subdomain', slug: 'atelier-rive' });
  });

  it('treats the platform itself, its own subdomains and nested names as no workshop', () => {
    for (const host of ['spacefit.app', 'www.spacefit.app', 'api.spacefit.app', 'admin.spacefit.app', 'a.b.spacefit.app', 'x.spacefit.app', '-bad-.spacefit.app']) {
      expect(resolveTenant(host, BASE)).toBeNull();
    }
  });

  it('hands a custom domain to the API, and ignores technical hosts', () => {
    expect(resolveTenant('meubles.atelier-rive.tn', BASE)).toEqual({ kind: 'custom', hostname: 'meubles.atelier-rive.tn' });
    for (const host of ['localhost', '127.0.0.1', '192.168.1.20', 'spacefit-test.spacefit-api.workers.dev', 'superbt02.github.io', 'poste']) {
      expect(resolveTenant(host, BASE)).toBeNull();
    }
  });

  it('serves no workshop by address until the platform has a domain', () => {
    expect(resolveTenant('atelier-rive.spacefit.app', undefined)).toBeNull();
    expect(resolveTenant('meubles.atelier-rive.tn', '')).toBeNull();
  });

  it('writes the public address of a showcase', () => {
    expect(showcaseAddress('atelier-rive', BASE, 'https://spacefit.app')).toBe('https://atelier-rive.spacefit.app');
    expect(showcaseAddress('atelier-rive', null, 'https://spacefit-test.example.dev/')).toBe('https://spacefit-test.example.dev/#/v/atelier-rive');
  });
});
