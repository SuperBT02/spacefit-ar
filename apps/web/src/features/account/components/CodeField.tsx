import { cn } from '@/lib/cn';
import { ACCOUNT_TEXT } from '../messages';

const LENGTH = 6;

interface CodeFieldProps {
  value: string;
  onChange: (code: string) => void;
  invalid: boolean;
}

/**
 * Saisie du code à 6 chiffres. Un seul champ réel (collage, saisie automatique du code reçu,
 * lecteurs d'écran) ; les six cases en verre ne font que l'afficher.
 */
export function CodeField({ value, onChange, invalid }: CodeFieldProps) {
  const cells = Array.from({ length: LENGTH }, (_, index) => value[index] ?? '');
  return (
    <div className="relative rounded-[1.25rem] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-[var(--acct-ink)]">
      <div aria-hidden className="flex justify-between">
        {cells.map((digit, index) => {
          const active = index === Math.min(value.length, LENGTH - 1) && value.length < LENGTH;
          return (
            <span
              key={index}
              className={cn(
                'acct-rise grid h-16 w-[14.5%] place-items-center rounded-[1.25rem] text-2xl font-semibold',
                active ? 'acct-glass-dark' : 'acct-glass',
                invalid && 'outline outline-2 outline-[var(--acct-signal)]',
              )}
              style={{ animationDelay: `${0.08 * index}s` }}
            >
              {active ? <span className="acct-caret h-6.5 w-0.5 bg-white" /> : digit}
            </span>
          );
        })}
      </div>
      <input
        id="acct-code"
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, LENGTH))}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={LENGTH}
        autoFocus
        aria-label={ACCOUNT_TEXT.codeLabel}
        aria-invalid={invalid}
        className="absolute inset-0 h-full w-full cursor-text rounded-[1.25rem] opacity-0"
      />
    </div>
  );
}
