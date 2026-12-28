import type { Door, Space } from '@spacefit/contracts';
import { computeFitVerdict, type FitStatus } from '@spacefit/core/fit';
import { formatLength, type Dimensions, type DisplayUnit } from '@spacefit/core/units';
import { describeVerdict } from '@/features/fit/fitMessages';

/** Verdict à trois états d'une variante dans l'emplacement du projet (EF-11). */
export interface ProjectVerdict {
  status: FitStatus;
  /** « Ça passe », « À vérifier au mètre » ou « Ça ne passe pas ». */
  label: string;
  /** Toujours avec la marge : « 4 cm de marge en largeur… ». */
  detail: string;
  /** Marge la plus faible dans l'emplacement, en clair ; vide si rien n'est comparable. */
  margin: string;
}

const LABELS: Record<FitStatus, string> = {
  ok: 'Ça passe',
  tight: 'À vérifier au mètre',
  no: 'Ça ne passe pas',
};

/**
 * Calcule le verdict sans ressaisie : cotes de la version, emplacement et porte du projet (EF-01).
 * `null` tant qu'aucune cote d'emplacement ni de porte n'est renseignée.
 */
export function projectVerdict(size: Dimensions, space: Space | null, door: Door | null, unit: DisplayUnit = 'cm'): ProjectVerdict | null {
  const verdict = computeFitVerdict(size, space ?? { width: null, depth: null, height: null }, door ?? { width: null, height: null });
  const summary = describeVerdict(verdict, unit);
  if (verdict.status === null || !summary) return null;
  const slacks = Object.values(verdict.placement?.slack ?? {}).filter((value): value is number => value !== undefined);
  const smallest = slacks.length > 0 ? Math.min(...slacks) : null;
  const margin = smallest === null ? '' : smallest < 0 ? `${formatLength(-smallest, unit)} de trop` : `${formatLength(smallest, unit)} de marge`;
  const details = summary.lines.map((line) => line.detail).filter(Boolean);
  return { status: verdict.status, label: LABELS[verdict.status], detail: details.join(' ') || summary.summary, margin };
}
