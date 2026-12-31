import { aiBudgetSchema, assistantEditResponseSchema, assistantStatusSchema, ORG_HEADER } from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { mockAssistant, type Assistant, type EditQuestion, type MaterialsQuestion } from './assistant/assistant';
import { MemoryBackend } from './testing/memoryBackend';

const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };

const sheet = {
  kind: 'Bibliothèque sur-mesure',
  name: 'Trame',
  params: [{ key: 'l', label: 'Largeur', kind: 'length', value: 160, min: 60, max: 240, step: 1 }],
  rules: [],
  finishes: [{ id: 'chene-argile', label: 'Chêne et argile' }],
  finishId: 'chene-argile',
};

let backend: MemoryBackend;
let orgA: string;
let orgB: string;
let seen: EditQuestion[];
let seenMaterials: MaterialsQuestion[];
let key = 0;

/** Assistant d'essai : note ce qu'il reçoit, puis répond comme le mode simulé. */
const spy: Assistant = {
  async proposeMaterials(question) {
    seenMaterials.push(question);
    return mockAssistant.proposeMaterials(question);
  },
  async proposeEdit(question) {
    seen.push(question);
    const reply = await mockAssistant.proposeEdit(question);
    return reply.ok ? { ...reply, usage: { model: 'claude-sonnet-5-6', inputTokens: 2480, outputTokens: 150, costUsd: 0.00646 } } : reply;
  },
};

function app(assistant: Assistant | null = spy) {
  return createApp(backend, { allowedOrigins: [], ...(assistant ? { assistant } : {}) });
}

async function ask(token: string, request: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}, assistant: Assistant | null = spy) {
  key += 1;
  const response = await app(assistant).request('/v1/workshop/assistant/edit', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ sheet, request, idempotencyKey: `demande-${String(key).padStart(4, '0')}`, ...extra }),
  });
  const body: unknown = await response.json();
  return { status: response.status, body, ok: response.ok ? assistantEditResponseSchema.parse(body) : null, code: (body as { error?: { code?: string } }).error?.code };
}

async function status(token: string, headers: Record<string, string> = {}) {
  const response = await app().request('/v1/workshop/assistant', { headers: { authorization: `Bearer ${token}`, ...headers } });
  return response.ok ? assistantStatusSchema.parse(await response.json()) : null;
}

beforeEach(() => {
  backend = new MemoryBackend();
  backend.addUser('alice', ALICE);
  backend.addUser('bob', BOB);
  orgA = backend.seedOrganization(ALICE, 'Atelier A', 'atelier-a');
  orgB = backend.seedOrganization(BOB, 'Atelier B', 'atelier-b');
  seen = [];
  seenMaterials = [];
});

describe('assistant de cotes (EF-30 to EF-34)', () => {
  it('returns the plan and counts the request', async () => {
    expect((await status('alice'))?.usage).toMatchObject({ limit: 50, used: 0, paused: false });
    const reply = await ask('alice', 'Passe la largeur à 180 cm.');
    expect(reply.status).toBe(200);
    expect(reply.ok?.plan).toMatchObject({ outcome: 'apply', operations: [{ op: 'set_param', key: 'l', value: 180, unit: 'cm' }] });
    expect(reply.ok?.usage.used).toBe(1);
  });

  it('sends the provider the request and the furniture sheet, and nothing about the account', async () => {
    await ask('alice', 'Passe la largeur à 180 cm.');
    expect(seen).toHaveLength(1);
    expect(Object.keys(seen[0] ?? {}).sort()).toEqual(['answerTo', 'request', 'sheet']);
    const sent = JSON.stringify(seen[0]);
    for (const secret of [ALICE.email, ALICE.id, orgA, 'Atelier A']) expect(sent).not.toContain(secret);
  });

  it('does not count a request the assistant could not answer (EF-34)', async () => {
    const failed = await ask('alice', 'panne du service');
    expect(failed.status).toBe(503);
    expect(failed.code).toBe('assistant_unavailable');
    expect((await status('alice'))?.usage.used).toBe(0);
    const crashed = await ask('alice', 'x', {}, {}, { proposeEdit: async () => Promise.reject(new Error('réseau')), proposeMaterials: mockAssistant.proposeMaterials });
    expect(crashed.status).toBe(503);
    expect((await status('alice'))?.usage.used).toBe(0);
    expect(backend.aiTasks.every((task) => task.state === 'released')).toBe(true);
  });

  it('does not count the answer to a question (EF-32), once', async () => {
    const question = await ask('alice', 'Ajoute 10 à la largeur.');
    expect(question.ok?.plan.outcome).toBe('clarify');
    const answer = await ask('alice', '10 cm', { answerTo: 'Ajoute 10 à la largeur.', followUp: question.ok?.task });
    expect(answer.status).toBe(200);
    expect(seen[1]).toMatchObject({ request: '10 cm', answerTo: 'Ajoute 10 à la largeur.' });
    expect(answer.ok?.usage.used).toBe(1);
    const again = await ask('alice', '10 mm', { answerTo: 'Ajoute 10 à la largeur.', followUp: question.ok?.task });
    expect(again.ok?.usage.used).toBe(2);
  });

  it('stops at the workshop limit without calling the provider', async () => {
    backend.assistantLimit = 1;
    expect((await ask('alice', 'Passe la largeur à 180 cm.')).status).toBe(200);
    const refused = await ask('alice', 'Passe la largeur à 180 cm.');
    expect(refused.status).toBe(403);
    expect(refused.code).toBe('assistant_quota_reached');
    expect(seen).toHaveLength(1);
  });

  it('pauses for every workshop once the monthly ceiling is reached', async () => {
    backend.aiCeilingUsd = 0.006;
    expect((await ask('alice', 'Passe la largeur à 180 cm.')).status).toBe(200);
    const paused = await ask('bob', 'Passe la largeur à 180 cm.');
    expect(paused.status).toBe(503);
    expect(paused.code).toBe('assistant_paused');
    expect((await status('bob'))?.usage.paused).toBe(true);
    expect(seen).toHaveLength(1);
  });

  it('keeps each workshop usage apart and refuses another workshop', async () => {
    await ask('alice', 'Passe la largeur à 180 cm.');
    expect((await status('bob'))?.usage.used).toBe(0);
    expect((await ask('bob', 'Passe la largeur à 180 cm.', {}, { [ORG_HEADER]: orgA })).status).toBe(403);
    expect(await status('bob', { [ORG_HEADER]: orgA })).toBeNull();
    expect(backend.aiTasks.filter((task) => task.orgId === orgB)).toHaveLength(0);
  });

  it('refuses the same request sent twice, a malformed one, and says when the assistant is not configured', async () => {
    const body = { sheet, request: 'Passe la largeur à 180 cm.', idempotencyKey: 'meme-cle-0001' };
    const send = () => app().request('/v1/workshop/assistant/edit', { method: 'POST', headers: { authorization: 'Bearer alice', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(409);
    expect((await ask('alice', '')).status).toBe(400);
    expect((await ask('alice', 'x'.repeat(501))).status).toBe(400);
    expect((await ask('alice', 'x', { sheet: { ...sheet, client: 'Mme Mansour' } })).status).toBe(400);
    const closed = await ask('alice', 'x', {}, {}, null);
    expect(closed.status).toBe(503);
    const off = await createApp(backend, { allowedOrigins: [] }).request('/v1/workshop/assistant', { headers: { authorization: 'Bearer alice' } });
    expect(assistantStatusSchema.parse(await off.json()).enabled).toBe(false);
  });
});

describe('admin: real cost, limits and ceiling of the assistant', () => {
  const ADMIN = { id: '99999999-0000-4000-8000-000000000009', email: 'admin@spacefit.test' };
  const admin = async (method: string, path: string, token: string, body?: unknown) => {
    const response = await app().request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as unknown };
  };

  beforeEach(() => {
    backend.addUser('admin', ADMIN);
    backend.admins.set('admin', 'ok');
  });

  it('shows the real spend of the month and each workshop usage, without any content', async () => {
    await ask('alice', 'Passe la largeur à 180 cm.');
    await ask('alice', 'panne du service');
    const { status, body } = await admin('GET', '/v1/admin/ai', 'admin');
    expect(status).toBe(200);
    const budget = aiBudgetSchema.parse(body);
    expect(budget).toMatchObject({ ceilingUsd: 50, spentUsd: 0.01, paused: false });
    expect(budget.organizations.find((row) => row.id === orgA)).toMatchObject({ assistantUsed: 1, failed: 1, assistantLimit: 50, renderLimit: 20, costUsd: 0.01 });
    expect(JSON.stringify(body)).not.toContain('largeur');
  });

  it('sets a workshop limits, which apply at once', async () => {
    expect((await admin('PUT', `/v1/admin/organizations/${orgA}/ai-limits`, 'admin', { assistant: 1, renders: 0 })).body).toEqual({ assistant: 1, renders: 0 });
    expect((await ask('alice', 'Passe la largeur à 180 cm.')).status).toBe(200);
    expect((await ask('alice', 'Passe la largeur à 180 cm.')).code).toBe('assistant_quota_reached');
    expect((await ask('bob', 'Passe la largeur à 180 cm.')).status).toBe(200);
    expect((await admin('PUT', `/v1/admin/organizations/${orgA}/ai-limits`, 'admin', { assistant: -1, renders: 0 })).status).toBe(400);
  });

  it('moves the ceiling only with a reason, and the pause follows', async () => {
    await ask('alice', 'Passe la largeur à 180 cm.');
    expect((await admin('PUT', '/v1/admin/ai/ceiling', 'admin', { ceilingUsd: 0.005, reason: '' })).status).toBe(400);
    const lowered = await admin('PUT', '/v1/admin/ai/ceiling', 'admin', { ceilingUsd: 0.005, reason: 'essai du plafond' });
    expect(aiBudgetSchema.parse(lowered.body)).toMatchObject({ ceilingUsd: 0.005, paused: true });
    expect((await ask('bob', 'Passe la largeur à 180 cm.')).code).toBe('assistant_paused');
    await admin('PUT', '/v1/admin/ai/ceiling', 'admin', { ceilingUsd: 50, reason: 'reprise après essai' });
    expect((await ask('bob', 'Passe la largeur à 180 cm.')).status).toBe(200);
  });

  it('answers "not found" to anyone but the administrator', async () => {
    expect((await admin('GET', '/v1/admin/ai', 'alice')).status).toBe(404);
    expect((await admin('PUT', `/v1/admin/organizations/${orgA}/ai-limits`, 'alice', { assistant: 1000, renders: 1000 })).status).toBe(404);
    expect((await admin('PUT', '/v1/admin/ai/ceiling', 'bob', { ceilingUsd: 1000, reason: 'plus de budget' })).status).toBe(404);
  });
});

describe('assistant on an imported file: materials only (EF-33)', () => {
  const assetSheet = {
    name: 'bibliotheque trame',
    parts: [
      { id: 'g1', name: 'Caisson', count: 12, material: null },
      { id: 'g2', name: 'Porte', count: 3, material: 'Chêne clair' },
    ],
    materials: [
      { id: 'walnut', label: 'Noyer huilé' },
      { id: 'laque-noire', label: 'Laque noire' },
    ],
  };
  const materials = async (token: string, request: string, assistant: Assistant = spy, sheetOverride: unknown = assetSheet) => {
    key += 1;
    const response = await app(assistant).request('/v1/workshop/assistant/materials', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ sheet: sheetOverride, request, idempotencyKey: `matieres-${String(key).padStart(4, '0')}` }),
    });
    const body: unknown = await response.json();
    return { status: response.status, ok: response.ok ? assistantEditResponseSchema.parse(body) : null, code: (body as { error?: { code?: string } }).error?.code };
  };

  it('returns a plan made of part materials and counts the request', async () => {
    const reply = await materials('alice', 'Passe-la en noyer huilé et monte-la à 2,30 m');
    expect(reply.status).toBe(200);
    expect(reply.ok?.plan.operations).toEqual([
      { op: 'set_part_material', part: 'g1', material: 'walnut' },
      { op: 'set_part_material', part: 'g2', material: 'walnut' },
    ]);
    expect(reply.ok?.usage.used).toBe(1);
    expect(Object.keys(seenMaterials[0] ?? {}).sort()).toEqual(['request', 'sheet']);
  });

  it('never lets a dimension through, whatever the provider answers, and does not count that failure', async () => {
    const rogue: Assistant = {
      proposeEdit: mockAssistant.proposeEdit,
      proposeMaterials: async () => ({
        ok: true,
        plan: { outcome: 'apply', operations: [{ op: 'set_part_material', part: 'g1', material: 'walnut' }, { op: 'set_param', key: 'h', mode: 'absolute', value: 230, unit: 'cm' }], message: 'Hauteur 230 cm.' },
        usage: { model: 'claude-sonnet-5-6', inputTokens: 900, outputTokens: 80, costUsd: 0.0026 },
      }),
    };
    const reply = await materials('alice', 'monte-la à 2,30 m', rogue);
    expect(reply.status).toBe(503);
    expect(reply.code).toBe('assistant_unavailable');
    expect((await status('alice'))?.usage.used).toBe(0);
  });

  it('refuses a sheet that carries dimensions or more than part names and materials', async () => {
    expect((await materials('alice', 'en noyer huilé', spy, { ...assetSheet, dimensions: { width: 1.8 } })).status).toBe(400);
    expect((await materials('alice', 'en noyer huilé', spy, { ...assetSheet, parts: [] })).status).toBe(400);
    expect((await materials('bob', 'matière inconnue')).ok?.plan.outcome).toBe('clarify');
  });
});
