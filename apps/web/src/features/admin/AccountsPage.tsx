import { DEFAULT_ORG_LIMITS, adminCreateOrganizationRequestSchema } from '@spacefit/contracts';
import { Mail, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { toWorkshopSlug } from '@/features/account/slug';
import { createWorkshop, fetchOrganizations } from './api';
import { FIELD, LABEL, Notice, NUM, PageTitle, PANEL, SectionTitle, StatePill, TD, TH } from './components/AdminParts';
import { AdminScreen } from './components/AdminScreen';
import { bytesToGb, formatDate, gbToBytes } from './format';
import { adminError, ADMIN_TEXT as T } from './messages';
import { errorCode, useLoad, type AdminErrorCode } from './useLoad';

/** Les ateliers de la plateforme, et le formulaire qui en crée un. Seul point d'entrée d'un nouvel atelier. */
export function AccountsPage() {
  const { data: organizations, error, reload } = useLoad(fetchOrganizations, 'accounts');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [limits, setLimits] = useState({
    conversions: String(DEFAULT_ORG_LIMITS.conversions),
    storageGb: String(bytesToGb(DEFAULT_ORG_LIMITS.storageBytes)),
    showcase: String(DEFAULT_ORG_LIMITS.showcase),
  });
  const [activate, setActivate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AdminErrorCode | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const body = adminCreateOrganizationRequestSchema.safeParse({
      name,
      slug,
      ownerEmail: email.trim(),
      activate,
      limits: {
        conversions: Number(limits.conversions),
        storageBytes: gbToBytes(Number(limits.storageGb.replace(',', '.'))),
        showcase: Number(limits.showcase),
        projects: DEFAULT_ORG_LIMITS.projects,
      },
    });
    setDone(null);
    if (!body.success) return setFailure('invalid_request');
    setBusy(true);
    setFailure(null);
    try {
      const created = await createWorkshop(body.data);
      setDone(activate ? T.createdMail[created.mail] : T.createdMail.skipped);
      setName('');
      setEmail('');
      setSlug('');
      setSlugEdited(false);
      reload();
    } catch (cause) {
      setFailure(errorCode(cause));
    } finally {
      setBusy(false);
    }
  };

  const limitField = (id: string, label: string, key: keyof typeof limits) => (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input id={id} inputMode="decimal" value={limits[key]} onChange={(event) => setLimits({ ...limits, [key]: event.target.value })} className={`${FIELD} h-11`} />
    </div>
  );

  return (
    <AdminScreen current="accounts">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle>{T.accountsTitle}</PageTitle>
        <span className="text-sm text-[var(--sf-soft)]">{T.accountsCaption}</span>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <section aria-label={T.accountsTitle} className={`${PANEL} min-w-0 flex-[999_1_37.5rem] px-3.5 pb-3.5 pt-2.5`}>
          {error ? <Notice tone="error">{adminError(error)}</Notice> : null}
          {organizations && organizations.length === 0 ? <div className="p-3"><Notice>{T.accountsEmpty}</Notice></div> : null}
          {organizations && organizations.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-165 border-separate border-spacing-0">
                <thead>
                  <tr>
                    <th scope="col" className={`${TH} w-[36%]`}>{T.colOwner}</th>
                    <th scope="col" className={`${TH} ${NUM}`}>{T.colUsers}</th>
                    <th scope="col" className={TH}>{T.colCreated}</th>
                    <th scope="col" className={TH}>{T.colState}</th>
                    <th scope="col" className={TH}>{T.colAction}</th>
                  </tr>
                </thead>
                <tbody>
                  {organizations.map((organization) => (
                    <tr key={organization.id}>
                      <th scope="row" className={`${TD} text-left font-semibold`}>
                        <span className="flex flex-col gap-0.5">
                          {organization.name}
                          <span className="text-xs font-normal text-[var(--sf-soft)]">{organization.ownerEmail ?? '—'}</span>
                        </span>
                      </th>
                      <td className={`${TD} ${NUM}`}>{organization.users}</td>
                      <td className={TD}>{formatDate(organization.createdAt)}</td>
                      <td className={TD}>
                        <StatePill status={organization.status} />
                      </td>
                      <td className={TD}>
                        <Link to={`/admin/comptes/${organization.id}`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
                          {organization.status === 'pending' ? T.activate : organization.status === 'suspended' ? T.reactivate : T.manage}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>

        <form
          aria-label={T.createTitle}
          onSubmit={(event) => void submit(event)}
          className={`${PANEL} flex w-full min-w-0 flex-[1_1_25rem] flex-col gap-3 p-5.5 lg:max-w-120`}
          style={{ animationDelay: '0.12s' }}
          noValidate
        >
          <SectionTitle>{T.createTitle}</SectionTitle>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="adm-name" className={LABEL}>{T.createName}</label>
            <input
              id="adm-name"
              value={name}
              maxLength={80}
              onChange={(event) => {
                setName(event.target.value);
                if (!slugEdited) setSlug(toWorkshopSlug(event.target.value));
              }}
              className={FIELD}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="adm-email" className={LABEL}>{T.createEmail}</label>
            <input id="adm-email" type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(event) => setEmail(event.target.value)} className={FIELD} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="adm-slug" className={LABEL}>{T.createSlug}</label>
            <input
              id="adm-slug"
              value={slug}
              maxLength={40}
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
              }}
              className={FIELD}
            />
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className={`${LABEL} pb-2`}>{T.createLimits}</legend>
            <div className="flex gap-2">
              {limitField('adm-conv', T.limitConversions, 'conversions')}
              {limitField('adm-sto', T.limitStorage, 'storageGb')}
              {limitField('adm-pub', T.limitShowcase, 'showcase')}
            </div>
          </fieldset>
          <label htmlFor="adm-act" className="flex min-h-11 items-center gap-2.5 text-sm">
            <input id="adm-act" type="checkbox" checked={activate} onChange={(event) => setActivate(event.target.checked)} className="size-5 shrink-0 accent-[var(--sf-ink)]" />
            {T.createActivate}
          </label>
          <div className="sf-card flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-[0.8125rem] leading-snug">
            <Mail size={18} aria-hidden className="shrink-0" />
            <span>{T.createMailNote}</span>
          </div>
          {failure ? <Notice tone="error">{adminError(failure)}</Notice> : null}
          {done ? <Notice>{done}</Notice> : null}
          <button type="submit" disabled={busy} aria-busy={busy} className="sf-glass-dark flex min-h-14 items-center justify-center gap-2.5 rounded-full text-base font-medium disabled:opacity-60">
            <Plus size={19} aria-hidden />
            {busy ? T.creating : T.createSubmit}
          </button>
        </form>
      </div>
    </AdminScreen>
  );
}
