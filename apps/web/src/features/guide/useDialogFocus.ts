import { useCallback, useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface DialogFocus<T extends HTMLElement> {
  ref: RefObject<T | null>;
  /** À poser sur la boîte de dialogue : garde Tab à l'intérieur. */
  onKeyDown: (event: KeyboardEvent<T>) => void;
}

/** Rend le focus à l'élément qui l'avait avant l'ouverture, quand le guide se ferme. */
export function useRestoreFocus(): void {
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      // L'élément a pu quitter la page (changement de route) : le navigateur garde alors le sien.
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
}

/**
 * Focus d'une boîte de dialogue : il y entre dès qu'elle est affichée (`shown`), et Tab y
 * tourne en rond.
 */
export function useDialogFocus<T extends HTMLElement>(shown = true): DialogFocus<T> {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    if (shown) ref.current?.focus({ preventScroll: true });
  }, [shown]);

  const onKeyDown = useCallback((event: KeyboardEvent<T>) => {
    if (event.key !== 'Tab') return;
    const box = ref.current;
    if (!box) return;
    const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.offsetParent !== null);
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return event.preventDefault();
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === box)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }, []);

  return { ref, onKeyDown };
}
