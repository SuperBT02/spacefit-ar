import { PROJECT_TEXT as T } from '../messages';
import type { SpaceDraft, SpaceDraftKey } from '../spaceDraft';
import { LengthField } from './LengthField';

interface SpaceFieldsProps {
  draft: SpaceDraft;
  onChange: (key: SpaceDraftKey, value: string) => void;
}

/** Cotes de l'emplacement et de la porte d'accès (EF-01), saisies en centimètres. */
export function SpaceFields({ draft, onChange }: SpaceFieldsProps) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-semibold">{T.spaceLegend}</legend>
        <LengthField label={T.width} value={draft.spaceWidth} onChange={(value) => onChange('spaceWidth', value)} />
        <LengthField label={T.depth} value={draft.spaceDepth} onChange={(value) => onChange('spaceDepth', value)} />
        <LengthField label={T.height} value={draft.spaceHeight} onChange={(value) => onChange('spaceHeight', value)} />
      </fieldset>
      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-semibold">{T.doorLegend}</legend>
        <LengthField label={T.width} value={draft.doorWidth} onChange={(value) => onChange('doorWidth', value)} />
        <LengthField label={T.height} value={draft.doorHeight} onChange={(value) => onChange('doorHeight', value)} />
      </fieldset>
    </div>
  );
}
