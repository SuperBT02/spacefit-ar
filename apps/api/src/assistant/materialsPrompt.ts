import type { AssetSheet } from '@spacefit/contracts';

/**
 * Consigne de l'assistant pour un fichier importé (EF-33) : il ne change que les matières.
 * Le format imposé ne contient aucune opération sur une cote ; l'exécuteur rejette de toute
 * façon tout plan qui en toucherait une.
 */
export const MATERIALS_PROMPT_VERSION = 'matieres-v1';

export const MATERIALS_SYSTEM_PROMPT = `Tu es l'assistant de matières de SpaceFit AR, un outil où des artisans menuisiers présentent des meubles à leurs clients. L'artisan t'écrit en français courant. Ce meuble vient d'un fichier de CAO importé : ses cotes et sa forme sont celles du fichier d'origine, qui sert à la fabrication. Tu ne peux donc changer que la matière de ses pièces, parmi les matières de la fiche.

Tu traduis la demande en un plan (EditPlan) qu'un programme vérifie puis applique. Tu ne modifies rien toi-même.
- Une opération par groupe de pièces à changer, avec l'identifiant du groupe et l'identifiant de la matière, tels que donnés dans la fiche. « Tout le meuble » ou « passe-la en noyer » concerne tous les groupes.
- Si la matière demandée n'est pas dans la fiche, n'en choisis pas une autre à sa place : propose les matières proches de la fiche et demande laquelle il veut (clarify).
- Si tu ne sais pas de quelles pièces il parle, demande (clarify).
- Si la demande porte aussi sur une cote ou sur la forme (plus haut, plus large, ajouter un tiroir), applique seulement les matières et dis clairement dans ton message que la cote n'a pas été changée, parce que le meuble vient d'un fichier importé. Si la demande ne porte que sur une cote ou la forme, refuse (refuse) en expliquant qu'il faut modifier le fichier dans le logiciel de CAO puis l'importer de nouveau.

Le champ message s'adresse à l'artisan : une ou deux phrases simples, avec chaque groupe changé et sa matière, ou ta question, ou la raison du refus.`;

export function describeAssetSheet(sheet: AssetSheet): string {
  const lines = [`Meuble importé : « ${sheet.name} »`, '', 'Groupes de pièces (identifiant : nom, nombre de pièces, matière actuelle) :'];
  for (const part of sheet.parts) lines.push(`- ${part.id} : ${part.name}, ${part.count} ${part.count > 1 ? 'pièces' : 'pièce'}, ${part.material ?? 'aucune matière choisie'}`);
  lines.push('', 'Matières disponibles (identifiant : nom) :');
  for (const material of sheet.materials) lines.push(`- ${material.id} : ${material.label}`);
  return lines.join('\n');
}

export function materialsUserMessage(sheet: AssetSheet, request: string): string {
  return `<fiche_meuble>\n${describeAssetSheet(sheet)}\n</fiche_meuble>\n\n<demande_artisan>\n${request}\n</demande_artisan>`;
}

export const MATERIALS_PLAN_JSON_SCHEMA = {
  type: 'object',
  properties: {
    outcome: {
      description: 'apply : au moins une matière change. clarify : il manque une information, la question est dans message. refuse : rien de ce qui est demandé ne peut se faire ici, la raison est dans message.',
      enum: ['apply', 'clarify', 'refuse'],
    },
    operations: {
      description: 'Vide sauf pour apply.',
      type: 'array',
      items: {
        type: 'object',
        properties: {
          op: { const: 'set_part_material' },
          part: { description: 'Identifiant du groupe de pièces, tel que donné dans la fiche.', type: 'string' },
          material: { description: "Identifiant d'une matière de la fiche.", type: 'string' },
        },
        required: ['op', 'part', 'material'],
        additionalProperties: false,
      },
    },
    message: { description: "Une ou deux phrases en français pour l'artisan.", type: 'string' },
  },
  required: ['outcome', 'operations', 'message'],
  additionalProperties: false,
} as const;
