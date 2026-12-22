import { useEffect, useRef } from 'react';

/**
 * Dit un message à voix haute quand il change (synthèse vocale du navigateur, en français).
 * Complète les annonces pour lecteurs d'écran : utile téléphone en main, les yeux sur la
 * pièce. Sans effet si la synthèse vocale est absente ou si l'option est désactivée.
 */
export function useVoice(message: string | null, enabled: boolean): void {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !message || message === last.current) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    last.current = message;
    // Un petit délai : une consigne qui ne tient pas une demi-seconde n'est pas lue.
    const timer = setTimeout(() => {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(message);
      utterance.lang = 'fr-FR';
      window.speechSynthesis.speak(utterance);
    }, 500);
    return () => clearTimeout(timer);
  }, [message, enabled]);

  useEffect(
    () => () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    },
    [],
  );
}
