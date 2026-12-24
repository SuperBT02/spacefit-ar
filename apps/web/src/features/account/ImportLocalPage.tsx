import { Check, Cloud, Smartphone, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { cn } from '@/lib/cn';
import { listCreations, type StoredCreation } from '@/lib/persistence/creations';
import { listForeignIds, markRepriseDone, setDeviceOnly } from '@/lib/sync/syncStorage';
import { AccountScreen } from './components/AccountScreen';
import { CreationThumb } from './components/CreationThumb';
import { PrimaryAction } from './components/PrimaryAction';
import { StepHeader } from './components/StepHeader';
import { ACCOUNT_TEXT as T } from './messages';
import { useSessionStore } from './sessionStore';

type Choice = 'workshop' | 'device';
const SHOWN = 3;

/**
 * Troisième étape : que faire des créations présentes sur l'appareil avant la connexion ?
 * Rien n'est supprimé ; « sur cet appareil » les exclut seulement de la synchronisation.
 */
export function ImportLocalPage() {
  const navigate = useNavigate();
  const status = useSessionStore((state) => state.status);
  const organization = useSessionStore((state) => state.organizations[0]);
  const [creations, setCreations] = useState<StoredCreation[] | null>(null);
  const [choice, setChoice] = useState<Choice>('workshop');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!organization) return;
    let cancelled = false;
    Promise.all([listCreations(), listForeignIds(organization.id)]).then(
      ([all, foreign]) => !cancelled && setCreations(all.filter((creation) => !foreign.has(creation.doc.id))),
      () => !cancelled && setCreations([]),
    );
    return () => {
      cancelled = true;
    };
  }, [organization]);

  if (status === 'signed-out') return <Navigate to="/connexion" replace />;
  if (creations?.length === 0) return <Navigate to="/atelier/creations" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!organization || !creations) return;
    setBusy(true);
    if (choice === 'device') await setDeviceOnly(organization.id, creations.map((creation) => creation.doc.id));
    await markRepriseDone(organization.id);
    navigate('/atelier/creations', { replace: true });
  };

  const shown = creations?.slice(0, SHOWN) ?? [];
  const more = (creations?.length ?? 0) - shown.length;

  return (
    <AccountScreen>
      <StepHeader current={3} total={3} closeTo="/atelier/creations" />
      <form onSubmit={(event) => void submit(event)} className="flex flex-1 flex-col gap-4 pt-2">
        <div className="flex flex-col gap-1.5">
          <h1 className="acct-rise text-lg font-semibold tracking-tight">{creations ? T.repriseTitle(creations.length) : ' '}</h1>
          <p className="text-[0.8125rem] leading-normal text-[var(--acct-muted)]">{T.repriseIntro}</p>
        </div>

        <ul className="flex gap-2">
          {shown.map((creation, index) => (
            <li key={creation.doc.id} className="acct-rise flex min-w-0 flex-1 flex-col gap-2" style={{ animationDelay: `${0.08 * index}s` }}>
              <div className="acct-glass relative grid h-32 place-items-center overflow-hidden rounded-[1.6rem]">
                <CreationThumb blob={creation.thumbnail} className="h-28 w-full object-contain" />
                {index === SHOWN - 1 && more > 0 ? (
                  <span className="acct-glass-dark absolute right-2 top-2 rounded-full px-2.5 py-1 text-xs font-medium">{T.repriseMore(more)}</span>
                ) : null}
              </div>
              <span className="acct-glass truncate rounded-full px-2 py-2.5 text-center text-xs font-medium">{creation.doc.name}</span>
            </li>
          ))}
        </ul>

        <fieldset className="flex flex-col gap-3">
          <legend className="acct-rise mb-3 text-lg font-semibold tracking-tight" style={{ animationDelay: '0.3s' }}>
            {T.repriseQuestion}
          </legend>
          <div className="flex gap-2">
            <ModeCard icon={Cloud} title={T.repriseWorkshop} hint={`${organization?.name ?? ''}. ${T.repriseWorkshopHint}`} selected={choice === 'workshop'} onSelect={() => setChoice('workshop')} delay={0.38} />
            <ModeCard icon={Smartphone} title={T.repriseDevice} hint={T.repriseDeviceHint} selected={choice === 'device'} onSelect={() => setChoice('device')} delay={0.46} />
          </div>
        </fieldset>

        <div className="acct-glass acct-rise flex items-center gap-3 rounded-3xl px-3.5 py-3" style={{ animationDelay: '0.6s' }}>
          <span aria-hidden className="grid size-10.5 shrink-0 place-items-center rounded-full bg-white/70">
            <Check size={18} />
          </span>
          <span className="text-[0.8125rem] leading-snug text-[var(--acct-soft)]">{T.repriseNote}</span>
        </div>

        <div className="flex-1" />
        <PrimaryAction busy={busy} disabled={!creations}>
          {T.continue}
        </PrimaryAction>
      </form>
    </AccountScreen>
  );
}

interface ModeCardProps {
  icon: LucideIcon;
  title: string;
  hint: string;
  selected: boolean;
  onSelect: () => void;
  delay: number;
}

function ModeCard({ icon: Icon, title, hint, selected, onSelect, delay }: ModeCardProps) {
  return (
    <label
      className={cn(
        'acct-rise flex min-w-0 flex-1 cursor-pointer flex-col gap-10 rounded-[1.75rem] p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--acct-ink)]',
        selected ? 'acct-glass-dark' : 'acct-glass',
      )}
      style={{ animationDelay: `${delay}s` }}
    >
      <input type="radio" name="reprise" checked={selected} onChange={onSelect} className="sr-only" />
      <span aria-hidden className={cn('grid size-11.5 place-items-center rounded-full text-[var(--acct-ink)]', selected ? 'bg-white' : 'bg-white/70')}>
        <Icon size={20} />
      </span>
      <span className="flex flex-col gap-1">
        <span className="text-[0.9375rem] font-semibold leading-tight tracking-tight">{title}</span>
        <span className={cn('text-xs leading-snug', selected ? 'text-white/75' : 'text-[var(--acct-muted)]')}>{hint}</span>
      </span>
    </label>
  );
}
