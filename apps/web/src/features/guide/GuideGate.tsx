import { useEffect, type ReactNode } from 'react';
import { useSessionStore } from '@/features/account/sessionStore';
import { useAccessStore } from '@/stores/accessStore';
import { GUIDE_TEXT, PAGE_GUIDES } from './content';
import { useGuideStore } from './guideStore';
import type { GuidedPage } from './pages';
import { StepGuide } from './StepGuide';

interface GuideGateProps {
  page: GuidedPage;
  children: ReactNode;
}

/**
 * Passage avant une page qui ne doit pas s'ouvrir sous son guide : l'essai à la caméra. Le
 * guide occupe l'écran, et la page (donc la caméra) ne démarre qu'une fois qu'il est lu ou
 * ignoré. Seul un artisan a un guide : un client invité entre directement.
 */
export function GuideGate({ page, children }: GuideGateProps) {
  const member = useAccessStore((state) => state.level === 'member');
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const status = useGuideStore((store) => store.status);
  const state = useGuideStore((store) => store.state);
  const load = useGuideStore((store) => store.load);
  const markSeen = useGuideStore((store) => store.markSeen);
  const stop = useGuideStore((store) => store.stop);

  useEffect(() => {
    if (member && orgId) void load(orgId);
  }, [member, orgId, load]);

  if (!member) return children;
  // L'état arrive : mieux vaut un instant d'attente qu'une caméra ouverte sous le guide.
  if (status === 'idle' || status === 'loading') return <div className="fixed inset-0 bg-ink" role="status" aria-label={GUIDE_TEXT.loading} />;
  if (state && !state.stopped && !state.seen.includes(page)) {
    return <StepGuide guide={PAGE_GUIDES[page]} variant="screen" onDone={() => markSeen(page)} onStopAll={stop} />;
  }
  return children;
}
