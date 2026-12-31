import { describe, expect, it } from 'vitest';
import { claudeAssistant, costUsd, mockAssistant, type EditQuestion } from './assistant';
import { describeSheet, userMessage } from './prompt';

const sheet: EditQuestion['sheet'] = {
  kind: 'Bibliothèque sur-mesure',
  name: 'Trame',
  params: [
    { key: 'l', label: 'Largeur', kind: 'length', value: 160, min: 60, max: 240, step: 1 },
    { key: 'h', label: 'Hauteur', kind: 'length', value: 76.5, min: 70, max: 78, step: 0.5 },
    { key: 't', label: 'Travées', kind: 'count', value: 3, min: 2, max: 5 },
    { key: 'portes', label: 'Portes basses', kind: 'toggle', value: 1, min: 0, max: 1 },
  ],
  rules: ['Chaque travée doit faire entre 25 et 90 cm de large.'],
  finishes: [
    { id: 'chene-argile', label: 'Chêne et argile' },
    { id: 'noyer-noir', label: 'Noyer et noir' },
  ],
  finishId: 'chene-argile',
};

const plan = { outcome: 'apply', operations: [{ op: 'set_param', key: 'l', mode: 'absolute', value: 180, unit: 'cm' }], message: 'Largeur 180 cm.' };
const reply = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const answer = (text: string, stop = 'end_turn'): unknown => ({ stop_reason: stop, content: [{ type: 'text', text }], usage: { input_tokens: 2480, output_tokens: 150 } });

describe('fiche du meuble', () => {
  it('donne à l’IA les réglages, les bornes, les règles et les finitions, en français', () => {
    const text = describeSheet(sheet);
    expect(text).toContain('Meuble : Bibliothèque sur-mesure « Trame »');
    expect(text).toContain('- l : Largeur = 160 cm, de 60 à 240 cm, par pas de 1 cm');
    expect(text).toContain('- h : Hauteur = 76,5 cm, de 70 à 78 cm, par pas de 0,5 cm');
    expect(text).toContain('- t : Travées = 3, de 2 à 5 (nombre entier)');
    expect(text).toContain('- portes : Portes basses = oui (1) (bascule 0 ou 1)');
    expect(text).toContain('- chene-argile : Chêne et argile (actuelle)');
  });

  it('joint la demande d’origine quand l’artisan répond à une question', () => {
    expect(userMessage(sheet, 'Ajoute 10 à la largeur.')).toMatch(/<demande_artisan>\nAjoute 10 à la largeur\.\n<\/demande_artisan>$/);
    const followUp = userMessage(sheet, '10 cm', 'Ajoute 10 à la largeur.');
    expect(followUp).toContain('<demande_artisan>\nAjoute 10 à la largeur.\n</demande_artisan>');
    expect(followUp).toMatch(/<precision_artisan>\n10 cm\n<\/precision_artisan>$/);
  });
});

describe('claudeAssistant', () => {
  it('envoie la consigne, la fiche et le format imposé, et rend le plan avec son coût réel', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const assistant = claudeAssistant({
      apiKey: 'test-key',
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return reply(answer(JSON.stringify(plan)));
      },
    });
    const result = await assistant.proposeEdit({ sheet, request: 'Passe la largeur à 180 cm.' });
    expect(result).toEqual({ ok: true, plan, usage: { model: 'claude-sonnet-5-6', inputTokens: 2480, outputTokens: 150, costUsd: 0.00646 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://api.anthropic.com/v1/messages');
    const body = JSON.parse(String(calls[0]?.init.body)) as { model: string; system: string; messages: { content: string }[]; output_config: { format: { type: string } } };
    expect(body.model).toBe('claude-sonnet-5-6');
    expect(body.system).toContain('assistant de cotes');
    expect(body.messages[0]?.content).toContain('Passe la largeur à 180 cm.');
    expect(body.output_config.format.type).toBe('json_schema');
    expect(new Headers(calls[0]?.init.headers).get('x-api-key')).toBe('test-key');
  });

  it('retente une fois une réponse illisible, puis échoue sans plan', async () => {
    let sent = 0;
    const assistant = claudeAssistant({
      apiKey: 'k',
      fetch: async () => {
        sent += 1;
        return reply(answer(sent === 1 ? '{"outcome":' : JSON.stringify(plan)));
      },
    });
    const recovered = await assistant.proposeEdit({ sheet, request: 'x' });
    expect(recovered.ok).toBe(true);
    expect(recovered.usage?.inputTokens).toBe(4960);
    expect(sent).toBe(2);

    const broken = claudeAssistant({ apiKey: 'k', fetch: async () => reply(answer(JSON.stringify({ ...plan, operations: [{ op: 'run_script' }] }))) });
    expect(await broken.proposeEdit({ sheet, request: 'x' })).toMatchObject({ ok: false, reason: 'unreadable' });
  });

  it('rend un échec propre quand le service refuse, coupe ou ne répond pas', async () => {
    expect(await claudeAssistant({ apiKey: 'k', fetch: async () => reply({ error: 'x' }, 529) }).proposeEdit({ sheet, request: 'x' })).toEqual({ ok: false, reason: 'unavailable', usage: null });
    expect(
      await claudeAssistant({
        apiKey: 'k',
        fetch: async () => {
          throw new Error('réseau');
        },
      }).proposeEdit({ sheet, request: 'x' }),
    ).toEqual({ ok: false, reason: 'unavailable', usage: null });
    expect(await claudeAssistant({ apiKey: 'k', fetch: async () => reply(answer('', 'refusal')) }).proposeEdit({ sheet, request: 'x' })).toMatchObject({ ok: false, reason: 'refused' });
    expect(await claudeAssistant({ apiKey: 'k', fetch: async () => reply(answer(JSON.stringify(plan), 'max_tokens')) }).proposeEdit({ sheet, request: 'x' })).toMatchObject({ ok: false, reason: 'unreadable' });
  });

  it('ignore un modèle sans tarif connu', async () => {
    let model = '';
    const assistant = claudeAssistant({
      apiKey: 'k',
      model: 'modele-inconnu',
      fetch: async (_url, init) => {
        model = (JSON.parse(String(init?.body)) as { model: string }).model;
        return reply(answer(JSON.stringify(plan)));
      },
    });
    await assistant.proposeEdit({ sheet, request: 'x' });
    expect(model).toBe('claude-sonnet-5-6');
    expect(costUsd('claude-opus-5-6', 1_000_000, 1_000_000)).toBe(24);
  });
});

describe('mockAssistant', () => {
  it('rend la réponse enregistrée d’une demande de l’essai, une question sinon, et joue une panne', async () => {
    expect(await mockAssistant.proposeEdit({ sheet, request: 'Passe la largeur à 180 cm.' })).toMatchObject({ ok: true, plan: { outcome: 'apply' } });
    expect(await mockAssistant.proposeEdit({ sheet, request: 'Ajoute 10 à la largeur.' })).toMatchObject({ ok: true, plan: { outcome: 'clarify' } });
    expect(await mockAssistant.proposeEdit({ sheet, request: 'autre chose' })).toMatchObject({ ok: true, plan: { outcome: 'clarify' } });
    expect(await mockAssistant.proposeEdit({ sheet, request: 'panne' })).toEqual({ ok: false, reason: 'unavailable', usage: null });
  });
});
