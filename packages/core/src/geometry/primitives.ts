import {
  BoxGeometry,
  BufferAttribute,
  CylinderGeometry,
  ExtrudeGeometry,
  Path,
  Shape,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { assertNever } from '@spacefit/core/assertNever';
import type { PrimitiveShape, TubeShape } from '@spacefit/core/scene';
import { shapeKey, shapeSize } from './shapeSize';

let RADIAL_SEGMENTS = 40;

/**
 * Règle le nombre de facettes des formes rondes (qualité de rendu). Vide le cache de
 * géométries si la valeur change et renvoie `true` dans ce cas.
 */
export function setRadialSegments(segments: number): boolean {
  const next = Math.max(8, Math.round(segments / 2) * 2);
  if (next === RADIAL_SEGMENTS) return false;
  RADIAL_SEGMENTS = next;
  for (const geometry of geometryCache.values()) geometry.dispose();
  geometryCache.clear();
  return true;
}

/**
 * Construit la géométrie d'une primitive, centrée sur l'origine, en mètres.
 * Les UV sont re-projetés à l'échelle réelle (1 unité d'UV = 1 mètre) pour que les
 * textures procédurales gardent la même taille de motif sur toutes les pièces.
 */
export function buildPrimitiveGeometry(shape: PrimitiveShape): BufferGeometry {
  // Projection UV par triangle → sommets non partagés (certaines géométries le sont déjà).
  const source = createGeometry(shape);
  const geometry = source.index ? source.toNonIndexed() : source;
  // Une primitive = une seule matière : les groupes par face de Three.js sont inutiles
  // (et fausseraient le suivi des matières à travers les opérations CSG).
  geometry.clearGroups();
  applyWorldScaleUV(geometry, longestAxis(shape));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

const geometryCache = new Map<string, BufferGeometry>();
/**
 * Taille maximale du cache. Un curseur de dimension (modèle réglable, Studio) crée une
 * géométrie par valeur traversée : sans plafond, la mémoire grimperait sans fin.
 */
const GEOMETRY_CACHE_LIMIT = 800;

/** Version mise en cache : deux pièces identiques partagent la même géométrie GPU. */
export function getPrimitiveGeometry(shape: PrimitiveShape): BufferGeometry {
  const key = shapeKey(shape);
  let geometry = geometryCache.get(key);
  if (geometry) {
    // Réinsérée en fin de file : les géométries utilisées récemment sont les dernières évincées.
    geometryCache.delete(key);
  } else {
    geometry = buildPrimitiveGeometry(shape);
    if (geometryCache.size >= GEOMETRY_CACHE_LIMIT) {
      const oldest = geometryCache.entries().next().value;
      if (oldest) {
        // Three.js renvoie d'elle-même au GPU une géométrie libérée encore affichée.
        oldest[1].dispose();
        geometryCache.delete(oldest[0]);
      }
    }
  }
  geometryCache.set(key, geometry);
  return geometry;
}

function createGeometry(shape: PrimitiveShape): BufferGeometry {
  switch (shape.type) {
    case 'box': {
      const bevel = Math.min(shape.bevel ?? 0, shape.width / 2, shape.height / 2, shape.depth / 2);
      return bevel > 0.0005
        ? // Un chant adouci (< 1 cm) n'a besoin que de 2 segments ; un coussin, de 5.
          new RoundedBoxGeometry(shape.width, shape.height, shape.depth, bevel < 0.01 ? 2 : 5, bevel)
        : new BoxGeometry(shape.width, shape.height, shape.depth);
    }
    case 'panel':
      return new BoxGeometry(shape.width, shape.thickness, shape.depth);
    case 'cylinder':
      return new CylinderGeometry(
        shape.radiusTop ?? shape.radius,
        shape.radius,
        shape.height,
        RADIAL_SEGMENTS,
      );
    case 'sphere':
      return new SphereGeometry(shape.radius, RADIAL_SEGMENTS, RADIAL_SEGMENTS / 2);
    case 'tube':
      return createTubeGeometry(shape);
    default:
      return assertNever(shape);
  }
}

function createTubeGeometry(shape: TubeShape): BufferGeometry {
  const half = shape.outer / 2;
  const inner = Math.max(half - shape.wall, 0);
  const profile = new Shape();
  const hole = new Path();

  if (shape.profile === 'round') {
    profile.absarc(0, 0, half, 0, Math.PI * 2, false);
    if (inner > 0) hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
  } else {
    profile.moveTo(-half, -half).lineTo(half, -half).lineTo(half, half).lineTo(-half, half).closePath();
    if (inner > 0) {
      hole.moveTo(-inner, -inner).lineTo(-inner, inner).lineTo(inner, inner).lineTo(inner, -inner).closePath();
    }
  }
  if (inner > 0) profile.holes.push(hole);

  const geometry = new ExtrudeGeometry(profile, {
    depth: shape.length,
    bevelEnabled: false,
    curveSegments: RADIAL_SEGMENTS / 2,
  });
  // Extrusion le long de +Z → on recentre puis on redresse l'axe du tube sur Y.
  geometry.translate(0, 0, -shape.length / 2);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

type Axis = 0 | 1 | 2;

function longestAxis(shape: PrimitiveShape): Axis {
  const { width, height, depth } = shapeSize(shape);
  if (width >= height && width >= depth) return 0;
  return height >= depth ? 1 : 2;
}

/**
 * Projection « boîte » par triangle : chaque face est dépliée sur le plan perpendiculaire
 * à sa normale dominante, en coordonnées métriques. Le fil du bois (axe U de la texture)
 * suit la plus grande dimension de la pièce.
 */
export function applyWorldScaleUV(geometry: BufferGeometry, grainAxis: 0 | 1 | 2): void {
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const normal = new Vector3();
  const vertices = [a, b, c] as const;

  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    normal.subVectors(b, a).cross(c.clone().sub(a));

    const nx = Math.abs(normal.x);
    const ny = Math.abs(normal.y);
    const nz = Math.abs(normal.z);
    const dominant: Axis = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2;
    const [first, second] = ([0, 1, 2] as const).filter((axis) => axis !== dominant) as [Axis, Axis];
    const uAxis = second === grainAxis ? second : first;
    const vAxis = uAxis === first ? second : first;

    vertices.forEach((vertex, offset) => {
      uv[(i + offset) * 2] = vertex.getComponent(uAxis);
      uv[(i + offset) * 2 + 1] = vertex.getComponent(vAxis);
    });
  }

  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}
