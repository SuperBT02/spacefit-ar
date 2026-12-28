/** Nom de fichier sûr à partir d'un titre : sans accents, en minuscules, séparé par des tirets. */
export function slugify(name: string, fallback = 'objet'): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || fallback
  );
}

/** Déclenche le téléchargement d'un contenu généré dans le navigateur. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Adresse complète d'une route de l'application (`base` de GitHub Pages + routage par hash). */
export function appUrl(route: string): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}#${route}`;
}

/** L'adresse n'est joignable que depuis cet ordinateur (un téléphone ne peut pas l'ouvrir). */
export function isLocalOnlyOrigin(): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
}
