import type { Brand } from '@spacefit/contracts';
import { isHex, resolveBrand, type Hex, type ResolvedBrand } from '@spacefit/core/brand';
import type { CSSProperties } from 'react';
import { readAccountEnv } from '@/features/account/env';

/** Fond de page du style SpaceFit (`--sf-ground`) : les contrastes de la marque sont calculés dessus. */
export const GROUND: Hex = '#e4e6e9';
/** Couleurs de SpaceFit, quand l'atelier n'a rien réglé. */
export const DEFAULT_PRIMARY: Hex = '#0e0e0e';
export const DEFAULT_ACCENT: Hex = '#e8541a';

const hexOr = (value: string | null | undefined, fallback: Hex): Hex => (value && isHex(value) ? value : fallback);

/** Marque d'un atelier, prête à l'affichage : teintes d'aplat, teintes de texte corrigées, avis. */
export function resolveWorkshopBrand(brand: Pick<Brand, 'primary' | 'accent'> | null | undefined): ResolvedBrand {
  return resolveBrand({ primary: hexOr(brand?.primary, DEFAULT_PRIMARY), accent: hexOr(brand?.accent, DEFAULT_ACCENT) }, GROUND);
}

/**
 * Variables CSS de la marque, à poser sur la racine d'une page publique. Sans marque réglée,
 * rien n'est posé : la page garde les couleurs de SpaceFit. Seules des couleurs `#rrggbb`
 * validées passent ici : aucun CSS venu d'un atelier n'atteint la page.
 */
export function brandStyle(brand: Pick<Brand, 'primary' | 'accent'> | null | undefined): CSSProperties {
  if (!brand?.primary && !brand?.accent) return {};
  const resolved = resolveWorkshopBrand(brand);
  return {
    '--sf-brand': resolved.primary,
    '--sf-brand-on': resolved.onPrimary,
    '--sf-brand-accent': resolved.accentText,
    '--sf-brand-accent-fill': resolved.accent,
    '--sf-brand-accent-on': resolved.onAccent,
  } as CSSProperties;
}

/** Adresse du logo d'une vitrine, ou `null` s'il n'y en a pas. La version change avec le logo. */
export function logoUrl(slug: string, brand: Pick<Brand, 'logoVersion'> | null | undefined): string | null {
  const env = readAccountEnv();
  return env && brand?.logoVersion ? `${env.apiUrl}/public/showcases/${encodeURIComponent(slug)}/logo?v=${encodeURIComponent(brand.logoVersion)}` : null;
}
