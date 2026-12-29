import { useEffect, useState } from 'react';
import type { Box } from './placement';

/** Temps laissé à la page pour afficher l'élément à montrer (chargement, entrée animée). */
const WAIT_MS = 2500;
const POLL_MS = 150;
/** Sans élément à montrer, la carte attend quand même que la page se pose. */
const SETTLE_MS = 350;

function visibleMatch(selector: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden') return element;
  }
  return null;
}

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function boxOf(element: HTMLElement): Box {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

export interface GuideTarget {
  /** Faux tant que la page n'est pas prête : la carte ne s'affiche pas encore. */
  ready: boolean;
  /** Emplacement de l'élément montré, ou `null` si l'étape ne montre rien (ou ne l'a pas trouvé). */
  box: Box | null;
}

/**
 * Cherche l'élément qu'une étape montre, l'amène à l'écran et suit sa position (défilement,
 * redimensionnement). Tout passe par `setTimeout` et des événements : rien ne tourne en continu.
 */
export function useGuideTarget(selector: string | undefined, settleMs: number = SETTLE_MS): GuideTarget {
  const [target, setTarget] = useState<GuideTarget>({ ready: false, box: null });

  useEffect(() => {
    let element: HTMLElement | null = null;
    let cancelled = false;
    const timers: number[] = [];
    const later = (run: () => void, delay: number): void => {
      timers.push(window.setTimeout(run, delay));
    };
    const measure = (): void => {
      if (cancelled) return;
      // L'élément a pu disparaître (panneau replié) : l'étape continue sans rien entourer.
      setTarget({ ready: true, box: element?.isConnected ? boxOf(element) : null });
    };

    if (!selector) {
      later(measure, settleMs);
    } else {
      const started = Date.now();
      const search = (): void => {
        if (cancelled) return;
        element = visibleMatch(selector);
        if (!element && Date.now() - started < WAIT_MS) return later(search, POLL_MS);
        element?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
        measure();
        // Le défilement doux et les entrées animées déplacent l'élément après coup.
        later(measure, 300);
        later(measure, 800);
      };
      search();
    }

    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelled = true;
      for (const timer of timers) window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [selector, settleMs]);

  return target;
}
