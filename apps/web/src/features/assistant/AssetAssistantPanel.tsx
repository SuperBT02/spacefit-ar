import { Sparkles } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { AssetPart, AssistantUsage, WorkshopMaterial } from '@spacefit/contracts';
import type { MaterialSpec, SceneDocument } from '@spacefit/core/scene';
import { ApiRequestError } from '@/features/account/api';
import { fetchWorkshopMaterials } from '@/features/showcase/api';
import { Button } from '@/ui';
import { fetchAssistantStatus, requestMaterials } from './api';
import { assetContext, resolveMaterialsProposal, type MaterialsProposal } from './assetSheet';
import { ASSISTANT_TEXT, counterText, failureText } from './messages';

interface AssetAssistantPanelProps {
  orgId: string;
  doc: SceneDocument;
  parts: readonly AssetPart[];
  onChange: (partIds: readonly string[], material: MaterialSpec | null) => void;
}

type Stage = { step: 'idle'; notice?: string } | { step: 'sending' } | { step: 'failed'; text: string } | { step: 'proposal'; proposal: MaterialsProposal };

/**
 * Demande écrite sur un fichier importé (EF-33) : l'assistant ne propose que des matières, dans
 * la palette de l'atelier. L'artisan relit pièce par pièce et confirme ; les cotes ne bougent pas.
 */
export function AssetAssistantPanel({ orgId, doc, parts, onChange }: AssetAssistantPanelProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [usage, setUsage] = useState<AssistantUsage | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [palette, setPalette] = useState<readonly WorkshopMaterial[] | null>(null);
  const [stage, setStage] = useState<Stage>({ step: 'idle' });

  useEffect(() => {
    let alive = true;
    fetchAssistantStatus(orgId).then(
      (status) => {
        if (!alive) return;
        setEnabled(status.enabled);
        setUsage(status.usage);
      },
      () => undefined,
    );
    fetchWorkshopMaterials(orgId).then(
      (materials) => alive && setPalette(materials),
      () => alive && setPalette([]),
    );
    return () => {
      alive = false;
    };
  }, [orgId]);

  const context = palette ? assetContext(doc, parts, palette) : null;
  if (!enabled || !context) return null;
  const blocked = usage !== null && (usage.paused || usage.used >= usage.limit);
  const busy = stage.step === 'sending';

  const send = async () => {
    setStage({ step: 'sending' });
    try {
      const reply = await requestMaterials(orgId, { sheet: context.sheet, request: text.trim(), idempotencyKey: crypto.randomUUID() });
      setUsage(reply.usage);
      setStage({ step: 'proposal', proposal: resolveMaterialsProposal(context, reply.plan) });
    } catch (error) {
      setStage({ step: 'failed', text: failureText(error instanceof ApiRequestError ? error.code : 'internal', usage?.resumesAt ?? null) });
    }
  };

  const proposal = stage.step === 'proposal' ? stage.proposal : null;
  return (
    <section aria-labelledby={`${id}-title`} className="sf-glass-strong sf-rise flex flex-col gap-3 rounded-[1.75rem] p-4 lg:p-5.5">
      <h2 id={`${id}-title`} className="flex items-center gap-2 text-[1.1875rem] font-semibold tracking-[-0.03em]">
        <Sparkles size={18} aria-hidden />
        {ASSISTANT_TEXT.title}
      </h2>
      <p className="text-[0.8125rem] leading-snug text-[var(--sf-soft)]">{ASSISTANT_TEXT.assetIntro}</p>
      <form
        className="flex flex-col gap-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim() !== '' && !busy && !blocked) void send();
        }}
      >
        <label htmlFor={`${id}-request`} className="text-sm font-semibold">
          {ASSISTANT_TEXT.label}
        </label>
        <textarea id={`${id}-request`} rows={2} maxLength={500} value={text} onChange={(event) => setText(event.target.value)} className="w-full resize-y rounded-2xl border border-white/90 bg-white/70 px-4 py-3 text-base" />
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {usage && <p className="rounded-full bg-white/88 px-3 py-1.5 text-xs font-semibold">{counterText(usage.used, usage.limit)}</p>}
          <Button type="submit" disabled={busy || blocked || text.trim() === ''}>
            {busy ? ASSISTANT_TEXT.sending : ASSISTANT_TEXT.send}
          </Button>
        </div>
        {blocked && usage && <p className="rounded-2xl bg-accent-soft px-4 py-3 text-sm">{failureText(usage.paused ? 'assistant_paused' : 'assistant_quota_reached', usage.resumesAt)}</p>}
      </form>

      <div role="status" aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {stage.step === 'failed' && <p className="rounded-2xl bg-accent-soft px-4 py-3 text-sm">{stage.text}</p>}
        {stage.step === 'idle' && stage.notice && <p className="text-sm font-medium">{stage.notice}</p>}
        {proposal && <p className="sf-glass-dark rounded-2xl px-4 py-3 text-[0.9375rem] leading-normal">{proposal.message}</p>}
        {proposal?.kind === 'rejected' && (
          <div className="rounded-2xl bg-accent-soft px-4 py-3 text-sm">
            <p className="font-semibold">{ASSISTANT_TEXT.rejected}</p>
            <ul className="mt-1 list-disc pl-5">
              {proposal.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
        {proposal?.kind === 'materials' && (
          <>
            <div className="overflow-x-auto rounded-2xl bg-white/70 px-2 py-1">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs text-[var(--sf-soft)]">
                    <th scope="col" className="px-2 py-2 font-semibold">Pièces</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Avant</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Après</th>
                  </tr>
                </thead>
                <tbody>
                  {proposal.rows.map((row) => (
                    <tr key={row.group} className="border-t border-black/10">
                      <th scope="row" className="px-2 py-2 font-medium">{row.group}</th>
                      <td className="px-2 py-2">{row.before}</td>
                      <td className={row.changed ? 'px-2 py-2 font-semibold' : 'px-2 py-2'}>{row.changed ? row.after : `${row.after}, inchangé`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap justify-end gap-2.5">
              <Button variant="secondary" onClick={() => setStage({ step: 'idle', notice: ASSISTANT_TEXT.intact })}>
                {ASSISTANT_TEXT.cancelMaterials}
              </Button>
              <Button
                onClick={() => {
                  for (const change of proposal.changes) onChange(change.partIds, { preset: change.preset });
                  setText('');
                  setStage({ step: 'idle', notice: ASSISTANT_TEXT.materialsApplied });
                }}
              >
                {ASSISTANT_TEXT.applyMaterials}
              </Button>
            </div>
          </>
        )}
        {proposal && (proposal.kind === 'question' || proposal.kind === 'refusal') && <p className="text-xs text-[var(--sf-soft)]">{ASSISTANT_TEXT.intact}</p>}
      </div>
    </section>
  );
}
