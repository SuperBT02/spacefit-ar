import { Boxes, Images } from 'lucide-react';
import { UpcomingPage } from './UpcomingPage';

export function GalleryPage() {
  return (
    <UpcomingPage
      icon={Images}
      phase="Phase 4 — planifiée"
      title="Galerie photo"
      description="Les photos de vos essais : le meuble intégré dans votre pièce, sous plusieurs angles."
      points={[
        'Assistant de capture en 4 points de vue',
        'Planche multi-angles avec cotes incrustées',
        'Export individuel ou en pack',
      ]}
    />
  );
}

export function NotFoundPage() {
  return (
    <UpcomingPage
      icon={Boxes}
      phase="Erreur 404"
      title="Cette page n’existe pas"
      description="L’adresse est peut-être incomplète."
      points={[]}
    />
  );
}
