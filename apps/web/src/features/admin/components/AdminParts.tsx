import type { OrgStatus } from '@spacefit/contracts';
import { Check, Clock, Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { STATUS_LABEL } from '../messages';

/* Petites briques des écrans admin. Fichier de composants de présentation, sans état. */

export const PANEL = 'sf-glass sf-rise rounded-[2.125rem]';
export const FIELD = 'h-12.5 w-full min-w-0 rounded-2xl border border-white/90 bg-white/70 px-3.5 text-[0.9375rem]';
export const LABEL = 'text-xs font-medium text-[var(--sf-soft)]';
export const TH = 'border-b border-black/10 px-3.5 py-3 text-left text-xs font-semibold text-[var(--sf-soft)]';
export const TD = 'border-b border-black/[0.08] px-3.5 py-3.5 align-middle text-sm';
export const NUM = 'text-right tabular-nums';

export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <h1 className="sf-title text-[2.5rem] lg:text-[3.5rem]">
      <span>
        {children}
        <span aria-hidden className="sf-star">
          *
        </span>
      </span>
    </h1>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-[1.375rem] font-semibold tracking-tight">{children}</h2>
      {aside}
    </div>
  );
}

export function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="sf-card flex min-w-0 flex-[1_1_9.5rem] flex-col gap-1 rounded-[1.625rem] px-5 py-4.5">
      <span className="text-[0.8125rem] text-[var(--sf-soft)]">{label}</span>
      <span className="text-[2.375rem] font-medium leading-none tracking-tighter">{value}</span>
      <span className="text-xs text-[var(--sf-soft)]">{sub}</span>
    </div>
  );
}

export function Pill({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <span className={cn('inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold', dark ? 'sf-glass-dark' : 'bg-white/90')}>
      {children}
    </span>
  );
}

export function StatePill({ status }: { status: OrgStatus }) {
  const Icon = status === 'active' ? Check : status === 'pending' ? Clock : Lock;
  return (
    <Pill dark={status === 'suspended'}>
      <Icon size={13} strokeWidth={2.2} aria-hidden />
      {STATUS_LABEL[status]}
    </Pill>
  );
}

/** Barre de part, avec son pourcentage en chiffres : la valeur ne repose pas sur la seule longueur. */
export function ShareBar({ percent }: { percent: number }) {
  return (
    <span className="inline-flex w-full items-center gap-2">
      <span aria-hidden className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-white/80">
        <span className="block h-full rounded-full bg-[var(--sf-ink)]" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
      </span>
      <span className="min-w-9.5 text-right tabular-nums">{percent} %</span>
    </span>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
  return (
    <div role="group" aria-label={label} className="sf-glass inline-flex flex-wrap gap-0.5 rounded-full p-1">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cn('min-h-11 rounded-full px-4 text-sm font-medium', value === key && 'sf-glass-dark')}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' }) {
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={cn('text-sm leading-snug', tone === 'error' ? 'font-medium text-[var(--sf-signal)]' : 'text-[var(--sf-soft)]')}>
      {children}
    </p>
  );
}
