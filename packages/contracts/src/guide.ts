import { z } from 'zod';

/**
 * Guide de première connexion. Chaque clé désigne un guide : `welcome` est l'accueil, les
 * autres une page de l'atelier. Une clé vue ou ignorée ne revient pas, sur aucun appareil.
 */
export const GUIDE_PAGES = [
  'welcome',
  'creations',
  'projects',
  'configurator',
  'studio',
  'import',
  'ar',
  'showcase',
  'materials',
  'cutlist',
] as const;

export const guidePageSchema = z.enum(GUIDE_PAGES);
export type GuidePage = z.infer<typeof guidePageSchema>;

export const guideStateSchema = z.object({
  /** Guides déjà vus ou ignorés. Une clé inconnue de cette version est écartée. */
  seen: z.array(z.string()).transform((keys) => keys.filter((key): key is GuidePage => guidePageSchema.safeParse(key).success)),
  /** « Ne plus afficher le guide » : plus rien ne s'affiche, jusqu'à « Revoir le guide ». */
  stopped: z.boolean(),
});
export type GuideState = z.infer<typeof guideStateSchema>;

export const guideUpdateRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('seen'), page: guidePageSchema }),
  z.object({ action: z.literal('stop') }),
  z.object({ action: z.literal('restart') }),
]);
export type GuideUpdateRequest = z.infer<typeof guideUpdateRequestSchema>;

/** Carte d'accueil du client invité : une seule, retenue avec son invitation. */
export const guestGuideResponseSchema = z.object({ seen: z.boolean() });
export type GuestGuideResponse = z.infer<typeof guestGuideResponseSchema>;
