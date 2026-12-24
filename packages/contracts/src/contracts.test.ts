import { describe, expect, it } from 'vitest';
import { createOrganizationRequestSchema, creationSummarySchema, orgSlugSchema, putCreationRequestSchema } from './index';

describe('contracts', () => {
  it('accepts slugs usable as a subdomain and rejects the rest', () => {
    for (const slug of ['atelier-a', 'abc', 'menuiserie-du-lac-2']) expect(orgSlugSchema.safeParse(slug).success).toBe(true);
    for (const slug of ['ab', '-atelier', 'atelier-', 'Atelier', 'a b', 'a'.repeat(41)]) expect(orgSlugSchema.safeParse(slug).success).toBe(false);
  });

  it('trims organization names', () => {
    expect(createOrganizationRequestSchema.parse({ name: '  Atelier A ', slug: 'atelier-a' }).name).toBe('Atelier A');
    expect(createOrganizationRequestSchema.safeParse({ name: ' a ', slug: 'atelier-a' }).success).toBe(false);
  });

  it('refuses negative or fractional revisions', () => {
    expect(putCreationRequestSchema.safeParse({ baseRevision: -1, document: {} }).success).toBe(false);
    expect(putCreationRequestSchema.safeParse({ baseRevision: 1.5, document: {} }).success).toBe(false);
    expect(putCreationRequestSchema.safeParse({ baseRevision: 0, document: {} }).success).toBe(true);
  });

  it('reads the timestamps Postgres sends', () => {
    const summary = { id: 'c_0123456789abcdef', name: 'Table', schemaVersion: 1, revision: 3, updatedAt: '2026-12-24T12:00:00.123456+00:00', deletedAt: null };
    expect(creationSummarySchema.safeParse(summary).success).toBe(true);
  });
});
