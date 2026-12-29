import { z } from 'zod';

/**
 * Matière d'une partie de meuble, telle qu'elle voyage dans l'API. Une référence, pas un
 * rendu : ni rugosité ni texture ici, le moteur les déduit de la clé.
 */
export const materialRefSchema = z.object({
  /** Clé stable de la matière : `oak`, `brushedSteel`, `thala-beige`… Les dix matières d'origine gardent leur identifiant. */
  material: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,39}$/),
  finish: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,39}$/).optional(),
  /** Teinte, pour une laque ou un tissu : `#rrggbb`. */
  tint: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});
export type MaterialRef = z.infer<typeof materialRefSchema>;

/** Une « partie » est la clé d'une matière dans le document (`MaterialId` : `bois`, `pieds`, `tissu`…). */
export const materialPartSchema = z.string().min(1).max(40);

/**
 * Matières qu'un artisan propose pour un meuble publié, par partie : 1 à 12 options, la
 * première par défaut. Une partie absente n'est pas modifiable par le client.
 */
export const materialOptionsSchema = z.record(
  materialPartSchema,
  z.object({ label: z.string().trim().min(1).max(40), options: z.array(materialRefSchema).min(1).max(12) }),
);
export type MaterialOptions = z.infer<typeof materialOptionsSchema>;

/** Choix du client dans une demande : par partie, l'indice de l'option retenue. */
export const materialSelectionSchema = z.record(materialPartSchema, z.number().int().min(0).max(11));
export type MaterialSelection = z.infer<typeof materialSelectionSchema>;

/** Matière résolue par partie, enregistrée avec la demande : la liste peut changer ensuite. */
export const resolvedMaterialsSchema = z.record(materialPartSchema, materialRefSchema);
export type ResolvedMaterials = z.infer<typeof resolvedMaterialsSchema>;
