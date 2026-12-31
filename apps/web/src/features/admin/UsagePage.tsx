import type { UsagePeriod, UsageRow } from '@spacefit/contracts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { AiBudgetPanel } from './AiBudgetPanel';
import { fetchUsage } from './api';
import { Notice, NUM, PageTitle, PANEL, Pill, Segmented, SectionTitle, ShareBar, TD, TH } from './components/AdminParts';
import { AdminScreen } from './components/AdminScreen';
import { costShares, formatBytes, formatCount, formatDay, formatMinutes } from './format';
import { adminError, PERIOD_LABEL, ADMIN_TEXT as T } from './messages';
import { useLoad } from './useLoad';

const PERIODS = (['day', 'week', 'month'] as const).map((period) => [period, PERIOD_LABEL[period]] as const);

interface UsageTableProps {
  first: string;
  rows: readonly UsageRow[];
  name: (row: UsageRow) => string;
  sub: (row: UsageRow) => string;
}

function UsageTable({ first, rows, name, sub }: UsageTableProps) {
  const shares = costShares(rows);
  if (rows.length === 0) return <Notice>{T.usageEmpty}</Notice>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-205 border-separate border-spacing-0">
        <thead>
          <tr>
            <th scope="col" className={`${TH} w-[28%]`}>{first}</th>
            <th scope="col" className={`${TH} ${NUM}`}>{T.colConversions}</th>
            <th scope="col" className={`${TH} ${NUM}`}>{T.colCompute}</th>
            <th scope="col" className={`${TH} ${NUM}`}>{T.colStorage}</th>
            <th scope="col" className={`${TH} ${NUM}`}>{T.colProjects}</th>
            <th scope="col" className={`${TH} ${NUM}`}>{T.colSignIns}</th>
            <th scope="col" className={`${TH} w-[18%]`}>{T.colShare}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.orgId}:${row.userId ?? ''}`}>
              <th scope="row" className={`${TD} text-left font-semibold`}>
                <span className="flex flex-col gap-0.5">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {name(row)}
                    {index === 0 && (row.conversions > 0 || row.computeSeconds > 0) ? <Pill dark>{T.usageBiggest}</Pill> : null}
                  </span>
                  <span className="text-xs font-normal text-[var(--sf-soft)]">{sub(row)}</span>
                </span>
              </th>
              <td className={`${TD} ${NUM}`}>{formatCount(row.conversions)}</td>
              <td className={`${TD} ${NUM}`}>{formatMinutes(row.computeSeconds)}</td>
              <td className={`${TD} ${NUM}`}>{formatBytes(row.storageBytes)}</td>
              <td className={`${TD} ${NUM}`}>{formatCount(row.projects)}</td>
              <td className={`${TD} ${NUM}`}>{formatCount(row.signIns)}</td>
              <td className={TD}>
                <ShareBar percent={shares[index] ?? 0} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Consommation par atelier et par utilisateur, au jour, à la semaine ou au mois. */
export function UsagePage() {
  const [period, setPeriod] = useState<UsagePeriod>('month');
  const [offset, setOffset] = useState(0);
  const { data, error } = useLoad(() => fetchUsage(period, offset), `${period}:${offset}`);
  const usersPerOrg = new Map<string, number>();
  for (const row of data?.users ?? []) usersPerOrg.set(row.orgId, (usersPerOrg.get(row.orgId) ?? 0) + 1);

  return (
    <AdminScreen current="usage">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle>{T.usageTitle}</PageTitle>
        <div className="flex flex-wrap items-center gap-2.5">
          <Segmented
            label={T.usagePeriodLabel}
            options={PERIODS}
            value={period}
            onChange={(next) => {
              setPeriod(next);
              setOffset(0);
            }}
          />
          <div className="sf-glass inline-flex items-center gap-1 rounded-full p-1">
            <button type="button" onClick={() => setOffset((value) => Math.min(120, value + 1))} aria-label={T.usagePrevious} className="grid size-11 place-items-center rounded-full">
              <ChevronLeft size={18} aria-hidden />
            </button>
            <span aria-live="polite" className="min-w-36 px-1 text-center text-sm tabular-nums">
              {data ? T.usageRange(formatDay(data.from), formatDay(data.to)) : T.loading}
            </span>
            <button
              type="button"
              onClick={() => setOffset((value) => Math.max(0, value - 1))}
              disabled={offset === 0}
              aria-label={T.usageNext}
              className="grid size-11 place-items-center rounded-full disabled:opacity-40"
            >
              <ChevronRight size={18} aria-hidden />
            </button>
          </div>
        </div>
      </div>

      {error ? <Notice tone="error">{adminError(error)}</Notice> : null}

      <section aria-label={T.usageByWorkshop} className={`${PANEL} flex flex-col gap-2.5 px-4.5 pb-3.5 pt-4.5`}>
        <SectionTitle aside={<span className="text-[0.8125rem] text-[var(--sf-soft)]">{T.usageSorted}</span>}>{T.usageByWorkshop}</SectionTitle>
        {data ? (
          <UsageTable
            first={T.colWorkshop}
            rows={data.organizations}
            name={(row) => row.orgName}
            sub={(row) => `${T.usageUsers(usersPerOrg.get(row.orgId) ?? 0)} · ${T.usageLimit(row.conversionLimit)}`}
          />
        ) : null}
      </section>

      <section aria-label={T.usageByUser} className={`${PANEL} flex flex-col gap-2.5 px-4.5 pb-3.5 pt-4.5`} style={{ animationDelay: '0.1s' }}>
        <SectionTitle>{T.usageByUser}</SectionTitle>
        {data ? (
          <UsageTable
            first={T.colUser}
            rows={data.users}
            name={(row) => row.email ?? '—'}
            sub={(row) => `${row.orgName} · ${row.role === 'owner' ? T.roleOwner : T.roleMember}`}
          />
        ) : null}
      </section>

      <p className="text-xs leading-snug text-[var(--sf-soft)]">{T.usageNote}</p>

      <AiBudgetPanel />
    </AdminScreen>
  );
}
