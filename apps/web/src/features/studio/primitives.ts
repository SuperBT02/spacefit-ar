import { Box, Circle, Cylinder, Pipette, RectangleHorizontal, type LucideIcon } from 'lucide-react';
import type { PrimitiveShape, PrimitiveType } from '@spacefit/core/scene';
import { cm } from '@spacefit/core/units';

export interface PrimitiveDefinition {
  type: PrimitiveType;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** Forme créée par défaut, à des dimensions courantes en menuiserie. */
  create: () => PrimitiveShape;
}

/** Bibliothèque de primitives du Studio. */
export const PRIMITIVES: readonly PrimitiveDefinition[] = [
  {
    type: 'panel',
    label: 'Panneau',
    hint: 'Planche 80 × 40 cm, ép. 1,8 cm',
    icon: RectangleHorizontal,
    create: () => ({ type: 'panel', width: cm(80), depth: cm(40), thickness: cm(1.8) }),
  },
  {
    type: 'box',
    label: 'Bloc',
    hint: 'Volume plein 60 × 40 × 60 cm',
    icon: Box,
    create: () => ({ type: 'box', width: cm(60), depth: cm(40), height: cm(60) }),
  },
  {
    type: 'cylinder',
    label: 'Cylindre',
    hint: 'Ø 30 cm, hauteur 45 cm',
    icon: Cylinder,
    create: () => ({ type: 'cylinder', radius: cm(15), height: cm(45) }),
  },
  {
    type: 'sphere',
    label: 'Sphère',
    hint: 'Ø 30 cm',
    icon: Circle,
    create: () => ({ type: 'sphere', radius: cm(15) }),
  },
  {
    type: 'tube',
    label: 'Tube',
    hint: 'Profilé Ø 4 cm, longueur 70 cm',
    icon: Pipette,
    create: () => ({ type: 'tube', profile: 'round', outer: cm(4), wall: cm(0.3), length: cm(70) }),
  },
];

export const PRIMITIVE_LABELS: Record<PrimitiveType, string> = Object.fromEntries(
  PRIMITIVES.map((primitive) => [primitive.type, primitive.label]),
) as Record<PrimitiveType, string>;
