import type { AssetPart } from '@spacefit/contracts';
import { Check, Palette } from 'lucide-react';
import { useState } from 'react';
import { getAssetNodes, MATERIAL_PRESET_LIST, resolveMaterial, type MaterialSpec, type SceneDocument } from '@spacefit/core/scene';
import { cn } from '@/lib/cn';
import { groupParts } from '../format';
import { ASSET_TEXT as T } from '../messages';

const NEUTRAL = '#a3a9b2';
/** Au-delà, la liste n'aide plus : le reste se règle pièce par pièce, plus tard, dans le Studio. */
const MAX_GROUPS = 14;

interface PartMaterialsProps {
  doc: SceneDocument;
  parts: readonly AssetPart[];
  onChange: (partIds: readonly string[], material: MaterialSpec | null) => void;
}

/**
 * Matière par pièce d'un fichier importé (EF-23). Une matière n'est jamais présentée comme
 * « d'origine » : soit l'artisan l'a choisie, soit la pièce est en gris neutre.
 */
export function PartMaterials({ doc, parts, onChange }: PartMaterialsProps) {
  const [open, setOpen] = useState<string | null>(null);
  const node = getAssetNodes(doc)[0];
  const groups = groupParts(parts);

  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {groups.slice(0, MAX_GROUPS).map((group) => {
        const ids = group.partIds.map((partId) => node?.partMaterials[partId]);
        const [first] = ids;
        const spec = first !== undefined && ids.every((id) => id === first || (id !== undefined && doc.materials[id]?.preset === doc.materials[first]?.preset)) ? doc.materials[first] : undefined;
        const resolved = spec ? resolveMaterial(spec) : null;
        const expanded = open === group.name;
        return (
          <li key={group.name} className="flex flex-col gap-2">
            <div className="flex min-h-13 items-center gap-3">
              <span aria-hidden className="size-8.5 shrink-0 rounded-[0.6875rem] border border-black/15" style={{ background: resolved?.color ?? NEUTRAL }} />
              <span className="flex min-w-0 flex-1 flex-col gap-px">
                <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{group.name}</span>
                <span className="text-xs text-[var(--sf-soft)]">
                  {T.groupParts(group.partIds.length)} · {resolved ? resolved.label.toLowerCase() : T.neutral}
                </span>
              </span>
              {resolved ? (
                <span className="inline-flex h-6.5 items-center gap-1.5 rounded-full bg-white/88 px-2.5 text-[0.6875rem] font-semibold">
                  <Check size={12} strokeWidth={2.4} aria-hidden />
                  {T.chosen}
                </span>
              ) : null}
              <button
                type="button"
                aria-expanded={expanded}
                aria-label={T.pickFor(group.name)}
                onClick={() => setOpen(expanded ? null : group.name)}
                className={cn('inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[0.8125rem] font-medium', expanded ? 'sf-glass-dark' : 'sf-glass')}
              >
                <Palette size={16} aria-hidden />
                {T.pick}
              </button>
            </div>
            {expanded ? (
              <div className="flex flex-col gap-2 rounded-2xl bg-white/55 p-2.5">
                <div role="radiogroup" aria-label={T.pickFor(group.name)} className="grid grid-cols-5 gap-1.5">
                  {MATERIAL_PRESET_LIST.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={spec?.preset === preset.id}
                      title={preset.label}
                      onClick={() => onChange(group.partIds, { preset: preset.id })}
                      className="flex min-h-11 min-w-0 flex-col items-center gap-1 text-[0.625rem] leading-tight font-semibold text-[var(--sf-soft)]"
                    >
                      <span
                        className={cn('size-11 rounded-xl border border-black/15', spec?.preset === preset.id && 'outline-2 outline-offset-2 outline-[var(--sf-ink)]')}
                        style={{
                          background: preset.metalness > 0.5 ? `linear-gradient(135deg, ${preset.color}, #ffffff 45%, ${preset.color} 70%)` : preset.color,
                          opacity: preset.opacity < 1 ? 0.75 : 1,
                        }}
                      />
                      <span className="w-full truncate text-center">{preset.label}</span>
                    </button>
                  ))}
                </div>
                {resolved ? (
                  <button type="button" onClick={() => onChange(group.partIds, null)} className="min-h-11 self-start px-2 text-[0.8125rem] font-medium underline underline-offset-4">
                    {T.removeMaterial}
                  </button>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
      {groups.length > MAX_GROUPS ? <li className="text-xs text-[var(--sf-soft)]">{T.moreParts(groups.slice(MAX_GROUPS).reduce((sum, group) => sum + group.partIds.length, 0))}</li> : null}
    </ul>
  );
}
