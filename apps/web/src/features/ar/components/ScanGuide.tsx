import { Smartphone } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ScanHint, SurfaceKind } from '../arStore';

interface ScanGuideProps {
  surface: SurfaceKind;
  hint: ScanHint;
}

interface Advice {
  title: string;
  detail: string;
  /** Le geste à faire est-il encore le balayage (animation), ou une correction ? */
  tone: 'scan' | 'ready' | 'warning';
}

/** Consigne du moment : ce qui bloque d'abord, sinon l'étape en cours. */
export function scanAdvice(surface: SurfaceKind, hint: ScanHint): Advice {
  if (hint === 'tracking-lost') {
    return { title: 'Position perdue', detail: 'Tenez le téléphone immobile quelques secondes, face à une zone bien éclairée.', tone: 'warning' };
  }
  if (hint === 'too-fast') return { title: 'Plus lentement', detail: 'Le téléphone bouge trop vite pour reconnaître le sol.', tone: 'warning' };
  if (surface === 'floor') return { title: 'Sol détecté', detail: 'Visez l’endroit voulu, puis touchez « Placer ici ».', tone: 'ready' };
  if (surface === 'raised') {
    return { title: 'Surface surélevée', detail: 'C’est une table ou un lit, pas le sol. Visez plus bas, ou placez ici si c’est voulu.', tone: 'warning' };
  }
  if (surface === 'wall') return { title: 'Surface verticale', detail: 'Un meuble se pose au sol : inclinez le téléphone vers le bas.', tone: 'warning' };
  if (hint === 'aim-lower') return { title: 'Visez le sol', detail: 'Inclinez le téléphone vers le bas, à un ou deux mètres devant vous.', tone: 'warning' };
  if (hint === 'stalled') {
    return {
      title: 'Le sol n’est pas encore reconnu',
      detail: 'Allumez la lumière et visez une zone avec du relief ou des motifs : tapis, parquet, pied de meuble. Un sol uni ou brillant se détecte mal.',
      tone: 'warning',
    };
  }
  return { title: 'Balayez le sol', detail: 'Déplacez lentement le téléphone de gauche à droite en visant le sol.', tone: 'scan' };
}

const STEPS = ['Balayer', 'Viser', 'Placer'] as const;

/**
 * Guidage du scan en AR native : une animation du geste à faire, la consigne adaptée à ce
 * qui bloque (vitesse, visée, lumière, type de surface) et l'étape en cours. Le texte est
 * annoncé aux lecteurs d'écran ; l'animation s'arrête si l'utilisateur réduit les animations.
 */
export function ScanGuide({ surface, hint }: ScanGuideProps) {
  const advice = scanAdvice(surface, hint);
  const step = surface === 'floor' || surface === 'raised' ? 1 : 0;
  return (
    <div className="mx-auto mt-2 w-[min(19rem,calc(100%-5.5rem))] rounded-2xl bg-black/75 px-4 py-3 text-center" role="status" aria-live="polite">
      <div className="relative mx-auto mb-2 h-12 w-32" aria-hidden>
        {/* Le sol, et le téléphone qui le balaie. */}
        <span className={cn('absolute inset-x-2 bottom-1 h-1 rounded-full', advice.tone === 'ready' ? 'bg-emerald-300' : 'bg-white/35')} />
        <span
          className={cn(
            'absolute bottom-2.5 left-1/2 -ml-3.5 grid h-9 w-7 place-items-center',
            advice.tone === 'scan' && 'animate-scan-sweep',
            advice.tone === 'warning' && 'text-amber-300',
            advice.tone === 'ready' && 'text-emerald-300',
          )}
        >
          <Smartphone size={28} strokeWidth={1.75} />
        </span>
      </div>
      <p className="text-sm leading-tight font-semibold">{advice.title}</p>
      <p className="mt-0.5 text-xs leading-snug font-medium text-white/85 text-pretty">{advice.detail}</p>
      <ol className="mt-2.5 flex justify-center gap-1.5" aria-label="Étapes du placement">
        {STEPS.map((label, index) => (
          <li
            key={label}
            aria-current={index === step ? 'step' : undefined}
            className={cn(
              'rounded-full px-2.5 py-0.5 text-[0.6875rem] font-semibold',
              index < step ? 'bg-white/25 text-white' : index === step ? 'bg-white text-ink' : 'bg-white/10 text-white/70',
            )}
          >
            {index + 1} · {label}
          </li>
        ))}
      </ol>
    </div>
  );
}
