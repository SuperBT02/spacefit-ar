import { useEffect, useState } from 'react';
import { fetchGuestRenderFile, fetchGuestRenders } from './api';
import { recipeLabel, RENDER_TEXT as T } from './messages';

interface GuestRendersProps {
  projectId: string;
  /** Version affichée : seules ses images sont montrées. */
  versionId: string;
  /** Nom du meuble, pour le texte de remplacement des images. */
  title: string;
}

interface Shown {
  id: string;
  url: string;
  alt: string;
}

/**
 * Images photoréalistes que l'atelier a jointes à la version que le client regarde. Rien ne
 * s'affiche tant qu'il n'y en a pas : le client ne lance aucun rendu lui-même.
 */
export function GuestRenders({ projectId, versionId, title }: GuestRendersProps) {
  const [images, setImages] = useState<Shown[]>([]);

  useEffect(() => {
    let alive = true;
    setImages([]);
    void (async () => {
      try {
        const renders = (await fetchGuestRenders(projectId)).filter((render) => render.versionId === versionId).slice(0, 4);
        // Liens signés de courte durée, demandés au moment de l'affichage.
        const files = await Promise.all(renders.map(async (render) => ({ id: render.id, url: (await fetchGuestRenderFile(projectId, render.id)).url, alt: `${title}, ${recipeLabel(render.recipe).toLowerCase()}` })));
        if (alive) setImages(files);
      } catch {
        // Sans images, l'écran reste complet : la vue 3D suffit.
      }
    })();
    return () => {
      alive = false;
    };
  }, [projectId, versionId, title]);

  if (images.length === 0) return null;
  return (
    <section aria-label={T.guestTitle} className="flex flex-col gap-2.5">
      <h2 className="text-base font-semibold tracking-tight">{T.guestTitle}</h2>
      <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 sm:grid-cols-2">
        {images.map((image) => (
          <li key={image.id}>
            <a href={image.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-[1.25rem]">
              <img src={image.url} alt={image.alt} className="block w-full" />
            </a>
          </li>
        ))}
      </ul>
      <p className="text-xs text-[var(--sf-muted)]">{T.guestCaption}</p>
    </section>
  );
}
