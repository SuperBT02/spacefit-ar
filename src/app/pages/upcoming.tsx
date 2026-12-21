import { Boxes, Images, ScanLine } from 'lucide-react';
import { UpcomingPage } from './UpcomingPage';

export function ArPage() {
  return (
    <UpcomingPage
      icon={ScanLine}
      phase="Phase 3 — prochaine étape"
      title="Essayer dans ma pièce"
      description="Placez un meuble du catalogue ou une création dans votre intérieur, à l’échelle réelle, depuis la caméra du téléphone."
      points={[
        'Android : réalité augmentée native (détection du sol, ancrage 1:1)',
        'iPhone : caméra en direct et export AR Quick Look (.usdz)',
        'Cotes réelles affichées autour de l’objet, changement de matière en direct',
      ]}
    />
  );
}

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
