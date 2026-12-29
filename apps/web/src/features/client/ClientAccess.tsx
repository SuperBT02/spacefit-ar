import { Mail, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { CodeField } from '@/features/account/components/CodeField';
import { PrimaryAction } from '@/features/account/components/PrimaryAction';
import { getSupabase } from '@/features/account/supabase';
import { Logo } from '@/ui';
import { CLIENT_TEXT as T, clientError, type ClientErrorKey } from './messages';

const RESEND_DELAY_S = 60;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Masque une adresse pour l'afficher : « so•••@exemple.com ». */
const mask = (email: string): string => email.replace(/^(.{1,2})[^@]*/, '$1•••');

interface ClientAccessProps {
  /** Adresse invitée, portée par le lien : le code part sans ressaisie. */
  invitedEmail: string | null;
}

/**
 * Accès du client final (EF-04) : pas de compte ni de mot de passe, un code à 6 chiffres envoyé à
 * l'adresse que l'artisan a invitée. C'est la base qui décide ensuite si cette adresse a un accès.
 */
export function ClientAccess({ invitedEmail }: ClientAccessProps) {
  const supabase = getSupabase();
  const [email, setEmail] = useState(invitedEmail ?? '');
  const [step, setStep] = useState<'email' | 'code'>(invitedEmail ? 'code' : 'email');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ClientErrorKey | null>(null);
  const [wait, setWait] = useState(0);
  const sentOnce = useRef(false);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const sendCode = async (address: string) => {
    if (!EMAIL.test(address)) return setError('email_invalid');
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error: failure } = await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: true } });
    setBusy(false);
    // Inscription fermée : le serveur n'envoie un code qu'à une adresse invitée à un projet.
    if (failure) return setError(/signup_closed/.test(failure.message) ? 'not_invited' : failure.status === 429 ? 'rate_limited' : 'send_failed');
    setEmail(address);
    setCode('');
    setWait(RESEND_DELAY_S);
    setStep('code');
  };

  // Lien reçu de l'artisan : le code part dès l'ouverture, une seule fois.
  useEffect(() => {
    if (!invitedEmail || sentOnce.current) return;
    sentOnce.current = true;
    void sendCode(invitedEmail);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- envoi unique à l'ouverture du lien
  }, [invitedEmail]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (step === 'email') return void sendCode(email.trim());
    if (!supabase || code.length !== 6) return;
    setBusy(true);
    setError(null);
    const { error: failure } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
    // En cas de succès, la session s'ouvre et la page affiche le projet : rien d'autre à faire ici.
    if (failure) {
      setBusy(false);
      setError('code_invalid');
    }
  };

  return (
    <AccountScreen>
      <div className="flex items-center gap-2.5">
        <Logo />
        <span className="text-xs text-[var(--sf-muted)]">{T.with}</span>
      </div>
      <h1 className="sf-title pt-2 text-[2.375rem]">
        <span>{T.accessTitle[0]}</span>
        <span>
          {T.accessTitle[1]}
          <span aria-hidden className="sf-star">
            *
          </span>
        </span>
      </h1>
      <p className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">{step === 'code' ? T.accessIntro : T.emailIntro}</p>
      {supabase ? null : (
        <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">
          {T.notConfigured}
        </p>
      )}

      <form onSubmit={(event) => void submit(event)} className="flex flex-1 flex-col gap-3 pt-2" noValidate>
        {step === 'code' ? (
          <>
            <CodeField value={code} onChange={setCode} invalid={error === 'code_invalid'} />
            <p className="text-center text-[0.8125rem] leading-normal text-[var(--sf-soft)]">
              {T.sentTo(mask(email))}{' '}
              {wait > 0 ? (
                <span className="tabular-nums">{T.resendIn(wait)}</span>
              ) : (
                <button type="button" onClick={() => void sendCode(email)} className="min-h-11 font-semibold underline underline-offset-4">
                  {T.resend}
                </button>
              )}
            </p>
          </>
        ) : (
          <div className="sf-glass sf-rise flex min-h-15 items-center gap-2.5 rounded-full px-2">
            <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-white/70">
              <Mail size={18} />
            </span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={T.emailPlaceholder}
              aria-label={T.emailLabel}
              aria-invalid={error === 'email_invalid'}
              autoComplete="email"
              inputMode="email"
              className="h-11 min-w-0 flex-1 rounded-full bg-transparent pr-3 text-[0.9375rem] placeholder:text-[var(--sf-muted)]"
            />
          </div>
        )}
        <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
          {error ? clientError(error) : ''}
        </p>
        <PrimaryAction busy={busy} disabled={!supabase || (step === 'code' && code.length !== 6)}>
          {step === 'code' ? (busy ? T.opening : T.open) : busy ? T.sending : T.sendCode}
        </PrimaryAction>
        {step === 'code' ? (
          <button type="button" onClick={() => setStep('email')} className="min-h-11 self-center text-[0.8125rem] font-medium underline underline-offset-4">
            {T.changeEmail}
          </button>
        ) : null}
        <div className="mt-auto flex items-center gap-2.5 pt-4">
          <ShieldCheck size={20} aria-hidden className="shrink-0" />
          <span className="text-xs leading-normal text-[var(--sf-soft)]">{T.privacy}</span>
        </div>
      </form>
    </AccountScreen>
  );
}
