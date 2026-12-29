/**
 * Marque d'un atelier (EF-41) : deux couleurs, vérifiées pour rester lisibles. TypeScript pur.
 *
 * Une teinte trop peu contrastée n'est jamais refusée : elle est gardée pour les aplats, et une
 * version plus sombre (ou plus claire) de la MÊME teinte est calculée pour le texte. L'écran
 * signale la correction.
 */

export type Hex = `#${string}`;

/** Contraste minimal du texte courant (WCAG 2.2, niveau AA). */
export const AA_TEXT = 4.5;

const HEX = /^#[0-9a-fA-F]{6}$/;

export function isHex(value: string): value is Hex {
  return HEX.test(value);
}

function channels(hex: Hex): [number, number, number] {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255) as [number, number, number];
}

function toHex(red: number, green: number, blue: number): Hex {
  const part = (value: number): string =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${part(red)}${part(green)}${part(blue)}`;
}

/** Luminance relative d'une couleur sRGB (WCAG). */
export function luminance(hex: Hex): number {
  const [red, green, blue] = channels(hex).map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Rapport de contraste entre deux couleurs, de 1 à 21. */
export function contrast(a: Hex, b: Hex): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

export interface Corrected {
  color: Hex;
  /** Vrai si la teinte d'origine ne passait pas et a été ajustée. */
  corrected: boolean;
  /** Contraste obtenu face au fond, arrondi au dixième. */
  ratio: number;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * La teinte la plus proche de `color` qui atteint `minimum` de contraste sur `background` :
 * on la fonce (ou on l'éclaircit, sur un fond sombre) par pas réguliers, en gardant sa nuance.
 */
export function correctForContrast(color: Hex, background: Hex, minimum = AA_TEXT): Corrected {
  if (contrast(color, background) >= minimum) return { color, corrected: false, ratio: round1(contrast(color, background)) };
  const towards = luminance(background) > 0.4 ? 0 : 1;
  const [red, green, blue] = channels(color);
  for (let step = 1; step <= 100; step += 1) {
    const amount = step / 100;
    const mix = (value: number): number => value + (towards - value) * amount;
    const candidate = toHex(mix(red), mix(green), mix(blue));
    if (contrast(candidate, background) >= minimum) return { color: candidate, corrected: true, ratio: round1(contrast(candidate, background)) };
  }
  const extreme: Hex = towards === 0 ? '#000000' : '#ffffff';
  return { color: extreme, corrected: true, ratio: round1(contrast(extreme, background)) };
}

export interface BrandInput {
  /** Couleur principale : boutons et aplats. */
  primary: Hex;
  /** Couleur d'accent : l'astérisque des titres, les pastilles. */
  accent: Hex;
}

export interface ResolvedBrand {
  /** Aplat des boutons principaux : la teinte choisie, telle quelle. */
  primary: Hex;
  /** Texte posé sur la couleur principale : blanc ou noir, le plus lisible des deux. */
  onPrimary: Hex;
  /** Accent pour les aplats : la teinte choisie, telle quelle. */
  accent: Hex;
  /** Accent pour le texte, corrigé si besoin pour rester lisible sur le fond de la page. */
  accentText: Hex;
  /** Texte posé sur un aplat d'accent. */
  onAccent: Hex;
  /** Ce qui a été ajusté, pour le dire à l'artisan. Vide si rien. */
  notices: BrandNotice[];
}

export interface BrandNotice {
  field: 'primary' | 'accent';
  chosen: Hex;
  /** Contraste de la teinte choisie, avant correction. */
  chosenRatio: number;
  used: Hex;
  usedRatio: number;
}

const WHITE: Hex = '#ffffff';
const INK: Hex = '#0e0e0e';

const readable = (background: Hex): Hex => (contrast(WHITE, background) >= contrast(INK, background) ? WHITE : INK);

/**
 * Marque prête à l'emploi. `ground` est le fond de la page (`--sf-ground`).
 * La couleur principale porte du texte : si ni le blanc ni le noir n'y est lisible, elle est
 * foncée. L'accent sert aussi de texte (l'astérisque) : sa version « texte » est corrigée.
 */
export function resolveBrand(input: BrandInput, ground: Hex): ResolvedBrand {
  const notices: BrandNotice[] = [];

  // Un bouton doit se détacher du fond et son libellé rester lisible : 3:1 face au fond (WCAG 1.4.11).
  const primary = correctForContrast(input.primary, ground, 3);
  if (primary.corrected) {
    notices.push({ field: 'primary', chosen: input.primary, chosenRatio: round1(contrast(input.primary, ground)), used: primary.color, usedRatio: primary.ratio });
  }
  const accentText = correctForContrast(input.accent, ground, AA_TEXT);
  if (accentText.corrected) {
    notices.push({ field: 'accent', chosen: input.accent, chosenRatio: round1(contrast(input.accent, ground)), used: accentText.color, usedRatio: accentText.ratio });
  }
  return {
    primary: primary.color,
    onPrimary: readable(primary.color),
    accent: input.accent,
    accentText: accentText.color,
    onAccent: readable(input.accent),
    notices,
  };
}
