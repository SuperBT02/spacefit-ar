import {
  guestProjectSchema,
  listQuotesResponseSchema,
  publicQuoteSchema,
  publicShowcaseItemResponseSchema,
  publicShowcaseSchema,
  replyQuoteResponseSchema,
  showcaseItemSchema,
  showcaseListResponseSchema,
  workshopMaterialsSchema,
} from '@spacefit/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import type { Invitation, QuoteNotice, QuoteReply } from './mailer';
import { MemoryBackend } from './testing/memoryBackend';
import { bookcase } from './testing/projectFlow';

const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'alice@atelier-a.test' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@atelier-b.test' };
const SONIA = { id: 'dddddddd-0000-4000-8000-000000000004', email: 'sonia@example.test' };

const OPTIONS = { bois: { label: 'Bois', options: [{ material: 'oak' }, { material: 'walnut', finish: 'huile' }] } };

let backend: MemoryBackend;
let app: ReturnType<typeof createApp>;
let notices: QuoteNotice[];
let replies: QuoteReply[];
let invitations: Invitation[];

function call(method: string, path: string, token?: string, body?: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

/** Atelier d'Alice avec une bibliothèque synchronisée, publiée avec deux bois au choix. */
async function publish(extra: Record<string, unknown> = {}): Promise<string> {
  expect((await call('PUT', '/v1/creations/c_biblio', 'alice', { baseRevision: 0, document: bookcase('c_biblio') })).status).toBe(201);
  const published = await call('POST', '/v1/showcase/items', 'alice', { creationId: 'c_biblio', name: 'Bibliothèque Trame', description: 'Chêne', materialOptions: OPTIONS, ...extra });
  expect(published.status).toBe(201);
  return showcaseItemSchema.parse(await published.json()).id;
}

const REQUEST = { name: 'Sonia Mansour', email: 'Sonia@Example.test', message: 'En 220 cm si possible.', space: { width: 2.3, depth: 0.4, height: 2.5 }, selection: { bois: 1 } };

beforeEach(() => {
  backend = new MemoryBackend();
  for (const [token, user] of [['alice', ALICE], ['bob', BOB], ['sonia', SONIA]] as const) backend.addUser(token, user);
  backend.seedOrganization(ALICE, 'Atelier A', 'atelier-a');
  backend.seedOrganization(BOB, 'Atelier B', 'atelier-b');
  notices = [];
  replies = [];
  invitations = [];
  app = createApp(backend, {
    allowedOrigins: [],
    webUrl: 'https://app.example.test',
    mailer: {
      sendInvitation: async (message) => (invitations.push(message), 'sent'),
      sendWorkshopReady: async () => 'skipped',
      sendQuoteNotice: async (message) => (notices.push(message), 'sent'),
      sendQuoteReply: async (message) => (replies.push(message), 'sent'),
    },
  });
});

describe('public showcase', () => {
  it('shows a visitor only what an active workshop published, with dimensions measured by the API', async () => {
    const itemId = await publish();
    const showcase = publicShowcaseSchema.parse(await (await call('GET', '/public/showcases/atelier-a')).json());
    expect(showcase).toMatchObject({ name: 'Atelier A', items: [{ id: itemId, name: 'Bibliothèque Trame', dimensions: { width: 2.12, depth: 0.34, height: 2.36 } }] });
    expect(publicShowcaseSchema.parse(await (await call('GET', '/public/showcases/atelier-b')).json()).items).toEqual([]);

    const item = publicShowcaseItemResponseSchema.parse(await (await call('GET', `/public/showcases/atelier-a/items/${itemId}`)).json());
    expect(item.item.document).toMatchObject({ id: 'c_biblio' });
    expect(backend.showcaseViews.get(showcase.items[0] ? [...backend.organizations.values()].find((org) => org.slug === 'atelier-a')?.id ?? '' : '')).toBe(1);

    // Sous l'adresse d'un autre atelier, sous une adresse inconnue ou mal formée : rien.
    expect((await call('GET', `/public/showcases/atelier-b/items/${itemId}`)).status).toBe(404);
    expect((await call('GET', '/public/showcases/inconnu')).status).toBe(404);
    expect((await call('GET', '/public/showcases/Pas%20Bon')).status).toBe(404);
  });

  it('hides a withdrawn item, hidden dimensions and a suspended workshop', async () => {
    const itemId = await publish({ showDimensions: false });
    const visible = publicShowcaseSchema.parse(await (await call('GET', '/public/showcases/atelier-a')).json());
    expect(visible.items[0]?.dimensions).toBeNull();

    expect((await call('DELETE', `/v1/showcase/items/${itemId}`, 'alice')).status).toBe(200);
    expect((await call('GET', `/public/showcases/atelier-a/items/${itemId}`)).status).toBe(404);
    expect(publicShowcaseSchema.parse(await (await call('GET', '/public/showcases/atelier-a')).json()).items).toEqual([]);

    [...backend.organizations.values()].find((org) => org.slug === 'atelier-a')!.status = 'suspended';
    expect((await call('GET', '/public/showcases/atelier-a')).status).toBe(404);
  });

  it('keeps the published copy when the creation changes afterwards', async () => {
    const itemId = await publish();
    expect((await call('PUT', '/v1/creations/c_biblio', 'alice', { baseRevision: 1, document: bookcase('c_biblio', 3) })).status).toBe(200);
    const item = publicShowcaseItemResponseSchema.parse(await (await call('GET', `/public/showcases/atelier-a/items/${itemId}`)).json());
    expect(item.item.dimensions?.width).toBe(2.12);
    const list = showcaseListResponseSchema.parse(await (await call('GET', '/v1/showcase', 'alice')).json());
    expect(list.items[0]?.creationRevision).toBe(1);
  });

  it('enforces the limit of published items set by the administrator', async () => {
    [...backend.organizations.values()].find((org) => org.slug === 'atelier-a')!.limits.showcase = 1;
    await publish();
    expect((await call('PUT', '/v1/creations/c_table', 'alice', { baseRevision: 0, document: bookcase('c_table') })).status).toBe(201);
    const refused = await call('POST', '/v1/showcase/items', 'alice', { creationId: 'c_table', name: 'Table' });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: 'limit_reached' } });
    // Mettre à jour le meuble déjà publié reste possible.
    expect((await call('POST', '/v1/showcase/items', 'alice', { creationId: 'c_biblio', name: 'Bibliothèque' })).status).toBe(201);
  });

  it('refuses to publish for another workshop or without a session', async () => {
    await publish();
    expect((await call('POST', '/v1/showcase/items', 'bob', { creationId: 'c_biblio', name: 'Copie' })).status).toBe(409);
    expect((await call('GET', '/v1/showcase')).status).toBe(401);
    expect((await call('POST', '/v1/showcase/items', 'alice', { creationId: 'c_biblio', name: 'X', materialOptions: { bois: { label: 'Bois', options: [] } } })).status).toBe(400);
  });
});

describe('quote requests', () => {
  it('goes from a visitor’s request to the workshop’s quote, with no price anywhere else', async () => {
    const itemId = await publish();
    const sent = await call('POST', `/public/showcases/atelier-a/items/${itemId}/quotes`, undefined, REQUEST);
    expect(sent.status).toBe(201);
    expect(await sent.json()).toEqual({ ok: true });
    expect(notices).toMatchObject([{ to: 'alice@atelier-a.test', requesterName: 'Sonia Mansour', link: 'https://app.example.test/#/demandes' }]);

    const quotes = listQuotesResponseSchema.parse(await (await call('GET', '/v1/quotes', 'alice')).json()).quotes;
    expect(quotes).toMatchObject([{ email: 'sonia@example.test', status: 'new', materialSelection: { bois: { material: 'walnut', finish: 'huile' } }, space: { width: 2.3 } }]);
    const quoteId = quotes[0]?.id ?? '';

    const replied = replyQuoteResponseSchema.parse(
      await (await call('POST', `/v1/quotes/${quoteId}/reply`, 'alice', { message: 'Faisable en 220 cm.', amount: '1 850 DT', leadTime: '4 semaines', validUntil: '2027-01-28' })).json(),
    );
    expect(replied).toMatchObject({ mail: 'sent', invitation: 'not_requested', link: null, quote: { status: 'answered', projectId: null } });
    expect(replies).toHaveLength(1);
    const token = replies[0]?.link.split('/#/devis/')[1] ?? '';

    const seen = publicQuoteSchema.parse(await (await call('GET', `/public/quotes/${token}`)).json());
    expect(seen).toMatchObject({ workshop: 'Atelier A', itemName: 'Bibliothèque Trame', reply: { amount: '1 850 DT', leadTime: '4 semaines', validUntil: '2027-01-28' } });
    expect(seen).not.toHaveProperty('email');
    expect((await call('GET', '/public/quotes/un-jeton-invente-de-longueur-suffisante')).status).toBe(404);
  });

  it('invites the requester on demand: a project in their name, with real-size trial', async () => {
    const itemId = await publish();
    await call('POST', `/public/showcases/atelier-a/items/${itemId}/quotes`, undefined, REQUEST);
    const quoteId = listQuotesResponseSchema.parse(await (await call('GET', '/v1/quotes', 'alice')).json()).quotes[0]?.id ?? '';
    const replied = replyQuoteResponseSchema.parse(await (await call('POST', `/v1/quotes/${quoteId}/reply`, 'alice', { message: 'Venez l’essayer.', invite: true })).json());
    expect(replied.invitation).toBe('invited');
    expect(replied.quote.projectId).not.toBeNull();
    expect(invitations).toMatchObject([{ to: 'sonia@example.test', projectTitle: 'Bibliothèque Trame' }]);

    // La cliente, connectée avec l'adresse de sa demande, voit le projet et sa première version.
    const project = guestProjectSchema.parse(await (await call('GET', `/v1/guest/projects/${replied.quote.projectId}`, 'sonia')).json());
    expect(project.variants[0]?.version.number).toBe(1);
    // Une seconde réponse n'ouvre pas un second projet.
    const again = replyQuoteResponseSchema.parse(await (await call('POST', `/v1/quotes/${quoteId}/reply`, 'alice', { message: 'Précision.', invite: true })).json());
    expect(again.quote.projectId).toBe(replied.quote.projectId);
    expect(backend.projects.size).toBe(1);
  });

  it('refuses a material that is not offered, a bad address, a bot and too many requests', async () => {
    const itemId = await publish();
    const path = `/public/showcases/atelier-a/items/${itemId}/quotes`;
    expect((await call('POST', path, undefined, { ...REQUEST, selection: { bois: 7 } })).status).toBe(400);
    expect((await call('POST', path, undefined, { ...REQUEST, selection: { pieds: 0 } })).status).toBe(400);
    expect((await call('POST', path, undefined, { ...REQUEST, email: 'pas-une-adresse' })).status).toBe(400);
    // Champ piège rempli : réponse identique, rien d'enregistré, aucun e-mail.
    expect((await call('POST', path, undefined, { ...REQUEST, website: 'https://spam.example' })).status).toBe(201);
    expect(backend.quotes.size).toBe(0);
    for (let index = 0; index < 5; index += 1) expect((await call('POST', path, undefined, REQUEST)).status).toBe(201);
    const blocked = await call('POST', path, undefined, REQUEST);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ error: { code: 'too_many_requests' } });
  });

  it('keeps one workshop’s requests away from another', async () => {
    const itemId = await publish();
    await call('POST', `/public/showcases/atelier-a/items/${itemId}/quotes`, undefined, REQUEST);
    const quoteId = [...backend.quotes.keys()][0] ?? '';
    expect(listQuotesResponseSchema.parse(await (await call('GET', '/v1/quotes', 'bob')).json()).quotes).toEqual([]);
    expect((await call('POST', `/v1/quotes/${quoteId}/reply`, 'bob', { message: 'Moins cher chez moi.' })).status).toBe(404);
    expect((await call('POST', `/v1/quotes/${quoteId}/archive`, 'bob')).status).toBe(404);
    expect((await call('DELETE', `/v1/showcase/items/${itemId}`, 'bob')).status).toBe(404);
    expect((await call('POST', `/v1/quotes/${quoteId}/archive`, 'alice')).status).toBe(200);
    expect(replies).toHaveLength(0);
  });

  it('does not accept requests on an item that turned them off', async () => {
    const itemId = await publish({ acceptQuotes: false });
    expect((await call('POST', `/public/showcases/atelier-a/items/${itemId}/quotes`, undefined, REQUEST)).status).toBe(404);
  });

  describe('workshop materials', () => {
    const palette = { materials: [{ material: 'noyer', label: 'Noyer d’Amérique' }, { material: 'hetre', label: null }] };

    it('keeps one palette per workshop, readable and writable by its members only', async () => {
      expect(workshopMaterialsSchema.parse(await (await call('GET', '/v1/workshop/materials', 'alice')).json()).materials).toEqual([]);
      const saved = await call('PUT', '/v1/workshop/materials', 'alice', palette);
      expect(saved.status).toBe(200);
      expect(workshopMaterialsSchema.parse(await saved.json())).toEqual(palette);
      expect(workshopMaterialsSchema.parse(await (await call('GET', '/v1/workshop/materials', 'bob')).json()).materials).toEqual([]);
      expect((await call('GET', '/v1/workshop/materials')).status).toBe(401);
    });

    it('refuses a material the engine does not know, a duplicate and a long list', async () => {
      expect((await call('PUT', '/v1/workshop/materials', 'alice', { materials: [{ material: 'bois-de-lune', label: null }] })).status).toBe(400);
      expect((await call('PUT', '/v1/workshop/materials', 'alice', { materials: [palette.materials[1], palette.materials[1]] })).status).toBe(400);
      expect((await call('PUT', '/v1/workshop/materials', 'alice', { materials: Array.from({ length: 81 }, () => ({ material: 'hetre', label: null })) })).status).toBe(400);
      expect((await call('PUT', '/v1/workshop/materials', 'alice', { materials: [{ material: 'toString', label: null }] })).status).toBe(400);
    });

    it('only lets a published piece offer materials from the palette, besides its own', async () => {
      await call('PUT', '/v1/workshop/materials', 'alice', palette);
      expect((await call('PUT', '/v1/creations/c_biblio', 'alice', { baseRevision: 0, document: bookcase('c_biblio') })).status).toBe(201);
      const offer = (options: { material: string }[]) => call('POST', '/v1/showcase/items', 'alice', { creationId: 'c_biblio', name: 'Bibliothèque', description: '', materialOptions: { bois: { label: 'Bois', options } } });
      const refused = await offer([{ material: 'oak' }, { material: 'wenge' }]);
      expect(refused.status).toBe(409);
      expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('material_not_in_palette');
      expect((await offer([{ material: 'oak' }, { material: 'noyer' }, { material: 'hetre' }])).status).toBe(201);
    });
  });
});
