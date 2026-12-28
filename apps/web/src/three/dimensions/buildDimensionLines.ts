import { CanvasTexture, Group, LinearFilter, Sprite, SpriteMaterial, SRGBColorSpace } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { Bounds } from '@spacefit/core/geometry';
import { formatLength, type DisplayUnit } from '@spacefit/core/units';

export interface DimensionLinesOptions {
  unit?: DisplayUnit;
  color?: string;
  labelBackground?: string;
  labelColor?: string;
  /** Hauteur des étiquettes en fraction de la hauteur de la vue (taille écran constante). */
  labelScreenHeight?: number;
  /** Champ de vision vertical de la caméra d'affichage, en degrés. */
  cameraFov?: number;
}

export interface DimensionLines {
  object: Group;
  dispose: () => void;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Lignes de cotation réelles L × P × H autour d'une boîte englobante.
 * Tout est dessiné dans la scène WebGL (traits épais + étiquettes en sprites) : les cotes
 * apparaissent donc aussi dans les captures photo et en réalité augmentée.
 */
export function buildDimensionLines(bounds: Bounds, options: DimensionLinesOptions = {}): DimensionLines {
  const {
    unit = 'cm',
    color = '#0e0e0e',
    labelBackground = '#0e0e0e',
    labelColor = '#ffffff',
    labelScreenHeight = 0.036,
    cameraFov = 32,
  } = options;
  const [x0, yMin, z0] = bounds.min;
  const [x1, y1, z1] = bounds.max;
  const { width, depth, height } = bounds.size;
  const radius = Math.hypot(width, depth, height) / 2;

  const offset = clamp(radius * 0.1, 0.06, 0.2);
  const tick = offset * 0.28;
  const y0 = yMin + 0.003; // légèrement au-dessus du sol pour éviter le z-fighting
  // Sprites sans atténuation : leur échelle vaut la taille apparente à 1 m de la caméra.
  const labelHeight = labelScreenHeight * 2 * Math.tan((cameraFov * Math.PI) / 360);

  const zFront = z1 + offset;
  const xRight = x1 + offset;
  const xLeft = x0 - offset;

  // Chaque cote : ligne principale, deux butées, deux lignes d'attache vers l'objet.
  const segments: number[] = [
    // Largeur (X), devant l'objet, au sol.
    x0, y0, zFront, x1, y0, zFront,
    x0, y0, zFront - tick, x0, y0, zFront + tick,
    x1, y0, zFront - tick, x1, y0, zFront + tick,
    // Profondeur (Z), à droite de l'objet, au sol.
    xRight, y0, z0, xRight, y0, z1,
    xRight - tick, y0, z0, xRight + tick, y0, z0,
    xRight - tick, y0, z1, xRight + tick, y0, z1,
    // Hauteur (Y), à l'avant gauche.
    xLeft, y0, z1, xLeft, y1, z1,
    xLeft - tick, y0, z1, xLeft + tick, y0, z1,
    xLeft - tick, y1, z1, xLeft + tick, y1, z1,
  ];

  const geometry = new LineSegmentsGeometry().setPositions(segments);
  const material = new LineMaterial({ color, linewidth: 2.25, depthTest: false, transparent: true });
  const lines = new LineSegments2(geometry, material);
  lines.renderOrder = 10;

  const labels = [
    createLabel(`L ${formatLength(width, unit)}`, labelHeight, labelBackground, labelColor),
    createLabel(`P ${formatLength(depth, unit)}`, labelHeight, labelBackground, labelColor),
    createLabel(`H ${formatLength(height, unit)}`, labelHeight, labelBackground, labelColor),
  ] as const;
  // Chaque étiquette est centrée sur sa ligne de cote, qu'elle vient interrompre.
  labels[0].sprite.position.set((x0 + x1) / 2, y0, zFront);
  labels[1].sprite.position.set(xRight, y0, (z0 + z1) / 2);
  labels[2].sprite.position.set(xLeft, (y0 + y1) / 2, z1);

  const object = new Group();
  object.name = 'Cotes';
  object.add(lines, ...labels.map((label) => label.sprite));

  return {
    object,
    dispose: () => {
      geometry.dispose();
      material.dispose();
      for (const label of labels) label.dispose();
    },
  };
}

function createLabel(text: string, height: number, background: string, color: string) {
  const fontSize = 44;
  const paddingX = 26;
  const canvasHeight = 76;
  const font = `600 ${fontSize}px "Host Grotesk Variable", system-ui, sans-serif`;

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D indisponible : impossible de dessiner les cotes.');
  context.font = font;
  canvas.width = Math.ceil(context.measureText(text).width + paddingX * 2);
  canvas.height = canvasHeight;

  // Redimensionner le canvas réinitialise le contexte : on reconfigure tout.
  context.font = font;
  context.fillStyle = background;
  context.beginPath();
  context.roundRect(0, 0, canvas.width, canvas.height, canvasHeight / 2);
  context.fill();
  context.fillStyle = color;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, canvas.width / 2, canvasHeight / 2 + 3);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;

  const material = new SpriteMaterial({
    map: texture,
    depthTest: false,
    transparent: true,
    toneMapped: false,
    sizeAttenuation: false,
  });
  const sprite = new Sprite(material);
  sprite.scale.set((height * canvas.width) / canvas.height, height, 1);
  sprite.renderOrder = 11;

  return {
    sprite,
    dispose: () => {
      texture.dispose();
      material.dispose();
    },
  };
}
