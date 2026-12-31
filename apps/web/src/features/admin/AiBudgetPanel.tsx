import type { AiBudget, AiBudgetRow } from '@spacefit/contracts';
import { useId, useState } from 'react';
import { Button } from '@/ui';
import { fetchAiBudget, setAiCeiling, setAiLimits } from './api';
import { AI_TEXT as T } from './aiText';
import { FIELD, LABEL, Notice, NUM, PANEL, SectionTitle, ShareBar, StatePill, TD, TH } from './components/AdminParts';
import { formatCount, formatUsd } from './format';
import { adminError } from './messages';
import { errorCode, useLoad, type AdminErrorCode } from './useLoad';

/**
 * Assistant et rendus : dépense réelle du mois face au plafond, et les deux limites de chaque
 * atelier. Des compteurs et des montants seulement : aucune demande, aucun contenu d'atelier.
 */
export function AiBudgetPanel() {
  const { data, error, set, reload } = useLoad(fetchAiBudget, 'ai-budget');
  return (
    <section aria-label={T.title} className={`${PANEL} flex flex-col gap-4 px-4.5 pb-4 pt-4.5`}>
      <SectionTitle>{T.title}</SectionTitle>
      <p className="text-sm text-[var(--sf-soft)]">{T.sub}</p>
      {error ? <Notice tone="error">{adminError(error)}</Notice> : null}
      {data ? (
        <>
          <Ceiling budget={data} onChange={set} />
          {data.organizations.length === 0 ? (
            <Notice>{T.empty}</Notice>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-205 border-separate border-spacing-0">
                <thead>
                  <tr>
                    <th scope="col" className={`${TH} w-[26%]`}>{T.colWorkshop}</th>
                    <th scope="col" className={TH}>{T.colAssistant}</th>
                    <th scope="col" className={TH}>{T.colRenders}</th>
                    <th scope="col" className={`${TH} ${NUM}`}>{T.colFailed}</th>
                    <th scope="col" className={`${TH} ${NUM}`}>{T.colCost}</th>
                    <th scope="col" className={TH}>
                      <span className="sr-only">{T.save}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.organizations.map((row) => (
                    <LimitsRow key={`${row.id}:${row.assistantLimit}:${row.renderLimit}`} row={row} onSaved={reload} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs leading-snug text-[var(--sf-soft)]">{T.note}</p>
        </>
      ) : null}
    </section>
  );
}

function Ceiling({ budget, onChange }: { budget: AiBudget; onChange: (budget: AiBudget) => void }) {
  const id = useId();
  const [ceiling, setCeiling] = useState(String(budget.ceilingUsd));
  const [reason, setReason] = useState('');
  const [state, setState] = useState<{ saving: boolean; error: AdminErrorCode | null; done: boolean }>({ saving: false, error: null, done: false });
  const percent = budget.ceilingUsd > 0 ? Math.min(100, Math.round((budget.spentUsd / budget.ceilingUsd) * 100)) : 100;
  const value = Number(ceiling.replace(',', '.'));
  const valid = ceiling.trim() !== '' && Number.isFinite(value) && value >= 0 && reason.trim().length >= 5;

  const save = async () => {
    setState({ saving: true, error: null, done: false });
    try {
      onChange(await setAiCeiling(value, reason.trim()));
      setReason('');
      setState({ saving: false, error: null, done: true });
    } catch (cause) {
      setState({ saving: false, error: errorCode(cause), done: false });
    }
  };

  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="flex min-w-64 flex-1 flex-col gap-2.5">
        <h3 className="text-sm font-semibold">{T.ceiling}</h3>
        <p className="text-[2rem] leading-none font-medium tracking-tight tabular-nums">{T.spent(budget.spentUsd, budget.ceilingUsd)}</p>
        <ShareBar percent={percent} />
        <p className="text-sm leading-snug text-[var(--sf-soft)]" role="status">
          {budget.paused ? T.paused(budget.resumesAt) : T.running(budget.resumesAt)}
        </p>
      </div>
      <form
        className="flex min-w-64 flex-1 flex-col gap-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !state.saving) void save();
        }}
      >
        <label htmlFor={`${id}-ceiling`} className={LABEL}>{T.newCeiling}</label>
        <input id={`${id}-ceiling`} inputMode="decimal" value={ceiling} onChange={(event) => setCeiling(event.target.value)} className={FIELD} />
        <label htmlFor={`${id}-reason`} className={LABEL}>{T.reason}</label>
        <input id={`${id}-reason`} value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} aria-describedby={`${id}-hint`} className={FIELD} />
        <p id={`${id}-hint`} className="text-xs text-[var(--sf-soft)]">{T.reasonHint}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="secondary" disabled={!valid || state.saving}>{T.saveCeiling}</Button>
          <span role="status" className="text-sm empty:hidden">{state.done ? T.ceilingSaved : state.error ? adminError(state.error) : null}</span>
        </div>
      </form>
    </div>
  );
}

function LimitsRow({ row, onSaved }: { row: AiBudgetRow; onSaved: () => void }) {
  const [assistant, setAssistant] = useState(String(row.assistantLimit));
  const [renders, setRenders] = useState(String(row.renderLimit));
  const [state, setState] = useState<{ saving: boolean; error: AdminErrorCode | null; done: boolean }>({ saving: false, error: null, done: false });
  const parsed = { assistant: Number(assistant), renders: Number(renders) };
  const valid = [assistant, renders].every((entry) => /^\d{1,6}$/.test(entry.trim()));
  const changed = parsed.assistant !== row.assistantLimit || parsed.renders !== row.renderLimit;

  const save = async () => {
    setState({ saving: true, error: null, done: false });
    try {
      await setAiLimits(row.id, parsed);
      setState({ saving: false, error: null, done: true });
      onSaved();
    } catch (cause) {
      setState({ saving: false, error: errorCode(cause), done: false });
    }
  };

  const field = 'h-11.5 w-24 rounded-2xl border border-white/90 bg-white/70 px-3 text-sm tabular-nums';
  return (
    <tr>
      <th scope="row" className={`${TD} text-left font-semibold`}>
        <span className="inline-flex flex-wrap items-center gap-2">
          {row.name}
          {row.status === 'active' ? null : <StatePill status={row.status} />}
        </span>
      </th>
      <td className={TD}>
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="tabular-nums">{T.used(row.assistantUsed)}</span>
          <input inputMode="numeric" aria-label={T.limitFor(T.colAssistant, row.name)} value={assistant} onChange={(event) => setAssistant(event.target.value)} className={field} />
        </span>
      </td>
      <td className={TD}>
        <input inputMode="numeric" aria-label={T.limitFor(T.colRenders, row.name)} value={renders} onChange={(event) => setRenders(event.target.value)} className={field} />
      </td>
      <td className={`${TD} ${NUM}`}>{formatCount(row.failed)}</td>
      <td className={`${TD} ${NUM}`}>{formatUsd(row.costUsd)}</td>
      <td className={TD}>
        <span className="inline-flex flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={!valid || !changed || state.saving} onClick={() => void save()}>{T.save}</Button>
          <span role="status" className="text-xs empty:hidden">{state.done ? T.saved : state.error ? adminError(state.error) : null}</span>
        </span>
      </td>
    </tr>
  );
}
