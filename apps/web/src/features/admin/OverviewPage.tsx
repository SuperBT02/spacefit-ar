import { AlertTriangle, ArrowRight, Clock, Ruler, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { fetchOrganizations, fetchOverview, fetchUsage } from './api';
import { Notice, PageTitle, PANEL, Pill, SectionTitle, ShareBar, Tile } from './components/AdminParts';
import { AdminScreen } from './components/AdminScreen';
import { costShares, estimateCost, formatBytes, formatCount, formatDay, formatUsd } from './format';
import { adminError, ADMIN_TEXT as T } from './messages';
import { useLoad } from './useLoad';

/** Compteurs de la plateforme, activité des 30 derniers jours, plus gros consommateurs du mois. */
export function OverviewPage() {
  const { data, error, reload } = useLoad(async () => {
    const [overview, usage, organizations] = await Promise.all([fetchOverview(), fetchUsage('month', 0), fetchOrganizations()]);
    return { overview, usage, organizations };
  }, 'overview');

  if (!data) {
    return (
      <AdminScreen current="overview">
        <PageTitle>{T.overviewTitle}</PageTitle>
        {error ? (
          <div className="flex flex-wrap items-center gap-3">
            <Notice tone="error">{adminError(error)}</Notice>
            <button type="button" onClick={reload} className="min-h-11 text-sm font-medium underline underline-offset-4">
              {T.retry}
            </button>
          </div>
        ) : (
          <Notice>{T.loading}</Notice>
        )}
      </AdminScreen>
    );
  }

  const { overview, usage, organizations } = data;
  const peak = overview.series.reduce((best, day) => (day.conversions > best.conversions ? day : best), { day: '', conversions: 0 });
  const total = (key: 'conversions' | 'signIns' | 'showcaseViews' | 'quoteRequests'): number => overview.series.reduce((sum, day) => sum + day[key], 0);
  const shares = costShares(usage.organizations);
  const top = usage.organizations.map((row, index) => ({ row, share: shares[index] ?? 0 })).sort((a, b) => b.share - a.share).slice(0, 5);
  const monthCost = usage.organizations.reduce((sum, row) => sum + estimateCost(row), 0);
  const pending = organizations.filter((organization) => organization.status === 'pending');
  const nearLimit = usage.organizations.filter((row) => row.conversionLimit > 0 && row.conversions >= row.conversionLimit * 0.8);

  return (
    <AdminScreen current="overview">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle>{T.overviewTitle}</PageTitle>
        <Pill dark>
          <ShieldCheck size={13} strokeWidth={2.2} aria-hidden />
          {T.testPhase}
        </Pill>
      </div>

      <div className="sf-rise flex flex-wrap gap-4">
        <Tile
          label={T.tileWorkshops}
          value={formatCount(overview.organizations.total)}
          sub={T.tileWorkshopsSub(overview.organizations.active, overview.organizations.pending, overview.organizations.suspended)}
        />
        <Tile label={T.tileUsers} value={formatCount(overview.users)} sub={T.tileUsersSub} />
        <Tile label={T.tileGuests} value={formatCount(overview.guests)} sub={T.tileGuestsSub} />
        <Tile label={T.tileConversions} value={formatCount(overview.conversionsThisMonth)} sub={T.tileConversionsSub(overview.failedThisMonth)} />
        <Tile label={T.tileStorage} value={formatBytes(overview.storageBytes)} sub={T.tileStorageSub} />
        <Tile label={T.tileCost} value={formatUsd(monthCost)} sub={T.tileCostSub} />
      </div>

      <div className="flex flex-wrap items-stretch gap-6">
        <section className={`${PANEL} flex min-w-0 flex-[999_1_35rem] flex-col gap-4 px-6 py-5.5`} style={{ animationDelay: '0.1s' }}>
          <SectionTitle aside={<span className="text-[0.8125rem] text-[var(--sf-soft)]">{T.activityCaption(peak.conversions, peak.day ? formatDay(peak.day) : '')}</span>}>
            {T.activityTitle}
          </SectionTitle>
          <div role="img" aria-label={T.activityAlt(total('conversions'), peak.conversions)} className="flex h-37.5 items-end gap-1">
            {overview.series.map((day) => (
              <span
                key={day.day}
                title={`${formatDay(day.day)} : ${day.conversions}`}
                className="min-w-0 flex-1 rounded-t-md bg-[var(--sf-ink)]"
                style={{
                  height: `${peak.conversions > 0 ? Math.max(2, Math.round((day.conversions / peak.conversions) * 100)) : 2}%`,
                  opacity: day.conversions > 0 ? (day.day === peak.day ? 1 : 0.8) : 0.18,
                  ...(day.day === peak.day && peak.conversions > 0 ? { background: 'var(--sf-star)' } : {}),
                }}
              />
            ))}
          </div>
          <div className="flex justify-between text-xs text-[var(--sf-muted)]">
            <span>{overview.series[0] ? formatDay(overview.series[0].day) : ''}</span>
            <span>{overview.series.at(-1) ? formatDay(overview.series.at(-1)?.day ?? '') : ''}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Pill>{T.chipSignIns(total('signIns'))}</Pill>
            <Pill>{T.chipProjects(overview.projects)}</Pill>
            <Pill>{T.chipViews(total('showcaseViews'))}</Pill>
            <Pill>{T.chipQuotes(total('quoteRequests'))}</Pill>
          </div>
        </section>

        <section className={`${PANEL} flex min-w-0 flex-[1_1_23.75rem] flex-col gap-2 px-6 py-5.5 lg:max-w-117.5`} style={{ animationDelay: '0.18s' }}>
          <SectionTitle>{T.topTitle}</SectionTitle>
          <span className="text-xs text-[var(--sf-soft)]">{T.topCaption}</span>
          {top.length === 0 ? (
            <Notice>{T.topEmpty}</Notice>
          ) : (
            <ol>
              {top.map(({ row, share }, index) => (
                <li key={row.orgId} className="flex items-center gap-3 border-b border-black/[0.08] py-2.5">
                  <span aria-hidden className={`grid size-7.5 shrink-0 place-items-center rounded-full text-[0.8125rem] font-semibold ${index === 0 ? 'sf-glass-dark' : 'bg-white/80'}`}>
                    {index + 1}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{row.orgName}</span>
                    <span className="text-xs text-[var(--sf-soft)]">{T.topDetail(row.conversions, formatBytes(row.storageBytes))}</span>
                  </span>
                  <span className="w-30 shrink-0 text-[0.8125rem]">
                    <ShareBar percent={share} />
                  </span>
                </li>
              ))}
            </ol>
          )}
          <Link to="/admin/consommation" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium">
            {T.topMore}
            <ArrowRight size={16} aria-hidden />
          </Link>
        </section>
      </div>

      <section className={`${PANEL} flex flex-col gap-1.5 px-6 py-5.5`} style={{ animationDelay: '0.26s' }}>
        <SectionTitle>{T.watchTitle}</SectionTitle>
        <ul>
          {overview.failedThisMonth > 0 ? (
            <li className="flex items-start gap-2.5 border-b border-black/[0.08] py-2.5 text-sm leading-snug">
              <AlertTriangle size={18} aria-hidden className="shrink-0" />
              {T.watchFailed(overview.failedThisMonth)}
            </li>
          ) : null}
          {pending.map((organization) => (
            <li key={organization.id} className="flex items-start gap-2.5 border-b border-black/[0.08] py-2.5 text-sm leading-snug">
              <Clock size={18} aria-hidden className="shrink-0" />
              <Link to={`/admin/comptes/${organization.id}`} className="underline underline-offset-4">
                {T.watchPending(organization.name)}
              </Link>
            </li>
          ))}
          {nearLimit.map((row) => (
            <li key={row.orgId} className="flex items-start gap-2.5 border-b border-black/[0.08] py-2.5 text-sm leading-snug">
              <Ruler size={18} aria-hidden className="shrink-0" />
              {T.watchNearLimit(row.orgName, row.conversions, row.conversionLimit)}
            </li>
          ))}
        </ul>
        {overview.failedThisMonth === 0 && pending.length === 0 && nearLimit.length === 0 ? <Notice>{T.watchNothing}</Notice> : null}
      </section>
    </AdminScreen>
  );
}
