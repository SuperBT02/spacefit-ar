import { describe, expect, it } from 'vitest';
import { bytesToGb, costShares, estimateCost, formatBytes, gbToBytes } from './format';

const GB = 1024 ** 3;

describe('admin formatting', () => {
  it('writes sizes the way the mockups do', () => {
    expect(formatBytes(2.1 * GB)).toBe('2,1 Go');
    expect(formatBytes(480 * 1024 ** 2)).toBe('480 Mo');
    expect(formatBytes(0)).toBe('0 Mo');
  });

  it('converts limits between gigabytes and bytes without drift', () => {
    expect(gbToBytes(10)).toBe(10 * GB);
    expect(bytesToGb(gbToBytes(2.5))).toBe(2.5);
  });

  it('shares the estimated cost between rows', () => {
    const rows = [
      { computeSeconds: 3600, storageBytes: 0 },
      { computeSeconds: 1200, storageBytes: 0 },
      { computeSeconds: 0, storageBytes: 0 },
    ];
    expect(costShares(rows)).toEqual([75, 25, 0]);
    expect(costShares([{ computeSeconds: 0, storageBytes: 0 }])).toEqual([0]);
    expect(estimateCost({ computeSeconds: 90, storageBytes: 0 })).toBeCloseTo(0.025, 5);
  });
});
