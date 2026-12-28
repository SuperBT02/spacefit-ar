import { describe, expect, it } from 'vitest';
import { cm } from '@spacefit/core/units';
import { projectVerdict } from './verdict';

const bookcase = { width: cm(212), depth: cm(34), height: cm(236) };
const niche = { width: cm(216), depth: cm(40), height: cm(242) };
const door = { width: cm(90), height: cm(215) };

describe('projectVerdict (EF-11)', () => {
  it('says it fits, with the smallest margin', () => {
    const verdict = projectVerdict(bookcase, niche, door);
    expect(verdict?.status).toBe('ok');
    expect(verdict?.label).toBe('Ça passe');
    expect(verdict?.margin).toBe('4 cm de marge');
  });

  it('asks for a tape measure when the margin is under 2 cm', () => {
    const verdict = projectVerdict({ ...bookcase, width: cm(215) }, niche, door);
    expect(verdict?.status).toBe('tight');
    expect(verdict?.label).toBe('À vérifier au mètre');
  });

  it('says it does not fit, and by how much', () => {
    const verdict = projectVerdict({ ...bookcase, width: cm(220) }, niche, door);
    expect(verdict?.status).toBe('no');
    expect(verdict?.label).toBe('Ça ne passe pas');
    expect(verdict?.margin).toBe('4 cm de trop');
  });

  it('fails on the door alone when the furniture cannot be carried in', () => {
    expect(projectVerdict(bookcase, niche, { width: cm(30), height: cm(200) })?.status).toBe('no');
  });

  it('gives no verdict while no measurement is known', () => {
    expect(projectVerdict(bookcase, null, null)).toBeNull();
    expect(projectVerdict(bookcase, { width: null, depth: null, height: null }, null)).toBeNull();
  });
});
