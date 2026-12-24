import { useMemo } from 'react';
import { CanvasTexture, LinearFilter } from 'three';
import { computeExactBounds } from '@spacefit/core/csg';
import type { Bounds } from '@spacefit/core/geometry';
import type { SceneDocument } from '@spacefit/core/scene';
import { usePrefsStore } from '@/stores/prefsStore';
import { DimensionLines } from '@/three/dimensions/DimensionLines';
import { SceneObject } from '@/three/SceneObject';

interface PlacedObjectProps {
  doc: SceneDocument;
  showDimensions: boolean;
  /** Champ de vision de la caméra, pour dimensionner les étiquettes de cotes. */
  cameraFov: number;
}

/**
 * L'objet essayé, à l'échelle réelle 1:1 (aucune mise à l'échelle : le document est déjà
 * en mètres). Il est recentré pour que son origine soit le centre de son emprise au sol :
 * la position et la rotation du parent le déplacent donc « par les pieds ».
 */
export function PlacedObject({ doc, showDimensions, cameraFov }: PlacedObjectProps) {
  const unit = usePrefsStore((state) => state.unit);
  const { offset, bounds } = useMemo(() => {
    const exact = computeExactBounds(doc);
    const [cx, , cz] = exact.center;
    const y0 = exact.min[1];
    const centered: Bounds = {
      min: [exact.min[0] - cx, 0, exact.min[2] - cz],
      max: [exact.max[0] - cx, exact.max[1] - y0, exact.max[2] - cz],
      center: [0, (exact.max[1] - y0) / 2, 0],
      size: exact.size,
    };
    return { offset: [-cx, -y0, -cz] as const, bounds: centered };
  }, [doc]);

  return (
    <>
      <group position={offset}>
        <SceneObject doc={doc} />
      </group>
      {showDimensions && <DimensionLines bounds={bounds} unit={unit} cameraFov={cameraFov} />}
    </>
  );
}

/** Rayon au sol de l'objet (m) : sert à dimensionner l'ombre et le réticule. */
export function footprintRadius(doc: SceneDocument): number {
  const { width, depth } = computeExactBounds(doc).size;
  return Math.hypot(width, depth) / 2;
}

/** Emprise au sol en surbrillance : signale le meuble qui en chevauche un autre. */
export function FootprintMarker({ width, depth }: { width: number; depth: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} raycast={() => null}>
      <planeGeometry args={[width + 0.04, depth + 0.04]} />
      <meshBasicMaterial color="#d2552a" transparent opacity={0.42} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

let contactTexture: CanvasTexture | null = null;

/** Dégradé radial partagé (jamais libéré : il sert à tous les meubles posés). */
function getContactTexture(): CanvasTexture {
  if (!contactTexture) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d');
    if (context) {
      const gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64);
      gradient.addColorStop(0, 'rgb(0 0 0 / 0.55)');
      gradient.addColorStop(0.6, 'rgb(0 0 0 / 0.28)');
      gradient.addColorStop(1, 'rgb(0 0 0 / 0)');
      context.fillStyle = gradient;
      context.fillRect(0, 0, 128, 128);
    }
    contactTexture = new CanvasTexture(canvas);
    contactTexture.minFilter = LinearFilter;
    contactTexture.generateMipmaps = false;
  }
  return contactTexture;
}

/**
 * Ombre de contact peinte au sol : ancre un meuble sans dépendre de la carte d'ombres, qui
 * ne couvre que le meuble manipulé. Utilisée pour les autres meubles en AR native.
 */
export function ContactShadow({ width, depth }: { width: number; depth: number }) {
  const texture = useMemo(getContactTexture, []);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]} scale={[width * 1.35, depth * 1.5, 1]} raycast={() => null}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
