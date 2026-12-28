import type { DoorCarry, DoorCheck, FitStatus, FitVerdict, PlacementCheck } from '@spacefit/core/fit';
import { TIGHT_MARGIN } from '@spacefit/core/fit';
import { formatLength, formatValue, type Dimensions, type DisplayUnit } from '@spacefit/core/units';

/** Une ligne de contrôle du verdict, prête à afficher. */
export interface FitLine {
  id: 'placement' | 'clearance' | 'door';
  status: FitStatus;
  title: string;
  detail: string;
}

const HEADLINES: Record<FitStatus, string> = {
  ok: 'Ça rentre',
  tight: 'Ça rentre, tout juste',
  no: 'Ça ne rentre pas',
};

const EXCESS: Record<keyof Dimensions, string> = {
  width: 'trop large',
  depth: 'trop profond',
  height: 'trop haut',
};

const AXIS: Record<keyof Dimensions, string> = {
  width: 'en largeur',
  depth: 'en profondeur',
  height: 'en hauteur',
};

const CARRY: Record<DoorCarry, string> = {
  'upright-lengthwise': 'debout, dans le sens de la longueur',
  'upright-facing': 'debout, de face',
  tilted: 'en le basculant sur le côté',
  'on-end': 'en le dressant sur un côté',
  flat: 'couché à plat',
  'flat-on-edge': 'couché sur le chant',
};

function placementLines(placement: PlacementCheck, unit: DisplayUnit): FitLine[] {
  const len = (value: number) => formatLength(Math.abs(value), unit);
  if (placement.status === 'no') {
    const reasons = placement.exceeded.map((axis) => `${EXCESS[axis]} de ${len(placement.slack[axis] ?? 0)}`);
    return [{ id: 'placement', status: 'no', title: 'Ne tient pas dans l’emplacement', detail: `Le meuble est ${reasons.join(' et ')}.` }];
  }
  const lines: FitLine[] = [
    {
      id: 'placement',
      status: 'ok',
      title: placement.rotated ? 'Tient en le tournant d’un quart de tour' : 'Tient dans l’emplacement',
      detail: placement.rotated
        ? `Tourné, il occupe ${formatValue(placement.footprint.width, unit)} × ${formatValue(placement.footprint.depth, unit)} ${unit} au sol.`
        : describeSlack(placement, unit),
    },
  ];
  const tightAxes = (Object.keys(placement.slack) as Array<keyof Dimensions>).filter((axis) => (placement.slack[axis] ?? 0) < TIGHT_MARGIN - 1e-6);
  if (tightAxes.length > 0) {
    lines.push({
      id: 'clearance',
      status: 'tight',
      title: 'Pose très ajustée',
      detail: `Moins de ${formatLength(TIGHT_MARGIN, unit)} de jeu ${tightAxes.map((axis) => AXIS[axis]).join(' et ')} : vérifiez plinthes, prises et faux aplombs du mur.`,
    });
  }
  return lines;
}

/** « 10 cm de chaque côté, 8 cm devant, 1,70 m au-dessus ». */
function describeSlack(placement: PlacementCheck, unit: DisplayUnit): string {
  const parts: string[] = [];
  const { width, depth, height } = placement.slack;
  if (width !== undefined) parts.push(`${formatLength(width / 2, unit)} de chaque côté`);
  if (depth !== undefined) parts.push(`${formatLength(depth, unit)} devant`);
  if (height !== undefined) parts.push(`${formatLength(height, unit)} au-dessus`);
  return parts.length > 0 ? `Il reste ${parts.join(', ')}.` : '';
}

function doorLine(door: DoorCheck, unit: DisplayUnit): FitLine {
  const across = formatLength(door.across, unit);
  if (door.status === 'no') {
    const missing = Math.max(-door.slack.width, -door.slack.height);
    return {
      id: 'door',
      status: 'no',
      title: 'Ne passe pas la porte',
      detail: `Même présenté au mieux, il manque ${formatLength(missing, unit)}. Vérifiez s’il se livre démonté, ou prévoyez une autre entrée.`,
    };
  }
  return {
    id: 'door',
    status: door.status,
    title: door.status === 'tight' ? 'Passe la porte, au plus juste' : 'Passe la porte',
    detail: `${CARRY[door.carry][0]?.toUpperCase() ?? ''}${CARRY[door.carry].slice(1)} : ${across} à faire passer${Number.isFinite(door.slack.width) ? `, ${formatLength(door.slack.width, unit)} de jeu` : ''}.`,
  };
}

export interface FitSummary {
  headline: string;
  /** Phrase courte sous le titre. */
  summary: string;
  lines: FitLine[];
}

export function describeVerdict(verdict: FitVerdict, unit: DisplayUnit = 'cm'): FitSummary | null {
  if (verdict.status === null) return null;
  const lines = [...(verdict.placement ? placementLines(verdict.placement, unit) : []), ...(verdict.door ? [doorLine(verdict.door, unit)] : [])];
  const blocking = lines.find((line) => line.status === 'no');
  const placed = verdict.placement && verdict.placement.status !== 'no' ? describeSlack(verdict.placement, unit) : '';
  return {
    headline: HEADLINES[verdict.status],
    summary: blocking ? blocking.detail : placed || lines[0]?.detail || '',
    lines,
  };
}

/**
 * Verdict en quelques mots, pour l'étiquette d'une carte du catalogue : « Ça rentre »,
 * « Tout juste », « Rentre en le tournant », « Trop large de 20 cm ».
 */
export function shortVerdict(placement: PlacementCheck, unit: DisplayUnit = 'cm'): string {
  const [axis] = placement.exceeded;
  if (placement.status === 'no' && axis) {
    const excess = EXCESS[axis];
    return `${excess.charAt(0).toUpperCase()}${excess.slice(1)} de ${formatLength(Math.abs(placement.slack[axis] ?? 0), unit)}`;
  }
  if (placement.status === 'tight') return 'Tout juste';
  return placement.rotated ? 'Rentre en le tournant' : HEADLINES.ok;
}