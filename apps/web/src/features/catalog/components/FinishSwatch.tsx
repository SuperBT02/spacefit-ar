import type { Finish } from '../data/types';

interface FinishSwatchProps {
  finish: Finish;
  /** Diamètre en pixels. */
  size?: number;
}

/** Pastille bicolore représentant les deux matières principales d'une finition. */
export function FinishSwatch({ finish, size = 16 }: FinishSwatchProps) {
  const [first, second] = finish.swatch;
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full ring-1 ring-ink/10"
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${first} 0 50%, ${second} 50% 100%)`,
      }}
    />
  );
}
