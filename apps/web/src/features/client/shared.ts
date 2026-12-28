import type { GuestProject, GuestVariant } from '@spacefit/contracts';
import type { SceneDocument } from '@spacefit/core/scene';
import { isSceneDocument } from '@spacefit/core/scene/validate';

/** Une variante partagée dont le document a été vérifié avant tout affichage. */
export interface ShownVariant {
  id: string;
  label: string;
  version: GuestVariant['version'];
  doc: SceneDocument;
}

/** Variantes affichables : un document qui ne serait pas un `SceneDocument` valide est écarté. */
export function shownVariants(project: GuestProject): ShownVariant[] {
  return project.variants.flatMap((variant) => {
    const { document } = variant.version;
    return isSceneDocument(document) ? [{ id: variant.id, label: variant.label, version: variant.version, doc: document }] : [];
  });
}

/** Le projet attend-il encore une réponse du client ? */
export const awaitsDecision = (project: GuestProject): boolean => ['shared', 'changes_requested', 'approved'].includes(project.project.status);

export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .map((word) => word[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
