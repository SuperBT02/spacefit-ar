import type { SceneDocument } from '@spacefit/core/scene';
import { formatDimensions, type Dimensions, type DisplayUnit } from '@spacefit/core/units';
import { CAPTURE_ANGLES } from './angles';
import { drawCover } from './compose';

export interface SheetOptions {
  doc: SceneDocument;
  name: string;
  caption: string;
  size: Dimensions;
  unit: DisplayUnit;
  /** Photo de la pièce à placer derrière chaque vue ; `null` = fond studio. */
  backdrop: CanvasImageSource | null;
  backdropSize?: { width: number; height: number };
}

const TILE = { width: 1160, height: 760 };
const GAP = 24;
const MARGIN = 56;
const HEADER = 150;
const FOOTER = 70;
const FONT = '"Host Grotesk Variable", system-ui, sans-serif';

/**
 * Planche multi-angles : quatre rendus de l'objet (Face, 3/4 gauche, 3/4 droit, Profil)
 * avec ses cotes incrustées, sur fond studio ou sur la photo de la pièce, mis en page
 * avec un en-tête. Générée d'un clic, sans déplacer le téléphone.
 */
export async function buildSheet({ doc, name, caption, size, unit, backdrop, backdropSize }: SheetOptions): Promise<HTMLCanvasElement> {
  const { renderDocumentCanvas } = await import('@/three/thumbnails');
  const canvas = document.createElement('canvas');
  canvas.width = MARGIN * 2 + TILE.width * 2 + GAP;
  canvas.height = HEADER + TILE.height * 2 + GAP + FOOTER;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D indisponible : planche impossible.');
  await document.fonts.load(`700 40px ${FONT}`).catch(() => undefined);

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  // En-tête
  context.fillStyle = '#0e0e0e';
  context.beginPath();
  context.roundRect(MARGIN, 44, 64, 64, 18);
  context.fill();
  context.fillStyle = '#1b1d1c';
  context.textBaseline = 'alphabetic';
  context.font = `800 44px ${FONT}`;
  context.fillText(`${name} — planche 4 angles`, MARGIN + 88, 84);
  context.fillStyle = '#676b66';
  context.font = `500 26px ${FONT}`;
  context.fillText(`${caption} · ${formatDimensions(size, unit)} (L × P × H)`, MARGIN + 88, 122);

  CAPTURE_ANGLES.forEach((angle, index) => {
    const x = MARGIN + (index % 2) * (TILE.width + GAP);
    const y = HEADER + Math.floor(index / 2) * (TILE.height + GAP);
    context.save();
    context.beginPath();
    context.roundRect(x, y, TILE.width, TILE.height, 28);
    context.clip();
    if (backdrop && backdropSize) {
      drawCover(context, backdrop, backdropSize.width, backdropSize.height, x, y, TILE.width, TILE.height);
      // Voile léger : l'objet se détache de la photo de la pièce.
      context.fillStyle = 'rgb(255 255 255 / 0.18)';
      context.fillRect(x, y, TILE.width, TILE.height);
    } else {
      const gradient = context.createLinearGradient(0, y, 0, y + TILE.height);
      gradient.addColorStop(0, '#fbfaf7');
      gradient.addColorStop(1, '#e9e5dc');
      context.fillStyle = gradient;
      context.fillRect(x, y, TILE.width, TILE.height);
    }
    // Le canvas de rendu est partagé : on le copie avant de passer à la vue suivante.
    const view = renderDocumentCanvas(doc, { ...TILE, azimuth: angle.azimuth, elevation: 14, dimensions: true, unit });
    context.drawImage(view, x, y, TILE.width, TILE.height);
    context.restore();

    // Étiquette du point de vue
    context.font = `700 24px ${FONT}`;
    const labelWidth = context.measureText(angle.label).width + 36;
    context.fillStyle = 'rgb(20 22 21 / 0.7)';
    context.beginPath();
    context.roundRect(x + 22, y + 22, labelWidth, 44, 22);
    context.fill();
    context.fillStyle = '#ffffff';
    context.fillText(angle.label, x + 40, y + 53);
  });

  // Pied de page
  context.fillStyle = '#676b66';
  context.font = `500 22px ${FONT}`;
  const footerY = canvas.height - 28;
  context.fillText('SpaceFit AR · modèle 3D à l’échelle réelle 1:1 · cotes incrustées', MARGIN, footerY);
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(new Date());
  context.textAlign = 'right';
  context.fillText(date, canvas.width - MARGIN, footerY);
  context.textAlign = 'left';
  return canvas;
}
