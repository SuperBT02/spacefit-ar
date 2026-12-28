import type { Asset } from '@spacefit/contracts';
import { Check, Clock, RotateCw, Ruler, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';
import { REJECTION_LABEL, STATUS_LABEL } from '../messages';

interface AssetStatusPillProps {
  asset: Pick<Asset, 'status' | 'rejection' | 'analysis'>;
  className?: string;
}

/** État d'un fichier importé, en une étiquette. L'accent orange signale ce qui attend l'artisan. */
export function AssetStatusPill({ asset, className }: AssetStatusPillProps) {
  let icon: LucideIcon = Clock;
  let look = 'bg-white/88 text-[var(--sf-ink)]';
  let label: string = STATUS_LABEL[asset.status];
  if (asset.status === 'needs_confirmation') {
    icon = Ruler;
    look = 'bg-[var(--sf-star)] text-[var(--sf-ink)]';
    if (asset.analysis?.declaredUnit === null) label = 'Cote à saisir';
  } else if (asset.status === 'ready') {
    icon = Check;
    look = 'sf-glass-dark';
  } else if (asset.status === 'rejected') {
    icon = asset.rejection === 'out_of_tolerance' ? TriangleAlert : X;
    look = 'border-[1.5px] border-[var(--sf-ink)] text-[var(--sf-ink)]';
    if (asset.rejection) label = REJECTION_LABEL[asset.rejection];
  } else if (asset.status === 'failed' || asset.status === 'uploading') {
    icon = RotateCw;
    look = 'border-[1.5px] border-[var(--sf-ink)] text-[var(--sf-ink)]';
    if (asset.status === 'failed' && asset.rejection) label = REJECTION_LABEL[asset.rejection];
  }
  const Icon = icon;
  return (
    <span className={cn('inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap', look, className)}>
      <Icon size={13} strokeWidth={2.2} aria-hidden />
      {label}
    </span>
  );
}
