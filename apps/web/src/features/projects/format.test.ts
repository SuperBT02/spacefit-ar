import { describe, expect, it } from 'vitest';
import { formatSpace, fromField, shortHash, toField } from './format';

describe('project lengths: typed in cm, stored in metres', () => {
  it('reads a length with a comma or a dot', () => {
    expect(fromField('215,6')).toBe(2.156);
    expect(fromField(' 90.0 ')).toBe(0.9);
  });

  it('keeps an empty field apart from an invalid one', () => {
    expect(fromField('')).toBeNull();
    expect(fromField('abc')).toBeUndefined();
    expect(fromField('-3')).toBeUndefined();
    expect(fromField('0')).toBeUndefined();
    expect(fromField('20000')).toBeUndefined();
  });

  it('shows metres back in centimetres', () => {
    expect(toField(2.156)).toBe('215,6');
    expect(toField(null)).toBe('');
    expect(formatSpace({ width: 2.16, depth: 0.4, height: null }, 'cm')).toBe('216 × 40 × ? cm');
    expect(formatSpace({ width: null, depth: null, height: null }, 'cm')).toBeNull();
  });

  it('shortens a fingerprint for display', () => {
    expect(shortHash(`9f3a${'0'.repeat(56)}c41e`)).toBe('9f3a…c41e');
  });
});
