import { CircleHelp } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/cn';
import { GUIDE_TEXT as T } from './content';
import { useGuideStore } from './guideStore';

/** « Revoir le guide » : le guide de première connexion reprend depuis l'accueil. */
export function ReplayGuideButton({ className }: { className?: string }) {
  const restart = useGuideStore((store) => store.restart);
  const [busy, setBusy] = useState(false);

  const replay = async (): Promise<void> => {
    setBusy(true);
    // Sans réponse du serveur, rien ne change : le bouton peut être repris.
    await restart().catch(() => undefined);
    setBusy(false);
  };

  return (
    <button
      type="button"
      onClick={() => void replay()}
      disabled={busy}
      title={T.replayHint}
      className={cn('sf-glass inline-flex min-h-13 items-center gap-2.5 rounded-full px-5 text-[0.9375rem] font-medium disabled:opacity-60', className)}
    >
      <CircleHelp size={18} aria-hidden />
      {T.replay}
    </button>
  );
}
