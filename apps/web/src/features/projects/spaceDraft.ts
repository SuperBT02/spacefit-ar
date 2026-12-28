import type { Door, Space } from '@spacefit/contracts';
import { fromField, toField } from './format';

/** Cotes de l'emplacement et de la porte telles qu'elles sont saisies, en centimètres. */
export interface SpaceDraft {
  spaceWidth: string;
  spaceDepth: string;
  spaceHeight: string;
  doorWidth: string;
  doorHeight: string;
}

export type SpaceDraftKey = keyof SpaceDraft;

export function spaceDraftOf(space: Space | null, door: Door | null): SpaceDraft {
  return {
    spaceWidth: toField(space?.width),
    spaceDepth: toField(space?.depth),
    spaceHeight: toField(space?.height),
    doorWidth: toField(door?.width),
    doorHeight: toField(door?.height),
  };
}

/** Cotes en mètres, ou `null` si un champ contient autre chose qu'une longueur plausible. */
export function readSpaceDraft(draft: SpaceDraft): { space: Space; door: Door } | null {
  const [width, depth, height, doorWidth, doorHeight] = [draft.spaceWidth, draft.spaceDepth, draft.spaceHeight, draft.doorWidth, draft.doorHeight].map(fromField);
  if (width === undefined || depth === undefined || height === undefined || doorWidth === undefined || doorHeight === undefined) return null;
  return { space: { width, depth, height }, door: { width: doorWidth, height: doorHeight } };
}
