import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three';

/** Taille de la silhouette de référence (m) : la stature moyenne d'un adulte en Europe. */
export const FIGURE_HEIGHT = 1.75;
/** Largeur du panneau qui porte la silhouette (m), bras le long du corps. */
export const FIGURE_WIDTH = 0.62;
/** Bandeau au-dessus de la tête pour l'étiquette de taille (m). */
export const FIGURE_LABEL_BAND = 0.2;

const PIXELS_PER_METER = 420;

/**
 * Silhouette humaine dessinée au canvas (aucune image externe) : une figure d'échelle comme
 * en dessin d'architecture, debout de face, avec sa taille en étiquette. Elle donne la mesure
 * d'un meuble d'un coup d'œil, sans caméra ni AR.
 */
export function createScaleFigureTexture(label: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(FIGURE_WIDTH * PIXELS_PER_METER);
  canvas.height = Math.round((FIGURE_HEIGHT + FIGURE_LABEL_BAND) * PIXELS_PER_METER);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D indisponible.');

  const H = FIGURE_HEIGHT * PIXELS_PER_METER;
  const top = FIGURE_LABEL_BAND * PIXELS_PER_METER;
  const cx = canvas.width / 2;
  // Coordonnées en fractions de la stature : x depuis l'axe du corps, y depuis le sommet du crâne.
  const px = (x: number) => cx + x * H;
  const py = (y: number) => top + y * H;

  context.fillStyle = '#3b423e';
  context.strokeStyle = '#3b423e';
  context.lineCap = 'round';
  context.lineJoin = 'round';

  // Tête et cou.
  context.beginPath();
  context.ellipse(px(0), py(0.062), 0.043 * H, 0.062 * H, 0, 0, Math.PI * 2);
  context.fill();
  context.fillRect(px(-0.021), py(0.11), 0.042 * H, 0.05 * H);

  // Buste : épaules, taille, bassin.
  context.beginPath();
  context.moveTo(px(-0.036), py(0.15));
  context.quadraticCurveTo(px(-0.112), py(0.154), px(-0.116), py(0.196));
  context.lineTo(px(-0.092), py(0.3));
  context.quadraticCurveTo(px(-0.076), py(0.39), px(-0.094), py(0.5));
  context.lineTo(px(0.094), py(0.5));
  context.quadraticCurveTo(px(0.076), py(0.39), px(0.092), py(0.3));
  context.lineTo(px(0.116), py(0.196));
  context.quadraticCurveTo(px(0.112), py(0.154), px(0.036), py(0.15));
  context.closePath();
  context.fill();

  for (const side of [-1, 1]) {
    // Bras le long du corps, légèrement écarté à la taille.
    context.lineWidth = 0.036 * H;
    context.beginPath();
    context.moveTo(px(side * 0.104), py(0.186));
    context.quadraticCurveTo(px(side * 0.134), py(0.3), px(side * 0.128), py(0.4));
    context.lineTo(px(side * 0.124), py(0.482));
    context.stroke();
    // Cuisse, puis mollet plus fin.
    context.lineWidth = 0.076 * H;
    context.beginPath();
    context.moveTo(px(side * 0.052), py(0.49));
    context.lineTo(px(side * 0.054), py(0.72));
    context.stroke();
    context.lineWidth = 0.054 * H;
    context.beginPath();
    context.moveTo(px(side * 0.054), py(0.72));
    context.lineTo(px(side * 0.052), py(0.958));
    context.stroke();
    // Pied.
    context.beginPath();
    context.ellipse(px(side * 0.062), py(0.984), 0.04 * H, 0.016 * H, 0, 0, Math.PI * 2);
    context.fill();
  }

  // Étiquette de taille, au-dessus de la tête.
  const fontSize = 0.1 * PIXELS_PER_METER;
  context.font = `700 ${fontSize}px "Host Grotesk Variable", system-ui, sans-serif`;
  const textWidth = context.measureText(label).width;
  const padX = fontSize * 0.55;
  const boxHeight = fontSize * 1.55;
  const boxWidth = textWidth + padX * 2;
  context.fillStyle = '#0e0e0e';
  context.beginPath();
  context.roundRect(cx - boxWidth / 2, top - boxHeight - 0.02 * PIXELS_PER_METER, boxWidth, boxHeight, boxHeight / 2);
  context.fill();
  context.fillStyle = '#ffffff';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(label, cx, top - boxHeight / 2 - 0.02 * PIXELS_PER_METER);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}
