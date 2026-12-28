import { Check, TriangleAlert } from 'lucide-react';
import type { PlacementCheck } from '@spacefit/core/fit';
import { shortVerdict } from '@/features/fit/fitMessages';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';

interface VerdictChipProps {
  placement: PlacementCheck;
  className?: string;
}

/** Étiquette « Ça rentre » / « Trop large de 20 cm » d'un meuble, selon l'emplacement saisi. */
export function VerdictChip({ placement, className }: VerdictChipProps) {
  const unit = usePrefsStore((state) => state.unit);
  const blocked = placement.status === 'no';
  const Icon = blocked ? TriangleAlert : Check;
  return (
    <span
      className={cn(
        'inline-flex h-7.5 items-center gap-1.5 rounded-full bg-white/85 px-2.5 text-xs font-semibold whitespace-nowrap',
        blocked ? 'text-accent' : 'text-ink',
        className,
      )}
    >
      <Icon size={13} strokeWidth={2.2} aria-hidden />
      {shortVerdict(placement, unit)}
    </span>
  );
}