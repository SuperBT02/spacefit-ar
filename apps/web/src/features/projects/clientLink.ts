/**
 * Lien à ouvrir par le client pour voir son projet. L'adresse invitée y figure pour que le code
 * parte sans ressaisie ; elle ne donne aucun accès à elle seule (il faut le code reçu par e-mail).
 */
export function clientLink(projectId: string, email: string): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#/client/${encodeURIComponent(projectId)}?e=${encodeURIComponent(email)}`;
}
