import type { Guest } from '@spacefit/contracts';
import { Copy, Mail, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSessionStore } from '@/features/account/sessionStore';
import { inviteGuest, revokeGuest } from '../api';
import { clientLink } from '../clientLink';
import { longDate } from '../format';
import { PROJECT_TEXT as T } from '../messages';
import { Panel } from './Panel';
import { DARK_BUTTON, GHOST_BUTTON, TEXT_FIELD, type PanelProps } from './panelProps';

const SMALL = `${GHOST_BUTTON} px-3.5 text-[0.8125rem]`;

function guestState(guest: Guest): string {
  if (guest.revokedAt !== null) return T.revoked;
  return Date.parse(guest.expiresAt) <= Date.now() ? T.expired : T.expiresOn(longDate(guest.expiresAt));
}

/** Accès du client final (EF-04) : invitation par adresse, limitée à ce projet et à 30 jours. */
export function GuestsPanel({ orgId, project, run }: PanelProps) {
  const workshop = useSessionStore((state) => state.organizations[0]?.name ?? '');
  const [email, setEmail] = useState('');
  const [name, setName] = useState(project.clientName);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  /** Invite (ou réinvite) une adresse et dit ce qu'il est advenu de l'e-mail. */
  const send = (address: string, guestName: string) =>
    run(async () => {
      setNotice('');
      const { invitation, email: invited } = await inviteGuest(orgId, project.id, { email: address, name: guestName });
      setNotice(invitation === 'sent' ? T.invitationSent(invited) : invitation === 'failed' ? T.invitationFailed : T.invitationSkipped);
    });

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    if (email.trim() === '') return;
    setBusy(true);
    if (await send(email, name)) setEmail('');
    setBusy(false);
  };

  const copy = async (guest: Guest) => {
    await navigator.clipboard.writeText(clientLink(project.id, guest.email)).catch(() => undefined);
    setCopied(guest.id);
  };

  return (
    <Panel title={T.accessTitle} delay={0.42}>
      <p className="flex items-start gap-2 text-[0.8125rem] leading-normal text-[var(--sf-muted)]">
        <ShieldCheck size={17} aria-hidden className="mt-0.5 shrink-0 text-[var(--sf-ink)]" />
        {T.accessRule}
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {project.guests.map((guest) => {
          const active = guest.revokedAt === null && Date.parse(guest.expiresAt) > Date.now();
          const link = clientLink(project.id, guest.email);
          return (
            <li key={guest.id} className="flex flex-col gap-2 rounded-[1.125rem] bg-white/55 p-3">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{guest.name || guest.email}</span>
                {guest.name ? <span className="truncate text-xs text-[var(--sf-muted)]">{guest.email}</span> : null}
                <span className="text-xs text-[var(--sf-muted)]">{guestState(guest)}</span>
              </span>
              <div className="flex flex-wrap gap-1.5">
                {active ? (
                  <>
                    <button type="button" onClick={() => void copy(guest)} className={SMALL}>
                      <Copy size={15} aria-hidden />
                      <span role="status">{copied === guest.id ? T.copied : T.copyLink}</span>
                    </button>
                    <a href={`mailto:${guest.email}?subject=${encodeURIComponent(T.mailSubject(project.title))}&body=${encodeURIComponent(T.mailBody(workshop, link))}`} className={SMALL}>
                      <Mail size={15} aria-hidden />
                      {T.sendByMail}
                    </a>
                    <button type="button" onClick={() => void run(() => revokeGuest(orgId, project.id, guest.id))} className={SMALL}>
                      {T.revoke}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => void send(guest.email, guest.name)} className={SMALL}>
                    {T.renew}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p role="status" className="text-[0.8125rem] leading-normal font-medium empty:hidden">
        {notice}
      </p>
      <form onSubmit={(event) => void invite(event)} className="flex flex-col gap-2">
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} aria-label={T.guestEmail} placeholder={T.guestEmailPlaceholder} autoComplete="off" inputMode="email" required className={TEXT_FIELD} />
        <div className="flex gap-2">
          <input value={name} onChange={(event) => setName(event.target.value)} aria-label={T.guestName} placeholder={T.guestName} maxLength={120} autoComplete="off" className={TEXT_FIELD} />
          <button type="submit" disabled={busy || email.trim() === ''} className={`${DARK_BUTTON} shrink-0`}>
            {busy ? T.inviting : T.invite}
          </button>
        </div>
      </form>
    </Panel>
  );
}
