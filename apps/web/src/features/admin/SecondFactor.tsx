import { Check, Clock, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { CodeField } from '@/features/account/components/CodeField';
import { PrimaryAction } from '@/features/account/components/PrimaryAction';
import { useSessionStore } from '@/features/account/sessionStore';
import { getSupabase } from '@/features/account/supabase';
import { Halos, QrCode } from '@/ui';
import { recordAdminSignIn } from './api';
import { Notice, Pill } from './components/AdminParts';
import { ADMIN_TEXT as T } from './messages';

type Factor = { id: string; enroll: { uri: string; secret: string } | null };

/** Masque l'adresse : `r•••••@domaine`. */
function mask(email: string | null): string {
  if (!email) return '';
  const [name = '', domain = ''] = email.split('@');
  return `${name.slice(0, 1)}${'•'.repeat(Math.max(1, Math.min(5, name.length - 1)))}@${domain}`;
}

let preparing: Promise<Factor> | null = null;

/**
 * Retrouve l'application déjà associée, ou en associe une. Une seule préparation à la fois :
 * deux associations lancées ensemble (double montage en développement) se gêneraient.
 */
function prepareFactor(): Promise<Factor> {
  preparing ??= (async (): Promise<Factor> => {
    const supabase = getSupabase();
    if (!supabase) throw new Error('not configured');
    const listed = await supabase.auth.mfa.listFactors();
    if (listed.error) throw listed.error;
    const verified = listed.data.totp.find((entry) => entry.status === 'verified');
    if (verified) return { id: verified.id, enroll: null };
    // Une association commencée puis abandonnée bloquerait la suivante : on la retire.
    for (const stale of listed.data.all.filter((entry) => entry.factor_type === 'totp' && entry.status !== 'verified')) {
      await supabase.auth.mfa.unenroll({ factorId: stale.id });
    }
    const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'SpaceFit admin' });
    if (enrolled.error) throw enrolled.error;
    return { id: enrolled.data.id, enroll: { uri: enrolled.data.totp.uri, secret: enrolled.data.totp.secret } };
  })().finally(() => {
    // Un échec ou un départ de l'écran : la prochaine visite repart d'une préparation neuve.
    setTimeout(() => (preparing = null), 0);
  });
  return preparing;
}

/**
 * Deuxième preuve de l'administrateur : le code d'une application d'authentification (TOTP).
 * À la première connexion, l'application est associée par un QR code ; ensuite, seul le code
 * est demandé. C'est Supabase Auth qui le vérifie et qui élève la session.
 */
export function SecondFactor() {
  const email = useSessionStore((state) => state.email);
  const refresh = useSessionStore((state) => state.refresh);
  const [factor, setFactor] = useState<Factor | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'invalid' | 'unavailable' | null>(null);

  useEffect(() => {
    let cancelled = false;
    prepareFactor().then(
      (prepared) => !cancelled && setFactor(prepared),
      () => !cancelled && setError('unavailable'),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const supabase = getSupabase();
    if (!supabase || !factor || code.length !== 6) return;
    setBusy(true);
    setError(null);
    const verified = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (verified.error) {
      setBusy(false);
      setCode('');
      return setError('invalid');
    }
    await recordAdminSignIn();
    await refresh().catch(() => undefined);
    setBusy(false);
  };

  return (
    <div className="sf-scene">
      <Halos />
      <main className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-6 px-5 pb-10 pt-5 lg:flex-row lg:items-center lg:gap-14 lg:px-10">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex items-center gap-2.5">
            <span aria-hidden className="sf-glass-dark grid size-11.5 place-items-center rounded-2xl text-[0.8125rem] font-semibold">
              SF
            </span>
            <span className="text-[0.9375rem] font-semibold tracking-tight">{T.brand}</span>
          </div>
          <h1 className="sf-title pt-4 text-[2.25rem] lg:text-[3.5rem]">
            <span>{T.secondTitle[0]}</span>
            <span>
              {T.secondTitle[1]}
              <span aria-hidden className="sf-star">
                *
              </span>
            </span>
          </h1>
          <p className="max-w-115 text-base leading-normal text-[var(--sf-soft)]">{T.secondIntro}</p>
          <div className="flex flex-wrap gap-2">
            <Pill>
              <ShieldCheck size={13} strokeWidth={2.2} aria-hidden />
              {T.secondOneAccount}
            </Pill>
            <Pill>
              <Clock size={13} strokeWidth={2.2} aria-hidden />
              {T.secondHour}
            </Pill>
          </div>
        </div>

        <form onSubmit={(event) => void submit(event)} className="sf-glass sf-rise flex w-full flex-col gap-4 rounded-[2.5rem] px-6 pb-6 pt-7 lg:max-w-117.5" noValidate>
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <Pill dark>
              <Check size={13} strokeWidth={2.2} aria-hidden />
              Étape 1
            </Pill>
            <span>{T.secondStep1(mask(email))}</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <h2 className="text-xl font-semibold tracking-tight">{T.secondStep2}</h2>
            <p className="text-[0.8125rem] leading-snug text-[var(--sf-soft)]">{factor?.enroll ? T.secondEnrollHint : T.secondVerifyHint}</p>
          </div>
          {factor?.enroll ? (
            <div className="flex flex-wrap items-center gap-4">
              <span className="rounded-2xl bg-white p-2">
                <QrCode value={factor.enroll.uri} size={148} label={T.secondQrLabel} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1 text-[0.8125rem] text-[var(--sf-soft)]">
                {T.secondSecret}
                <code className="break-all rounded-lg bg-white/80 px-2 py-1.5 font-mono text-xs text-[var(--sf-ink)]">{factor.enroll.secret}</code>
              </span>
            </div>
          ) : null}
          <CodeField value={code} onChange={setCode} invalid={error === 'invalid'} />
          {error ? <Notice tone="error">{error === 'invalid' ? T.secondInvalid : T.secondUnavailable}</Notice> : null}
          <PrimaryAction busy={busy} disabled={!factor || code.length !== 6}>
            {busy ? T.secondChecking : T.secondEnter}
          </PrimaryAction>
          <p className="text-xs leading-snug text-[var(--sf-soft)]">{T.secondLost}</p>
        </form>
      </main>
    </div>
  );
}
