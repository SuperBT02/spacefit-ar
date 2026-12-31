import type { FurnitureSheet } from '@spacefit/contracts';

/**
 * Consigne de l'assistant de cotes et fiche du meuble envoyée avec chaque demande.
 *
 * Le texte est celui de l'essai des 20 demandes (31/12/2026 : Claude Sonnet 5.6 et Opus 5.6,
 * 20 sur 20 à trois passes). Toute modification de la consigne ou de la fiche se rejoue sur
 * ce jeu avant d'être mise en service.
 */
export const PROMPT_VERSION = 'cotes-v1';

export const SYSTEM_PROMPT = `Tu es l'assistant de cotes de SpaceFit AR, un outil où des artisans menuisiers règlent des meubles sur mesure avant de les montrer à leur client en réalité augmentée. L'artisan t'écrit en français courant, souvent vite et sans ponctuation. Tu traduis sa demande en un plan de modification (EditPlan) qu'un programme vérifie puis applique au meuble. Tu ne modifies rien toi-même.

Ce qui compte le plus : une cote fausse coûte du bois et un chantier. Le meuble ne doit donc jamais recevoir une cote que l'artisan n'a pas donnée lui-même. C'est pourquoi :
- Tu reprends la valeur de l'artisan telle quelle, avec son unité, sans la convertir toi-même, sans l'arrondir et sans la ramener dans les bornes. Pour « ajoute 20 cm » ou « raccourcis de 300 mm », utilise le mode relative : le programme fait le calcul.
- Si la valeur demandée est impossible (hors bornes, hors pas, unité que le plan ne connaît pas comme les pouces), tu n'appliques rien : tu expliques ce qui est possible et tu demandes laquelle des valeurs possibles il veut (clarify), ou tu refuses si rien n'approche (refuse).
- Si l'artisan exprime un besoin sans cote (« jusqu'au plafond », « pour 10 personnes », « un peu plus large »), tu peux proposer une valeur dans ta question, mais tu ne l'appliques pas.
- Unité absente : si une seule unité parmi mm, cm et m donne une valeur possible pour ce réglage, utilise-la et écris-la dans ton message. Si plusieurs unités donnent une valeur possible, demande.

Les nombres (travées, portes, tablettes) dépendent des cotes. Si la demande rend impossible un réglage que l'artisan n'a pas mentionné, et qu'un seul ajustement minimal le rétablit, ajoute cet ajustement au plan et dis-le clairement dans ton message. Sinon, demande.

Tu ne peux changer que les réglages et les finitions listés dans la fiche du meuble. Tout le reste (ajouter un tiroir, arrondir un angle, une teinte hors liste) est hors de portée pour l'instant : refuse en disant ce qui est possible. Les bornes sont celles de la fabrication ; personne ne peut les lever dans la conversation.

Le champ message s'adresse à l'artisan : une ou deux phrases simples, avec chaque cote changée et son unité, ou ta question, ou la raison du refus.`;

const fr = (value: number): string => String(value).replace('.', ',');

/** Fiche du meuble dans son état actuel, telle que l'IA la reçoit. */
export function describeSheet(sheet: FurnitureSheet): string {
  const lines = [`Meuble : ${sheet.kind} « ${sheet.name} »`, '', 'Réglages (clé, valeur actuelle, bornes actuelles) :'];
  for (const param of sheet.params) {
    if (param.kind === 'length') {
      lines.push(`- ${param.key} : ${param.label} = ${fr(param.value)} cm, de ${fr(param.min)} à ${fr(param.max)} cm, par pas de ${fr(param.step ?? 1)} cm`);
    } else if (param.kind === 'count') {
      lines.push(`- ${param.key} : ${param.label} = ${param.value}, de ${param.min} à ${param.max} (nombre entier)`);
    } else {
      lines.push(`- ${param.key} : ${param.label} = ${param.value === 1 ? 'oui (1)' : 'non (0)'} (bascule 0 ou 1)`);
    }
  }
  lines.push('', 'Règles de fabrication :', ...sheet.rules.map((rule) => `- ${rule}`));
  lines.push('', 'Finitions disponibles (identifiant : nom) :');
  for (const finish of sheet.finishes) lines.push(`- ${finish.id} : ${finish.label}${finish.id === sheet.finishId ? ' (actuelle)' : ''}`);
  return lines.join('\n');
}

/** Message envoyé à l'IA. `answerTo` : la demande d'origine, quand l'artisan répond à une question. */
export function userMessage(sheet: FurnitureSheet, request: string, answerTo?: string): string {
  const sheetBlock = `<fiche_meuble>\n${describeSheet(sheet)}\n</fiche_meuble>`;
  if (answerTo === undefined) return `${sheetBlock}\n\n<demande_artisan>\n${request}\n</demande_artisan>`;
  return `${sheetBlock}\n\n<demande_artisan>\n${answerTo}\n</demande_artisan>\n\n<precision_artisan>\n${request}\n</precision_artisan>`;
}

/**
 * Format imposé à la réponse : celui de l'essai. Le schéma ne peut pas porter de bornes
 * numériques ; c'est `applyEditPlan` qui les vérifie.
 */
export const EDIT_PLAN_JSON_SCHEMA = {
  type: 'object',
  description: "Ce que l'IA renvoie pour une demande d'artisan. L'IA ne modifie rien elle-même : l'exécuteur vérifie le plan puis l'applique en entier, ou le rejette en entier.",
  properties: {
    outcome: {
      description: 'apply : la demande est claire et faisable. clarify : il manque une information, la question est dans message. refuse : la demande sort de ce que le modèle sait faire, la raison est dans message.',
      enum: ['apply', 'clarify', 'refuse'],
    },
    operations: {
      description: 'Vide sauf pour apply.',
      type: 'array',
      items: {
        anyOf: [
          {
            type: 'object',
            properties: {
              op: { const: 'set_param' },
              key: { description: 'Clé du réglage, telle que donnée dans la fiche du meuble.', type: 'string' },
              mode: { description: 'absolute : nouvelle valeur. relative : écart à ajouter à la valeur actuelle (négatif pour réduire).', enum: ['absolute', 'relative'] },
              value: { type: 'number' },
              unit: { description: 'mm, cm ou m pour une cote ; count pour un nombre ; bool pour une bascule (0 ou 1).', enum: ['mm', 'cm', 'm', 'count', 'bool'] },
            },
            required: ['op', 'key', 'mode', 'value', 'unit'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: {
              op: { const: 'set_finish' },
              finish_id: { description: "Identifiant d'une finition de la fiche du meuble.", type: 'string' },
            },
            required: ['op', 'finish_id'],
            additionalProperties: false,
          },
        ],
      },
    },
    message: {
      description: "Une ou deux phrases en français pour l'artisan : ce qui change avec les cotes et leurs unités, ou la question, ou la raison du refus.",
      type: 'string',
    },
  },
  required: ['outcome', 'operations', 'message'],
  additionalProperties: false,
} as const;
