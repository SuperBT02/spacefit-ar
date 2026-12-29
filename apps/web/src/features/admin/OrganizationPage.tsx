import type { AdminContent, AdminOrganizationDetail, OrgLimits } from '@spacefit/contracts';
import { ChevronLeft, Eye, Lock, Mail } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { fetchOrganization, fetchWorkshopDomain, inviteToWorkshop, openWorkshopContent, setWorkshopDomain, setWorkshopLimits, setWorkshopStatus, type AdminDomain } from './api';
import { FIELD, LABEL, Notice, PageTitle, PANEL, SectionTitle, StatePill } from './components/AdminParts';
import { AdminScreen } from './components/AdminScreen';
import { bytesToGb, formatBytes, formatCount, formatDate, formatDateTime, gbToBytes } from './format';
import { adminError, ADMIN_TEXT as T } from './messages';
import { errorCode, useLoad, type AdminErrorCode } from './useLoad';

const GLASS_BUTTON = 'sf-glass inline-flex min-h-11.5 items-center gap-2 rounded-full px-4.5 text-sm font-medium disabled:opacity-60';
const DARK_BUTTON = 'sf-glass-dark inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-[0.9375rem] font-medium disabled:opacity-60';

interface LimitRowProps {
  id: string;
  label: string;
  used: number;
  max: number;
  text: (value: number) => string;
  value: string;
  onChange: (value: string) => void;
}

function LimitRow({ id, label, used, max, text, value, onChange }: LimitRowProps) {
  const percent = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : used > 0 ? 100 : 0;
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-black/[0.08] py-2.5">
      <div className="flex min-w-0 flex-[999_1_15rem] flex-col gap-1.5">
        <div className="flex justify-between gap-2 text-sm">
          <span className="font-medium">{label}</span>
          <span className="text-[var(--sf-soft)]">{T.usedOf(text(used), text(max))}</span>
        </div>
        <div role="img" aria-label={`${label} : ${T.usedOf(text(used), text(max))}`} className="h-2 overflow-hidden rounded-full bg-white/80">
          <div className="h-full rounded-full" style={{ width: `${percent}%`, background: percent >= 80 ? 'var(--sf-star)' : 'var(--sf-ink)' }} />
        </div>
      </div>
      <input id={id} aria-label={T.newLimit(label)} inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} className={`${FIELD} h-11 w-22 text-right`} />
    </div>
  );
}

/** Adresse de l'atelier : droit au domaine propre, DNS lu à l'instant, mise en service (EF-42). */
function DomainPanel({ orgId }: { orgId: string }) {
  const [domain, setDomain] = useState<AdminDomain | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetchWorkshopDomain(orgId).then(setDomain, () => undefined), [orgId]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!domain) return null;

  const change = async (next: { allowed?: boolean; status?: 'pending' | 'active' }) => {
    setBusy(true);
    try {
      await setWorkshopDomain(orgId, next);
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${PANEL} flex flex-col gap-2.5 px-6 py-5.5`} style={{ animationDelay: '0.2s' }}>
      <SectionTitle>{T.domainTitle}</SectionTitle>
      <span className="break-all text-sm">{T.domainSubdomain(domain.slug, domain.baseDomain)}</span>
      <label htmlFor="org-domain-allowed" className="flex min-h-11 items-center gap-2.5 text-sm">
        <input id="org-domain-allowed" type="checkbox" checked={domain.allowed} disabled={busy} onChange={(event) => void change({ allowed: event.target.checked })} className="size-5 shrink-0 accent-[var(--sf-ink)]" />
        {T.domainAllow}
      </label>
      {domain.domain ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded-lg bg-white/80 px-2.5 py-1.5 font-mono text-[0.8125rem]">{domain.domain.hostname}</code>
            {domain.domain.status === 'active' ? <span className="sf-glass-dark inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold">{T.domainActive}</span> : null}
            {domain.check ? <span className="inline-flex h-7 items-center rounded-full bg-white/90 px-3 text-xs font-semibold">{T.domainDns[domain.check.status]}</span> : null}
          </div>
          <button
            type="button"
            disabled={busy || !domain.allowed}
            onClick={() => void change({ status: domain.domain?.status === 'active' ? 'pending' : 'active' })}
            className={`${domain.domain.status === 'active' ? GLASS_BUTTON : DARK_BUTTON} self-start`}
          >
            {domain.domain.status === 'active' ? T.domainDeactivate : T.domainActivate}
          </button>
        </>
      ) : (
        <Notice>{T.domainNone}</Notice>
      )}
      <span className="text-xs leading-snug text-[var(--sf-soft)]">{T.domainNote}</span>
    </section>
  );
}

function Workshop({ detail, onChange }: { detail: AdminOrganizationDetail; onChange: () => void }) {
  const [limits, setLimits] = useState({
    conversions: String(detail.limits.conversions),
    storageGb: String(bytesToGb(detail.limits.storageBytes)),
    showcase: String(detail.limits.showcase),
    projects: String(detail.limits.projects),
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<AdminErrorCode | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [suspending, setSuspending] = useState(false);
  const [reason, setReason] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [contentReason, setContentReason] = useState('');
  const [content, setContent] = useState<AdminContent | null>(null);

  /** Lance une action, affiche son erreur ou son message, puis relit la fiche. */
  const run = async (key: string, action: () => Promise<string | null>) => {
    setBusy(key);
    setFailure(null);
    setMessage(null);
    try {
      setMessage(await action());
      onChange();
    } catch (cause) {
      setFailure(errorCode(cause));
    } finally {
      setBusy(null);
    }
  };

  const saveLimits = (event: FormEvent) => {
    event.preventDefault();
    const next: OrgLimits = {
      conversions: Number(limits.conversions),
      storageBytes: gbToBytes(Number(limits.storageGb.replace(',', '.'))),
      showcase: Number(limits.showcase),
      projects: Number(limits.projects),
    };
    if (Object.values(next).some((value) => !Number.isFinite(value) || value < 0)) return setFailure('invalid_request');
    void run('limits', async () => {
      await setWorkshopLimits(detail.id, next);
      return T.saved;
    });
  };

  const setStatus = (status: 'active' | 'suspended', why: string) =>
    run('status', async () => {
      const result = await setWorkshopStatus(detail.id, status, why);
      setSuspending(false);
      setReason('');
      return result.mail === 'skipped' ? null : T.mailOutcome[result.mail];
    });

  const invite = (email: string, role: 'owner' | 'member') =>
    run('invite', async () => {
      const result = await inviteToWorkshop(detail.id, email, role);
      setInviteEmail('');
      return T.mailOutcome[result.mail];
    });

  const pendingOwner = detail.members.find((member) => member.pending && member.role === 'owner')?.email ?? null;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2.5">
          <Link to="/admin/comptes" className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium">
            <ChevronLeft size={18} aria-hidden />
            {T.backToAccounts}
          </Link>
          <PageTitle>{detail.name}</PageTitle>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <StatePill status={detail.status} />
          <span className="text-sm text-[var(--sf-soft)]">{T.createdOn(formatDate(detail.createdAt), detail.slug)}</span>
        </div>
      </div>

      {failure ? <Notice tone="error">{adminError(failure)}</Notice> : null}
      {message ? <Notice>{message}</Notice> : null}

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_35rem] flex-col gap-6">
          <form onSubmit={saveLimits} className={`${PANEL} flex flex-col gap-1 px-6 py-5.5`}>
            <SectionTitle>{T.limitsTitle}</SectionTitle>
            <span className="text-xs text-[var(--sf-soft)]">{T.limitsCaption}</span>
            <LimitRow id="lim-conv" label={T.limitConversionsMonth} used={detail.usage.conversions} max={detail.limits.conversions} text={formatCount} value={limits.conversions} onChange={(value) => setLimits({ ...limits, conversions: value })} />
            <LimitRow id="lim-sto" label={T.limitStorageGb} used={detail.usage.storageBytes} max={detail.limits.storageBytes} text={formatBytes} value={limits.storageGb} onChange={(value) => setLimits({ ...limits, storageGb: value })} />
            <LimitRow id="lim-pub" label={T.limitShowcase} used={0} max={detail.limits.showcase} text={formatCount} value={limits.showcase} onChange={(value) => setLimits({ ...limits, showcase: value })} />
            <LimitRow id="lim-proj" label={T.limitProjects} used={detail.usage.projects} max={detail.limits.projects} text={formatCount} value={limits.projects} onChange={(value) => setLimits({ ...limits, projects: value })} />
            <button type="submit" disabled={busy === 'limits'} className={`${DARK_BUTTON} mt-2.5 self-start`}>
              {busy === 'limits' ? T.saving : T.saveLimits}
            </button>
          </form>

          <section className={`${PANEL} flex flex-col gap-1 px-6 py-5.5`} style={{ animationDelay: '0.1s' }}>
            <SectionTitle>{T.failedTitle}</SectionTitle>
            {detail.failedConversions.length === 0 ? (
              <Notice>{T.failedEmpty}</Notice>
            ) : (
              <ul>
                {detail.failedConversions.map((line) => (
                  <li key={line.at} className="flex flex-col gap-0.5 border-b border-black/[0.08] py-2.5">
                    <span className="text-xs text-[var(--sf-muted)]">
                      {formatDateTime(line.at)} · {line.format.toUpperCase()}, {formatBytes(line.sizeBytes)}
                    </span>
                    <span className="text-sm leading-snug">{T.failedLine(line.reason)}</span>
                  </li>
                ))}
              </ul>
            )}
            <span className="pt-1.5 text-xs text-[var(--sf-soft)]">{T.failedNote}</span>
          </section>
        </div>

        <div className="flex min-w-0 flex-[1_1_23.75rem] flex-col gap-6 lg:max-w-117.5">
          <section className={`${PANEL} flex flex-col gap-1 px-6 py-5.5`} style={{ animationDelay: '0.06s' }}>
            <SectionTitle>{T.usersTitle}</SectionTitle>
            <ul>
              {detail.members.map((member) => (
                <li key={`${member.email ?? ''}:${String(member.pending)}`} className="flex items-center justify-between gap-2.5 border-b border-black/[0.08] py-2.5">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-sm font-semibold">{member.email ?? '—'}</span>
                    <span className="text-xs text-[var(--sf-soft)]">{member.role === 'owner' ? T.roleOwner : T.roleMember}</span>
                  </span>
                  <span className="shrink-0 text-xs text-[var(--sf-soft)]">
                    {member.pending ? T.userPending : member.lastSeenAt ? T.userSeen(formatDate(member.lastSeenAt)) : T.userNeverSeen}
                  </span>
                </li>
              ))}
            </ul>
            <form
              className="flex flex-wrap items-end gap-2 pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (inviteEmail.trim()) void invite(inviteEmail.trim(), 'member');
              }}
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <label htmlFor="org-invite" className={LABEL}>{T.inviteEmail}</label>
                <input id="org-invite" type="email" inputMode="email" autoCapitalize="none" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} className={`${FIELD} h-11.5`} />
              </div>
              <button type="submit" disabled={busy === 'invite'} className={GLASS_BUTTON}>
                {T.inviteSubmit}
              </button>
            </form>
            <div className="flex flex-wrap gap-2 pt-3">
              {pendingOwner ? (
                <button type="button" disabled={busy === 'invite'} onClick={() => void invite(pendingOwner, 'owner')} className={GLASS_BUTTON}>
                  <Mail size={17} aria-hidden />
                  {T.resendInvite}
                </button>
              ) : null}
              {detail.status === 'active' ? (
                <button type="button" onClick={() => setSuspending((open) => !open)} aria-expanded={suspending} className={GLASS_BUTTON}>
                  <Lock size={17} aria-hidden />
                  {T.suspend}
                </button>
              ) : (
                <button type="button" disabled={busy === 'status'} onClick={() => void setStatus('active', '')} className={DARK_BUTTON}>
                  {detail.status === 'pending' ? T.activate : T.reactivate}
                </button>
              )}
            </div>
            {suspending ? (
              <form
                className="flex flex-col gap-2 pt-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (reason.trim().length < 5) return setFailure('reason_required');
                  void setStatus('suspended', reason.trim());
                }}
              >
                <label htmlFor="org-reason" className={LABEL}>{T.suspendReason}</label>
                <input id="org-reason" value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} className={FIELD} />
                <button type="submit" disabled={busy === 'status'} className={`${DARK_BUTTON} self-start`}>
                  {T.suspendConfirm}
                </button>
              </form>
            ) : null}
            <span className="pt-2 text-xs leading-snug text-[var(--sf-soft)]">{T.suspendNote}</span>
          </section>

          <DomainPanel orgId={detail.id} />

          <form
            className={`${PANEL} flex flex-col gap-2.5 px-6 py-5.5`}
            style={{ animationDelay: '0.14s' }}
            onSubmit={(event) => {
              event.preventDefault();
              if (contentReason.trim().length < 5) return setFailure('reason_required');
              void run('content', async () => {
                setContent(await openWorkshopContent(detail.id, contentReason.trim()));
                return null;
              });
            }}
          >
            <SectionTitle>{T.contentTitle}</SectionTitle>
            <span className="text-[0.8125rem] leading-snug text-[var(--sf-soft)]">{T.contentCaption}</span>
            <label htmlFor="org-content-reason" className={LABEL}>{T.contentReason}</label>
            <input id="org-content-reason" value={contentReason} maxLength={300} onChange={(event) => setContentReason(event.target.value)} className={FIELD} />
            <button type="submit" disabled={busy === 'content'} className={DARK_BUTTON}>
              <Eye size={18} aria-hidden />
              {T.contentOpen}
            </button>
            {content ? (
              <div role="status" className="flex flex-col gap-3 pt-2">
                <span className="text-sm font-semibold">{T.contentUntil(formatDateTime(content.until))}</span>
                {(
                  [
                    [T.contentCreations, content.creations.map((item) => item.name)],
                    [T.contentProjects, content.projects.map((item) => item.title)],
                    [T.contentAssets, content.assets.map((item) => `${item.name} · ${formatBytes(item.sizeBytes)} · ${item.status}`)],
                  ] as const
                ).map(([title, names]) => (
                  <div key={title} className="flex flex-col gap-1">
                    <span className={LABEL}>
                      {title} · {names.length}
                    </span>
                    {names.length === 0 ? (
                      <span className="text-sm text-[var(--sf-soft)]">{T.contentNone}</span>
                    ) : (
                      <ul className="flex flex-col gap-0.5 text-sm">
                        {names.slice(0, 30).map((text, index) => (
                          <li key={index} className="truncate">{text}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
          </form>
        </div>
      </div>
    </>
  );
}

/** Fiche d'un atelier : limites, utilisateurs, suspension, conversions en échec, accès au contenu. */
export function OrganizationPage() {
  const { orgId = '' } = useParams();
  const { data, error, reload } = useLoad(() => fetchOrganization(orgId), orgId);
  return (
    <AdminScreen current="accounts">
      {error ? <Notice tone="error">{adminError(error)}</Notice> : null}
      {data ? <Workshop key={`${data.id}:${data.status}:${JSON.stringify(data.limits)}`} detail={data} onChange={reload} /> : error ? null : <Notice>{T.loading}</Notice>}
    </AdminScreen>
  );
}
