import { approvalSchema, guestProjectSchema, organizationSchema, projectDetailSchema, versionSummarySchema, type ProjectDetail } from '@spacefit/contracts';
import { DocBuilder } from '@spacefit/core/scene/builder';
import { expect } from 'vitest';

/**
 * Parcours d'un projet client, écrit une fois et rejoué sur la base en mémoire (tests unitaires)
 * et sur le Supabase local (tests d'intégration) : mêmes attentes des deux côtés.
 */

export type Call = (method: string, path: string, token: string, body?: unknown, headers?: Record<string, string>) => Promise<Response>;

/** Bibliothèque de 212 × 34 × 236 cm, en mètres. */
export function bookcase(id: string, width = 2.12): Record<string, unknown> {
  const document = new DocBuilder(id, 'Bibliothèque du salon')
    .material('bois', { preset: 'oak' })
    .box('Caisse', { w: width, d: 0.34, h: 2.36 }, [0, 1.18, 0], 'bois')
    .build({ source: 'studio' });
  return JSON.parse(JSON.stringify(document)) as Record<string, unknown>;
}

export interface Seed {
  orgId: string;
  projectId: string;
  variantId: string;
  creationId: string;
}

/** Atelier, création synchronisée, projet avec son emplacement et une variante. */
export async function seedProject(call: Call, token: string, slug: string, creationId = 'c_bibliotheque'): Promise<Seed> {
  const organization = await call('POST', '/v1/organizations', token, { name: `Atelier ${slug}`, slug });
  expect(organization.status).toBe(201);
  const orgId = organizationSchema.parse(await organization.json()).id;
  expect((await call('PUT', `/v1/creations/${creationId}`, token, { baseRevision: 0, document: bookcase(creationId) })).status).toBe(201);
  const created = await call('POST', '/v1/projects', token, {
    title: 'Bibliothèque du salon',
    clientName: 'Sonia Mansour',
    space: { width: 2.16, depth: 0.4, height: 2.42 },
    door: { width: 0.9, height: 2.15 },
  });
  expect(created.status).toBe(201);
  const projectId = projectDetailSchema.parse(await created.json()).id;
  const withVariant = await call('POST', `/v1/projects/${projectId}/variants`, token, { label: 'Chêne clair', creationId });
  expect(withVariant.status).toBe(201);
  const variantId = projectDetailSchema.parse(await withVariant.json()).variants[0]?.id ?? '';
  return { orgId, projectId, variantId, creationId };
}

export async function detail(call: Call, token: string, projectId: string): Promise<ProjectDetail> {
  const response = await call('GET', `/v1/projects/${projectId}`, token);
  expect(response.status).toBe(200);
  return projectDetailSchema.parse(await response.json());
}

/**
 * De la première version à la fabrication : partage, accès du client, demande de changement,
 * nouvelle version, approbation, relevé, verrou. Chaque étape vérifie aussi ce qui doit être refusé.
 */
export async function runApprovalFlow(call: Call, artisan: string, client: { token: string; email: string }, seed: Seed): Promise<void> {
  const base = `/v1/projects/${seed.projectId}`;
  const guestBase = `/v1/guest/projects/${seed.projectId}`;

  // Rien n'est partagé : le client invité ne voit aucune variante, et rien ne peut être fabriqué.
  expect((await call('POST', `${base}/guests`, artisan, { email: client.email.toUpperCase(), name: 'Sonia Mansour' })).status).toBe(201);
  expect(guestProjectSchema.parse(await (await call('GET', guestBase, client.token)).json()).variants).toEqual([]);
  expect((await call('POST', `${base}/production`, artisan)).status).toBe(409);

  // Version 1 : figée, mesurée par l'API (les cotes de la requête sont ignorées).
  const first = await call('POST', `${base}/variants/${seed.variantId}/versions`, artisan, { note: 'Première proposition', dimensions: { width: 9, depth: 9, height: 9 } });
  expect(first.status).toBe(201);
  const v1 = versionSummarySchema.parse(await first.json());
  expect(v1.number).toBe(1);
  expect(v1.dimensions).toEqual({ width: 2.12, depth: 0.34, height: 2.36 });
  expect((await detail(call, artisan, seed.projectId)).status).toBe('shared');

  // Le client lit la version, commente et demande un changement (qui doit dire lequel).
  const seen = guestProjectSchema.parse(await (await call('GET', guestBase, client.token)).json());
  expect(seen.variants.map((variant) => variant.version.number)).toEqual([1]);
  expect(seen.variants[0]?.version.document['id']).toBe(seed.creationId);
  expect((await call('POST', `${guestBase}/decision`, client.token, { versionId: v1.id, decision: 'changes_requested' })).status).toBe(400);
  expect((await call('POST', `${guestBase}/decision`, client.token, { versionId: v1.id, decision: 'changes_requested', comment: 'Un peu moins large.' })).status).toBe(201);
  expect((await detail(call, artisan, seed.projectId)).status).toBe('changes_requested');
  expect((await call('POST', `${base}/survey`, artisan, { space: { width: 2.16, depth: 0.4, height: 2.42 }, door: { width: 0.9, height: 2.15 } })).status).toBe(409);

  // Retouche de la création puis version 2 : la version 1 reste telle qu'elle était.
  expect((await call('PUT', `/v1/creations/${seed.creationId}`, artisan, { baseRevision: 1, document: bookcase(seed.creationId, 2.1) })).status).toBe(200);
  const second = await call('POST', `${base}/variants/${seed.variantId}/versions`, artisan, { note: 'Deux centimètres de moins' });
  const v2 = versionSummarySchema.parse(await second.json());
  expect([v2.number, v2.dimensions.width]).toEqual([2, 2.1]);
  expect(v2.sha256).not.toBe(v1.sha256);
  const frozen = await call('GET', `${base}/versions/${v1.id}`, artisan);
  expect(frozen.status).toBe(200);
  expect(JSON.stringify(await frozen.json())).toContain('2.12');

  // Le client ne peut plus approuver la version remplacée ; il approuve la version 2.
  expect((await call('POST', `${guestBase}/decision`, client.token, { versionId: v1.id, decision: 'approved' })).status).toBe(409);
  const approved = await call('POST', `${guestBase}/decision`, client.token, { versionId: v2.id, decision: 'approved' });
  expect(approved.status).toBe(201);
  const proof = approvalSchema.parse(await approved.json());
  expect([proof.versionNumber, proof.sha256, proof.guestEmail, proof.dimensions.width]).toEqual([2, v2.sha256, client.email, 2.1]);

  // Approuvé mais sans relevé : la fabrication reste impossible (EF-06).
  expect((await call('POST', `${base}/production`, artisan)).status).toBe(409);
  // Niche réelle de 2,08 m : le meuble de 2,10 m ne passe plus, le relevé est refusé.
  const tooNarrow = await call('POST', `${base}/survey`, artisan, { space: { width: 2.08, depth: 0.4, height: 2.42 }, door: { width: 0.9, height: 2.15 } });
  expect(tooNarrow.status).toBe(409);
  expect(JSON.stringify(await tooNarrow.json())).toContain('does_not_fit');
  const survey = await call('POST', `${base}/survey`, artisan, { space: { width: 2.156, depth: 0.4, height: 2.418 }, door: { width: 0.9, height: 2.15 } });
  expect(survey.status).toBe(200);
  expect(projectDetailSchema.parse(await survey.json()).status).toBe('survey_confirmed');

  const production = await call('POST', `${base}/production`, artisan);
  expect(production.status).toBe(200);
  expect(projectDetailSchema.parse(await production.json()).status).toBe('in_production');

  // En fabrication : plus de nouvelle version, plus de modification, plus de décision.
  expect((await call('POST', `${base}/variants/${seed.variantId}/versions`, artisan, {})).status).toBe(409);
  expect((await call('PATCH', base, artisan, { title: 'Autre titre' })).status).toBe(409);
  expect((await call('POST', `${guestBase}/decision`, client.token, { versionId: v2.id, decision: 'changes_requested', comment: 'Finalement non.' })).status).toBe(409);

  // Accès retiré : le client ne lit plus rien (EF-04).
  const guestId = (await detail(call, artisan, seed.projectId)).guests[0]?.id ?? '';
  expect((await call('DELETE', `${base}/guests/${guestId}`, artisan)).status).toBe(200);
  expect((await call('GET', guestBase, client.token)).status).toBe(404);
}

/** Tout ce qu'un autre atelier, ou le client d'un autre projet, ne doit pas pouvoir faire. */
export async function expectSealed(call: Call, intruder: string, seed: Seed, versionId: string): Promise<void> {
  const base = `/v1/projects/${seed.projectId}`;
  const attempts: Array<[string, string, unknown?]> = [
    ['GET', base],
    ['PATCH', base, { title: 'Volé' }],
    ['POST', `${base}/variants`, { label: 'Intrus', creationId: seed.creationId }],
    ['POST', `${base}/variants/${seed.variantId}/versions`, {}],
    ['GET', `${base}/versions/${versionId}`],
    ['POST', `${base}/guests`, { email: 'espion@example.test' }],
    ['POST', `${base}/comments`, { body: 'coucou' }],
    ['POST', `${base}/survey`, { space: { width: 3, depth: 1, height: 3 }, door: { width: 1, height: 2.2 } }],
    ['POST', `${base}/production`],
    ['GET', `/v1/guest/projects/${seed.projectId}`],
    ['POST', `/v1/guest/projects/${seed.projectId}/comments`, { body: 'coucou' }],
    ['POST', `/v1/guest/projects/${seed.projectId}/decision`, { versionId, decision: 'approved' }],
  ];
  for (const [method, path, body] of attempts) {
    const response = await call(method, path, intruder, body);
    // Sans atelier, les routes de l'atelier répondent 403 ; dans tous les cas, jamais un succès ni une donnée.
    expect([method, path, [403, 404].includes(response.status)]).toEqual([method, path, true]);
    if (path.startsWith('/v1/guest/')) expect(response.status).toBe(404);
  }
}
