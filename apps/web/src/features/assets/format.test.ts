import { describe, expect, it } from 'vitest';
import { formatBytes, formatDeviation, formatSeconds, groupParts } from './format';

describe('asset formatting', () => {
  it('writes sizes, deviations and durations the French way', () => {
    expect(formatBytes(4.8 * 1024 * 1024)).toBe('4,8 Mo');
    expect(formatBytes(620 * 1024)).toBe('620 ko');
    expect(formatDeviation(0.00013)).toBe('0,13 mm');
    expect(formatSeconds(72)).toBe('1 min 12 s');
    expect(formatSeconds(9.4)).toBe('9,4 s');
  });

  it('groups numbered parts under their common name, keeping the file order', () => {
    const part = (id: string, name: string) => ({ id, name, triangles: 12 });
    const groups = groupParts([part('part-0', 'Dessus'), part('part-1', 'Côté 1'), part('part-2', 'Côté 2'), part('part-3', 'Porte_01'), part('part-4', 'Porte_02'), part('part-5', '12')]);
    expect(groups).toEqual([
      { name: 'Dessus', partIds: ['part-0'] },
      { name: 'Côté', partIds: ['part-1', 'part-2'] },
      { name: 'Porte', partIds: ['part-3', 'part-4'] },
      { name: '12', partIds: ['part-5'] },
    ]);
  });
});
