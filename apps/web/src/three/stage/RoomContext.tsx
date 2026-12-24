import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BoxGeometry, DoubleSide, FrontSide, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, type Group } from 'three';
import type { Bounds } from '@spacefit/core/geometry';
import { formatLength, type DisplayUnit } from '@spacefit/core/units';
import { createScaleFigureTexture, FIGURE_HEIGHT, FIGURE_LABEL_BAND, FIGURE_WIDTH } from './scaleFigure';

interface RoomContextProps {
  /** Boîte englobante de l'objet présenté. */
  bounds: Bounds;
  unit?: DisplayUnit;
}

/** Mur et sol débordent largement du cadre : on ne voit jamais leurs bords. */
const WALL_HEIGHT = 7;
const ROOM_SPAN = 18;
const BASEBOARD = { height: 0.08, depth: 0.012 };
/** Écart entre le meuble et la silhouette (m). */
const FIGURE_GAP = 0.32;

/** Emprise de la mise en situation, pour cadrer la caméra sur l'objet ET la silhouette. */
export function roomContextBounds(bounds: Bounds): Bounds {
  const maxX = bounds.max[0] + FIGURE_GAP + FIGURE_WIDTH;
  const maxY = Math.max(bounds.max[1], FIGURE_HEIGHT + FIGURE_LABEL_BAND);
  const min = bounds.min;
  const max = [maxX, maxY, bounds.max[2]] as const;
  return {
    min,
    max,
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    size: { width: max[0] - min[0], depth: max[2] - min[2], height: max[1] - min[1] },
  };
}

/**
 * Mise en situation de la visionneuse : un mur, un sol, une plinthe et une silhouette humaine
 * de 1,75 m à côté du meuble. On lit sa taille d'un coup d'œil, sans réalité augmentée.
 * Le mur n'est visible que de face : tourner derrière le meuble ne le masque pas.
 */
export function RoomContext({ bounds, unit = 'cm' }: RoomContextProps) {
  const figureRef = useRef<Group>(null);
  const span = ROOM_SPAN;
  const wallZ = bounds.min[2] - 0.02;
  const centerX = bounds.center[0];
  const figureX = bounds.max[0] + FIGURE_GAP + FIGURE_WIDTH / 2;
  const figureZ = Math.max(bounds.center[2], wallZ + 0.3);

  const room = useMemo(() => {
    const wallMaterial = new MeshStandardMaterial({ color: '#ecebe6', roughness: 0.95, metalness: 0, side: FrontSide });
    const floorMaterial = new MeshStandardMaterial({ color: '#d6cfc2', roughness: 0.82, metalness: 0 });
    const trimMaterial = new MeshStandardMaterial({ color: '#f7f6f2', roughness: 0.6, metalness: 0 });
    const wall = new Mesh(new PlaneGeometry(1, 1), wallMaterial);
    wall.receiveShadow = true;
    const floor = new Mesh(new PlaneGeometry(1, 1), floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    const baseboard = new Mesh(new BoxGeometry(1, 1, 1), trimMaterial);
    // Le décor ne doit pas intercepter la sélection ni l'orbite.
    for (const mesh of [wall, floor, baseboard]) mesh.raycast = () => {};
    return { wall, floor, baseboard };
  }, []);

  const figure = useMemo(() => {
    const texture = createScaleFigureTexture(formatLength(FIGURE_HEIGHT, unit));
    const geometry = new PlaneGeometry(FIGURE_WIDTH, FIGURE_HEIGHT + FIGURE_LABEL_BAND);
    // Origine aux pieds : la silhouette se pose sur le sol.
    geometry.translate(0, (FIGURE_HEIGHT + FIGURE_LABEL_BAND) / 2, 0);
    const material = new MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.88, depthWrite: false, side: DoubleSide, toneMapped: false });
    const mesh = new Mesh(geometry, material);
    mesh.raycast = () => {};
    mesh.renderOrder = 2;
    return { mesh, texture, geometry, material };
  }, [unit]);

  useEffect(
    () => () => {
      for (const mesh of Object.values(room)) {
        mesh.geometry.dispose();
        (mesh.material as MeshStandardMaterial).dispose();
      }
    },
    [room],
  );
  useEffect(
    () => () => {
      figure.texture.dispose();
      figure.geometry.dispose();
      figure.material.dispose();
    },
    [figure],
  );

  // La silhouette est un panneau plat : elle pivote sur elle-même pour rester face à la caméra.
  useFrame(({ camera }) => {
    const group = figureRef.current;
    if (group) group.rotation.y = Math.atan2(camera.position.x - group.position.x, camera.position.z - group.position.z);
  });

  return (
    <>
      <primitive object={room.wall} position={[centerX, WALL_HEIGHT / 2, wallZ]} scale={[span, WALL_HEIGHT, 1]} />
      {/* Sol juste sous y = 0 : le plan attrape-ombres du plateau reste au-dessus. */}
      <primitive object={room.floor} position={[centerX, -0.002, wallZ + span / 2]} scale={[span, span, 1]} />
      <primitive
        object={room.baseboard}
        position={[centerX, BASEBOARD.height / 2, wallZ + BASEBOARD.depth / 2]}
        scale={[span, BASEBOARD.height, BASEBOARD.depth]}
      />
      <group ref={figureRef} position={[figureX, 0, figureZ]}>
        <primitive object={figure.mesh} />
      </group>
    </>
  );
}
