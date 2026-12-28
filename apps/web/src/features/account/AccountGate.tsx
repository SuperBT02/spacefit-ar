import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { useSessionStore } from './sessionStore';

/** Démarre le suivi de la session pour les écrans de compte qu'il enveloppe. */
export function AccountGate() {
  const start = useSessionStore((state) => state.start);
  useEffect(() => start(), [start]);
  return <Outlet />;
}
