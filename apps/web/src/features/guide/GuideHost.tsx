import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { useSessionStore } from '@/features/account/sessionStore';
import { PAGE_GUIDES } from './content';
import { useGuideStore } from './guideStore';
import { guideToShow } from './pages';
import { StepGuide } from './StepGuide';
import { WelcomeGuide } from './WelcomeGuide';

/**
 * Guide de première connexion de la cible saas, monté une fois au-dessus des routes. Il lit
 * l'état gardé avec le compte, puis montre l'accueil ou le guide de la page ouverte, une seule
 * fois chacun. L'essai à la caméra a son propre passage (`GuideGate`), avant la caméra.
 */
export function GuideHost() {
  const { pathname } = useLocation();
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const state = useGuideStore((store) => store.state);
  const load = useGuideStore((store) => store.load);
  const reset = useGuideStore((store) => store.reset);
  const markSeen = useGuideStore((store) => store.markSeen);
  const stop = useGuideStore((store) => store.stop);

  useEffect(() => {
    if (orgId) void load(orgId);
    else if (sessionStatus === 'signed-out') reset();
  }, [orgId, sessionStatus, load, reset]);

  const show = guideToShow(state, pathname);
  if (show.kind === 'welcome') return <WelcomeGuide onChoose={() => markSeen('welcome')} onSkip={stop} />;
  if (show.kind === 'page' && show.page !== 'ar') {
    const { page } = show;
    return <StepGuide key={page} guide={PAGE_GUIDES[page]} onDone={() => markSeen(page)} onStopAll={stop} />;
  }
  return null;
}
