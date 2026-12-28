import { formatDimensions, type Dimensions, type DisplayUnit } from '@spacefit/core/units';

/** Dessine `source` dans le rectangle cible en le recadrant comme `object-fit: cover`. */
export function drawCover(
  context: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  if (sourceWidth === 0 || sourceHeight === 0) return;
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  context.drawImage(source, (sourceWidth - cropWidth) / 2, (sourceHeight - cropHeight) / 2, cropWidth, cropHeight, x, y, width, height);
}

/** Fond neutre de l'aperçu sans caméra (mêmes teintes que l'écran). */
export function drawNeutralBackdrop(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): void {
  const gradient = context.createLinearGradient(0, y, 0, y + height);
  gradient.addColorStop(0, '#d9d4ca');
  gradient.addColorStop(0.45, '#c9c1b3');
  gradient.addColorStop(1, '#a99f8e');
  context.fillStyle = gradient;
  context.fillRect(x, y, width, height);
}

export interface ComposeOptions {
  /** Canvas WebGL de la scène 3D (fond transparent, `preserveDrawingBuffer`). */
  scene: HTMLCanvasElement;
  /** Flux caméra en cours, s'il y en a un. */
  video: HTMLVideoElement | null;
}

/**
 * Photo composite : l'image réelle de la caméra, puis le rendu 3D par-dessus, à la
 * définition du canvas WebGL. C'est exactement ce que l'utilisateur voit à l'écran.
 */
export function composePhoto({ scene, video }: ComposeOptions): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = scene.width;
  canvas.height = scene.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D indisponible : capture impossible.');
  if (video && video.readyState >= 2 && video.videoWidth > 0) {
    drawCover(context, video, video.videoWidth, video.videoHeight, 0, 0, canvas.width, canvas.height);
  } else {
    drawNeutralBackdrop(context, 0, 0, canvas.width, canvas.height);
  }
  context.drawImage(scene, 0, 0);
  return canvas;
}

export interface WatermarkInfo {
  name: string;
  size: Dimensions;
  unit: DisplayUnit;
}

/** Filigrane discret en bas à droite : nom de l'objet, dimensions réelles, signature. */
export function drawWatermark(context: CanvasRenderingContext2D, width: number, height: number, info: WatermarkInfo): void {
  const scale = Math.max(1, Math.min(width, height) / 720);
  const padding = 12 * scale;
  const margin = 16 * scale;
  const title = info.name;
  const detail = `${formatDimensions(info.size, info.unit)} · SpaceFit AR`;
  context.save();
  context.textBaseline = 'alphabetic';
  context.font = `700 ${15 * scale}px "Host Grotesk Variable", system-ui, sans-serif`;
  const titleWidth = context.measureText(title).width;
  context.font = `500 ${12 * scale}px "Host Grotesk Variable", system-ui, sans-serif`;
  const detailWidth = context.measureText(detail).width;
  const boxWidth = Math.max(titleWidth, detailWidth) + padding * 2;
  const boxHeight = 44 * scale + padding;
  const x = width - margin - boxWidth;
  const y = height - margin - boxHeight;
  context.fillStyle = 'rgb(20 22 21 / 0.62)';
  context.beginPath();
  context.roundRect(x, y, boxWidth, boxHeight, 12 * scale);
  context.fill();
  context.fillStyle = '#ffffff';
  context.textAlign = 'right';
  context.font = `700 ${15 * scale}px "Host Grotesk Variable", system-ui, sans-serif`;
  context.fillText(title, x + boxWidth - padding, y + padding + 14 * scale);
  context.font = `500 ${12 * scale}px "Host Grotesk Variable", system-ui, sans-serif`;
  context.fillStyle = 'rgb(255 255 255 / 0.85)';
  context.fillText(detail, x + boxWidth - padding, y + padding + 34 * scale);
  context.restore();
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: 'image/png' | 'image/jpeg' = 'image/jpeg', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Encodage de l’image impossible.'))), type, quality);
  });
}

/** Charge un `Blob` image dans un élément dessinable. */
export async function blobToImage(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob);
}
