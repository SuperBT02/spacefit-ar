import { editPlanSchema, type EditPlan, type FurnitureSheet } from '@spacefit/contracts';
import { EDIT_PLAN_JSON_SCHEMA, SYSTEM_PROMPT, userMessage } from './prompt';
import { RECORDED_PLANS } from './recorded';

/**
 * Assistant de cotes (EF-30 à EF-32). Les routes ne connaissent que ce port : Claude quand une
 * clé est configurée, des réponses enregistrées en mode simulé. La clé ne vit que côté serveur
 * (`.dev.vars` en local, secret Cloudflare ensuite) : le navigateur n'appelle jamais Claude.
 *
 * Ce qui part chez Anthropic : la phrase de l'artisan et la fiche du meuble. Rien d'autre.
 */

export interface EditQuestion {
  sheet: FurnitureSheet;
  request: string;
  /** Demande d'origine, quand l'artisan répond à une question de l'assistant. */
  answerTo?: string | undefined;
}

export interface AssistantUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Coût de l'appel en dollars, d'après les jetons comptés par l'API et le tarif du modèle. */
  costUsd: number;
}

/** `failed` : pas de plan exploitable ; la demande n'est alors pas décomptée (EF-34). */
export type AssistantReply = { ok: true; plan: EditPlan; usage: AssistantUsage } | { ok: false; reason: 'unavailable' | 'unreadable' | 'refused'; usage: AssistantUsage | null };

export interface Assistant {
  proposeEdit(question: EditQuestion): Promise<AssistantReply>;
}

/** Tarifs par million de jetons, en dollars (relevés le 29/12/2026). Un modèle absent d'ici ne peut pas être configuré. */
export const MODEL_PRICES: Readonly<Record<string, { input: number; output: number }>> = {
  'claude-sonnet-5-6': { input: 2, output: 10 },
  'claude-opus-5-6': { input: 4, output: 20 },
};

/** Modèle retenu par l'essai du 31/12/2026 : le moins cher qui réussit les 20 demandes trois fois de suite. */
export const DEFAULT_ASSISTANT_MODEL = 'claude-sonnet-5-6';

export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = MODEL_PRICES[model];
  if (!price) return 0;
  return Math.round(((inputTokens * price.input + outputTokens * price.output) / 1_000_000) * 1e6) / 1e6;
}

interface ClaudeConfig {
  apiKey: string;
  model?: string | undefined;
  fetch?: typeof fetch | undefined;
}

interface ClaudeResponse {
  stop_reason?: unknown;
  content?: unknown;
  usage?: { input_tokens?: unknown; output_tokens?: unknown };
}

const MAX_TOKENS = 16000;
const TIMEOUT_MS = 60_000;

function textOf(content: unknown): string | null {
  if (!Array.isArray(content)) return null;
  for (const block of content) {
    if (typeof block === 'object' && block !== null && 'type' in block && block.type === 'text' && 'text' in block && typeof block.text === 'string') return block.text;
  }
  return null;
}

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export function claudeAssistant(config: ClaudeConfig): Assistant {
  const send = config.fetch ?? fetch;
  const model = config.model !== undefined && config.model in MODEL_PRICES ? config.model : DEFAULT_ASSISTANT_MODEL;

  async function ask(question: EditQuestion): Promise<AssistantReply> {
    let response: Response;
    try {
      response = await send('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          max_tokens: MAX_TOKENS,
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: userMessage(question.sheet, question.request, question.answerTo) }],
          output_config: { effort: 'medium', format: { type: 'json_schema', schema: EDIT_PLAN_JSON_SCHEMA } },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      console.error(error);
      return { ok: false, reason: 'unavailable', usage: null };
    }
    if (!response.ok) {
      // Jamais le corps entier dans les journaux : il peut reprendre la demande.
      console.error(`claude: ${response.status}`);
      return { ok: false, reason: 'unavailable', usage: null };
    }
    const body = (await response.json()) as ClaudeResponse;
    const inputTokens = count(body.usage?.input_tokens);
    const outputTokens = count(body.usage?.output_tokens);
    const usage: AssistantUsage = { model, inputTokens, outputTokens, costUsd: costUsd(model, inputTokens, outputTokens) };
    if (body.stop_reason === 'refusal') return { ok: false, reason: 'refused', usage };
    const text = textOf(body.content);
    if (body.stop_reason !== 'end_turn' || text === null) return { ok: false, reason: 'unreadable', usage };
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return { ok: false, reason: 'unreadable', usage };
    }
    const plan = editPlanSchema.safeParse(raw);
    return plan.success ? { ok: true, plan: plan.data, usage } : { ok: false, reason: 'unreadable', usage };
  }

  return {
    // Une réponse illisible peut réussir au second envoi ; au-delà, la demande échoue sans être décomptée.
    async proposeEdit(question) {
      const first = await ask(question);
      if (first.ok || first.reason !== 'unreadable') return first;
      const second = await ask(question);
      if (second.usage === null || first.usage === null) return second;
      const usage: AssistantUsage = {
        model,
        inputTokens: first.usage.inputTokens + second.usage.inputTokens,
        outputTokens: first.usage.outputTokens + second.usage.outputTokens,
        costUsd: Math.round((first.usage.costUsd + second.usage.costUsd) * 1e6) / 1e6,
      };
      return { ...second, usage };
    },
  };
}

const MOCK_USAGE: AssistantUsage = { model: 'simulé', inputTokens: 0, outputTokens: 0, costUsd: 0 };

/**
 * Assistant SIMULÉ (`ASSISTANT_MODE=mock`) : aucun appel, aucune dépense. Il rend la réponse
 * enregistrée quand la demande est l'une des 20 de l'essai, et une question sinon. Le mot
 * « panne » dans la demande joue un échec, pour vérifier qu'il n'est pas décompté.
 */
export const mockAssistant: Assistant = {
  async proposeEdit({ request, answerTo }) {
    if (request.toLowerCase().includes('panne')) return { ok: false, reason: 'unavailable', usage: null };
    const plan = RECORDED_PLANS[answerTo ?? request];
    if (plan && answerTo === undefined) return { ok: true, plan, usage: MOCK_USAGE };
    return {
      ok: true,
      plan: { outcome: 'clarify', operations: [], message: 'Mode simulé : seules les 20 demandes de l’essai ont une réponse enregistrée. Reprenez l’une d’elles.' },
      usage: MOCK_USAGE,
    };
  },
};
