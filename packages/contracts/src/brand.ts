import { z } from 'zod';
import { orgSlugSchema } from './organizations';

/** Couleur `#rrggbb`, en minuscules dans la base. Aucune autre valeur CSS n'est acceptée. */
export const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((value) => value.toLowerCase());

/**
 * Marque d'un atelier (EF-41) : deux couleurs et un logo. Vide : les couleurs de SpaceFit et
 * les initiales de l'atelier. La correction du contraste est faite à l'affichage.
 */
export const brandSchema = z.object({
  primary: z.string().nullable(),
  accent: z.string().nullable(),
  /** Change à chaque nouveau logo ; `null` sans logo. */
  logoVersion: z.string().nullable(),
});
export type Brand = z.infer<typeof brandSchema>;

export const workshopBrandingSchema = brandSchema.extend({ name: z.string(), slug: orgSlugSchema });
export type WorkshopBranding = z.infer<typeof workshopBrandingSchema>;

export const setBrandingRequestSchema = z.object({ primary: hexColorSchema.nullable(), accent: hexColorSchema.nullable() });
export type SetBrandingRequest = z.input<typeof setBrandingRequestSchema>;

export const LOGO_FORMATS = ['png', 'jpeg', 'webp'] as const;
export const logoFormatSchema = z.enum(LOGO_FORMATS);
export type LogoFormat = z.infer<typeof logoFormatSchema>;
/** Poids maximal d'un logo. */
export const MAX_LOGO_BYTES = 512 * 1024;
