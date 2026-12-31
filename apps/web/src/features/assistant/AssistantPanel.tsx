import { Sparkles } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { AssistantUsage } from '@spacefit/contracts';
import { formatDimensions } from '@spacefit/core/units';
import { ApiRequestError } from '@/features/account/api';
import type { Finish } from '@/features/catalog/data/types';
import type { ParametricModel, ParamValues } from '@/features/configurator/types';
import { usePrefsStore } from '@/stores/prefsStore';
import { getThumbnail } from '@/three/thumbnails';
import { Button } from '@/ui';
import { fetchAssistantStatus, requestEdit } from './api';
import { ASSISTANT_TEXT, counterText, failureText } from './messages';
import { resolveProposal, type Proposal } from './proposal';
import { furnitureSheet } from './sheet';

interface AssistantPanelProps {
  orgId: string;
  model: ParametricModel;
  values: ParamValues;
  finish: Finish;
  /** Clé du réglage courant (l'adresse) : une proposition faite pour un autre réglage est oubliée. */
  configKey: string;
  onApply: (values: ParamValues, finish: Finish) => void;
}

type Stage =
  | { step: 'idle'; notice?: string }
  | { step: 'sending' }
  | { step: 'failed'; text: string }
  | { step: 'proposal'; proposal: Proposal; task: string; request: string; forKey: string };

const newKey = (): string => crypto.randomUUID();

/**
 * Demande écrite à l'assistant de cotes (EF-30 à EF-32). L'assistant rend un plan ; il est
 * vérifié ici sur le vrai modèle, puis l'artisan relit l'avant et l'après et confirme. Tant
 * qu'il n'a pas appliqué, le meuble ne change pas.
 */
export function AssistantPanel({ orgId, model, values, finish, configKey, onApply }: AssistantPanelProps) {
  const id = useId();
  const unit = usePrefsStore((state) => state.unit);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState('');
  const [usage, setUsage] = useState<AssistantUsage | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [stage, setStage] = useState<Stage>({ step: 'idle' });
  const result = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    fetchAssistantStatus(orgId).then(
      (status) => {
        if (!alive) return;
        setEnabled(status.enabled);
        setUsage(status.usage);
      },
      () => alive && setEnabled(false),
    );
    return () => {
      alive = false;
    };
  }, [orgId]);

  // Le réglage a changé à la main pendant la relecture : la proposition ne vaut plus.
  const stale = stage.step === 'proposal' && stage.forKey !== configKey;
  useEffect(() => {
    if (stale) setStage({ step: 'idle' });
  }, [stale]);

  const send = async (request: string, followUp?: { task: string; question: string }) => {
    setStage({ step: 'sending' });
    try {
      const reply = await requestEdit(orgId, {
        sheet: furnitureSheet(model, values, finish),
        request,
        idempotencyKey: newKey(),
        ...(followUp ? { answerTo: followUp.question, followUp: followUp.task } : {}),
      });
      setUsage(reply.usage);
      setAnswer('');
      setStage({ step: 'proposal', proposal: resolveProposal(model, values, finish, reply.plan), task: reply.task, request: followUp?.question ?? request, forKey: configKey });
      result.current?.focus();
    } catch (error) {
      const code = error instanceof ApiRequestError ? error.code : 'internal';
      setStage({ step: 'failed', text: failureText(code, usage?.resumesAt ?? null) });
      if (code === 'assistant_quota_reached' || code === 'assistant_paused') fetchAssistantStatus(orgId).then((status) => setUsage(status.usage), () => undefined);
    }
  };

  if (enabled === null) return null;
  const blocked = usage !== null && (usage.paused || usage.used >= usage.limit);
  const busy = stage.step === 'sending';
  const proposal = stage.step === 'proposal' && !stale ? stage : null;

  return (
    <section aria-labelledby={`${id}-title`} className="sf-card flex flex-col gap-4 rounded-card p-5">
      <header className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <Sparkles size={18} aria-hidden />
          {ASSISTANT_TEXT.title}
        </h2>
        <p className="text-sm text-ink-soft">{ASSISTANT_TEXT.intro}</p>
      </header>

      {!enabled ? (
        <p className="text-sm text-ink-soft">{ASSISTANT_TEXT.disabled}</p>
      ) : (
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() !== '' && !busy && !blocked) void send(text.trim());
          }}
        >
          <label htmlFor={`${id}-request`} className="text-sm font-semibold">
            {ASSISTANT_TEXT.label}
          </label>
          <textarea
            id={`${id}-request`}
            rows={3}
            maxLength={500}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby={`${id}-hint`}
            className="w-full resize-y rounded-2xl border border-line-strong bg-surface px-4 py-3 text-base text-ink"
          />
          <p id={`${id}-hint`} className="text-xs text-muted">
            {ASSISTANT_TEXT.hint}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {usage && <p className="rounded-full bg-surface/90 px-3 py-1.5 text-xs font-semibold">{counterText(usage.used, usage.limit)}</p>}
            <Button type="submit" disabled={busy || blocked || text.trim() === ''}>
              {busy ? ASSISTANT_TEXT.sending : ASSISTANT_TEXT.send}
            </Button>
          </div>
          {blocked && usage && <p className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-ink">{failureText(usage.paused ? 'assistant_paused' : 'assistant_quota_reached', usage.resumesAt)}</p>}
        </form>
      )}

      <div ref={result} tabIndex={-1} role="status" aria-live="polite" className="flex flex-col gap-4 outline-none empty:hidden">
        {stage.step === 'failed' && <p className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-ink">{stage.text}</p>}
        {stage.step === 'idle' && stage.notice && <p className="text-sm font-medium">{stage.notice}</p>}
        {proposal && <p className="sf-glass-dark rounded-2xl px-4 py-3 text-[0.9375rem] leading-normal">{proposal.proposal.message}</p>}

        {proposal?.proposal.kind === 'change' && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Preview label="Avant" cacheKey={`assistant:${model.id}:${configKey}`} build={() => model.build(values, finish.materials)} caption={formatDimensions(proposal.proposal.sizeBefore, unit)} />
              <Preview
                label="Après"
                cacheKey={`assistant:${model.id}:${proposal.task}`}
                build={(() => {
                  const change = proposal.proposal;
                  return () => model.build(change.values, change.finish.materials);
                })()}
                caption={formatDimensions(proposal.proposal.sizeAfter, unit)}
              />
            </div>
            <div className="overflow-x-auto rounded-2xl bg-surface/80 px-2 py-1">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs text-muted">
                    <th scope="col" className="px-2 py-2 font-semibold">Réglage</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Avant</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Après</th>
                    <th scope="col" className="px-2 py-2 font-semibold">Écart</th>
                  </tr>
                </thead>
                <tbody>
                  {proposal.proposal.rows.map((row) => (
                    <tr key={row.label} className="border-t border-line">
                      <th scope="row" className="px-2 py-2 font-medium">{row.label}</th>
                      <td className="px-2 py-2">{row.before}</td>
                      <td className={row.changed ? 'px-2 py-2 font-semibold' : 'px-2 py-2'}>{row.after}</td>
                      <td className="px-2 py-2 text-ink-soft">{row.changed ? row.delta || 'modifiée' : 'inchangé'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted">{ASSISTANT_TEXT.measured}</p>
            <div className="flex flex-wrap justify-end gap-2.5">
              <Button variant="secondary" onClick={() => setStage({ step: 'idle', notice: ASSISTANT_TEXT.intact })}>
                {ASSISTANT_TEXT.cancel}
              </Button>
              <Button
                onClick={() => {
                  const change = proposal.proposal;
                  if (change.kind !== 'change') return;
                  onApply(change.values, change.finish);
                  setText('');
                  setStage({ step: 'idle', notice: ASSISTANT_TEXT.applied });
                }}
              >
                {ASSISTANT_TEXT.apply}
              </Button>
            </div>
          </>
        )}

        {proposal?.proposal.kind === 'rejected' && (
          <div className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-ink">
            <p className="font-semibold">{ASSISTANT_TEXT.rejected}</p>
            <ul className="mt-1 list-disc pl-5">
              {proposal.proposal.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}

        {proposal && (proposal.proposal.kind === 'question' || proposal.proposal.kind === 'refusal') && (
          <form
            className="flex flex-col gap-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (answer.trim() !== '' && !blocked) void send(answer.trim(), { task: proposal.task, question: proposal.request });
            }}
          >
            <p className="text-xs text-muted">{ASSISTANT_TEXT.intact}</p>
            {proposal.proposal.kind === 'question' && (
              <>
                <label htmlFor={`${id}-answer`} className="text-sm font-semibold">
                  {ASSISTANT_TEXT.answerLabel}
                </label>
                <input
                  id={`${id}-answer`}
                  type="text"
                  maxLength={500}
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  className="min-h-12 w-full rounded-2xl border border-line-strong bg-surface px-4 text-base text-ink"
                />
              </>
            )}
            <div className="flex flex-wrap justify-end gap-2.5">
              <Button variant="secondary" onClick={() => setStage({ step: 'idle' })}>
                {ASSISTANT_TEXT.keep}
              </Button>
              {proposal.proposal.kind === 'question' && (
                <Button type="submit" disabled={answer.trim() === ''}>
                  {ASSISTANT_TEXT.answer}
                </Button>
              )}
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/** Image du meuble rendue par le moteur, hors écran, avec ses cotes mesurées en légende. */
function Preview({ label, cacheKey, build, caption }: { label: string; cacheKey: string; build: () => ReturnType<ParametricModel['build']>; caption: string }) {
  const [source, setSource] = useState<string | null>(null);
  const builder = useRef(build);
  builder.current = build;
  useEffect(() => {
    let alive = true;
    setSource(null);
    getThumbnail(cacheKey, () => builder.current()).then(
      (url) => alive && setSource(url),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [cacheKey]);
  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <div className="relative aspect-square overflow-hidden rounded-2xl bg-surface/80">
        {source && <img src={source} alt={`${label} : ${caption}`} className="size-full object-contain" />}
        <span className="absolute top-2 left-2 rounded-full bg-surface/90 px-2.5 py-1 text-xs font-semibold">{label}</span>
      </div>
      <figcaption className="px-1 text-sm font-semibold">{caption}</figcaption>
    </figure>
  );
}
