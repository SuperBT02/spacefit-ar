import { Grid, OrbitControls, TransformControls } from '@react-three/drei';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import {
  Box3,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type Object3D,
  type PerspectiveCamera,
} from 'three';
import { applyGizmoTransform } from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import { getParentWorldMatrix, snapToFaces, translateBounds, type Bounds } from '@spacefit/core/geometry';
import { getRootId, isLocked, type NodeId, type SceneDocument, type Transform } from '@spacefit/core/scene';
import { degToRad, round } from '@spacefit/core/units';
import { usePrefsStore } from '@/stores/prefsStore';
import { useAssetModels } from '@/three/assets/useAssetModels';
import { buildNodeObject, buildSceneObject } from '@/three/buildSceneObject';
import { DimensionLines } from '@/three/dimensions/DimensionLines';
import { boundsRadius, frameBounds } from '@/three/stage/framing';
import { QualityCanvas } from '@/three/stage/QualityCanvas';
import { StudioStage } from '@/three/stage/StudioStage';
import { useStudioStore, type CutPreview } from '../store/studioStore';

const CAMERA_FOV = 35;
/** Distance d'accroche du magnétisme entre faces (1,5 cm). */
const FACE_SNAP_DISTANCE = 0.015;
const SELECTION_COLOR = '#e8541a';

const GHOST_MATERIAL = new MeshBasicMaterial({
  color: SELECTION_COLOR,
  transparent: true,
  opacity: 0.28,
  depthWrite: false,
});

const DEFAULT_BOUNDS: Bounds = {
  min: [-0.5, 0, -0.5],
  max: [0.5, 0.8, 0.5],
  center: [0, 0.4, 0],
  size: { width: 1, depth: 1, height: 0.8 },
};

/** Vue 3D interactive du Studio : sélection, gizmo, magnétisme, cotes, plan de coupe. */
export function Viewport3D() {
  const clearSelection = useStudioStore((state) => state.clearSelection);
  return (
    <QualityCanvas
      frameloop="demand"
      camera={{ fov: CAMERA_FOV, position: [1.8, 1.4, 2.4] }}
      onPointerMissed={(event) => event.type === 'click' && clearSelection()}
      className="touch-none"
      // Fond transparent : les halos de l'application restent visibles derrière la pièce.
      transparent
    >
      <StudioScene />
    </QualityCanvas>
  );
}

function findObject(root: Object3D, id: NodeId): Object3D | null {
  let found: Object3D | null = null;
  root.traverse((object) => {
    if (!found && object.userData.nodeId === id) found = object;
  });
  return found;
}

function StudioScene() {
  const doc = useStudioStore((state) => state.doc);
  const selection = useStudioStore((state) => state.selection);
  const tool = useStudioStore((state) => state.tool);
  const showDimensions = useStudioStore((state) => state.showDimensions);
  const cutPreview = useStudioStore((state) => state.cutPreview);
  const unit = usePrefsStore((state) => state.unit);
  const invalidate = useThree((state) => state.invalidate);

  const models = useAssetModels(doc);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `models` invalide le graphe quand un modèle importé arrive
  const root = useMemo(() => buildSceneObject(doc), [doc, models]);
  const hasContent = doc.rootIds.length > 0;
  const bounds = useMemo(() => (hasContent ? computeExactBounds(doc) : DEFAULT_BOUNDS), [doc, hasContent]);
  const radius = boundsRadius(bounds);

  useEffect(() => invalidate(), [root, selection, tool, showDimensions, cutPreview, invalidate]);

  const onClick = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 4) return; // fin d'un glisser de caméra, pas un clic
    event.stopPropagation();
    let object: Object3D | null = event.object;
    while (object && object.userData.nodeId === undefined) object = object.parent;
    const hitId = object?.userData.nodeId as NodeId | undefined;
    if (!hitId || !(hitId in doc.nodes)) return;
    // Clic : la pièce de premier niveau. Double-clic : la pièce précise sous le curseur.
    const id = event.detail >= 2 ? hitId : getRootId(doc, hitId);
    useStudioStore.getState().select(id, event.shiftKey || event.ctrlKey || event.metaKey);
  };

  const single = selection.length === 1 ? selection[0] : undefined;

  return (
    <>
      <StudioStage radius={radius}>
        <Grid
          position={[0, 0.001, 0]}
          infiniteGrid
          cellSize={0.1}
          sectionSize={1}
          cellThickness={0.6}
          sectionThickness={1.1}
          cellColor="#b4b8be"
          sectionColor="#8e9297"
          fadeDistance={Math.max(12, radius * 14)}
          fadeStrength={1.5}
        />
        <primitive object={root} onClick={onClick} />
        {showDimensions && hasContent && <DimensionLines bounds={bounds} unit={unit} cameraFov={CAMERA_FOV} />}
        <SelectionOutlines doc={doc} root={root} selection={selection} />
        {cutPreview && single && <CutPlane doc={doc} targetId={single} preview={cutPreview} />}
        {single && tool !== 'select' && !isLocked(doc, single) && !cutPreview && (
          <NodeGizmo key={`${single}-${tool}`} doc={doc} root={root} id={single} />
        )}
      </StudioStage>
      <CameraRig bounds={bounds} docId={doc.id} />
    </>
  );
}

/* ── Sélection ────────────────────────────────────────────────────────────────────────── */

interface SelectionOutlinesProps {
  doc: SceneDocument;
  root: Object3D;
  selection: readonly NodeId[];
}

/** Boîtes de sélection (repère monde) autour des pièces choisies. */
function SelectionOutlines({ doc, root, selection }: SelectionOutlinesProps) {
  const boxes = useMemo(
    () =>
      selection.flatMap((id) => {
        if (!(id in doc.nodes)) return [];
        const b = computeExactBounds(doc, [id]);
        const pad = 0.004;
        return [
          new Box3(
            new Vector3(b.min[0] - pad, b.min[1] - pad, b.min[2] - pad),
            new Vector3(b.max[0] + pad, b.max[1] + pad, b.max[2] + pad),
          ),
        ];
      }),
    // `root` change à chaque reconstruction de la scène : les boîtes suivent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, selection, root],
  );
  return (
    <>
      {boxes.map((box, index) => (
        <box3Helper key={index} args={[box, SELECTION_COLOR]} />
      ))}
    </>
  );
}

/* ── Gizmo ────────────────────────────────────────────────────────────────────────────── */

interface NodeGizmoProps {
  doc: SceneDocument;
  root: Object3D;
  id: NodeId;
}

const roundTuple = (x: number, y: number, z: number): [number, number, number] => [round(x, 5), round(y, 5), round(z, 5)];

/**
 * Poignées de transformation de la pièce sélectionnée. Pendant le geste, seul l'objet
 * Three.js bouge (60 images/s, aucun recalcul CSG) ; la commande n'est envoyée au document
 * qu'au relâchement, ce qui produit une seule étape d'historique.
 * Si la pièce est un opérande fondu dans une opération CSG, un « fantôme » la représente.
 */
function NodeGizmo({ doc, root, id }: NodeGizmoProps) {
  const tool = useStudioStore((state) => state.tool);
  const snap = useStudioStore((state) => state.snap);
  const invalidate = useThree((state) => state.invalidate);
  const controls = useRef<ComponentRef<typeof TransformControls>>(null);

  const { target, ghost } = useMemo(() => {
    const existing = findObject(root, id);
    if (existing) return { target: existing, ghost: null };
    // Opérande d'une opération : on reconstruit sa forme seule, à sa place dans le monde.
    const holder = new Group();
    holder.matrixAutoUpdate = false;
    holder.matrix.copy(getParentWorldMatrix(doc, id));
    const object = buildNodeObject(doc, id);
    if (!object) return { target: null, ghost: null };
    object.traverse((child) => {
      if (child instanceof Mesh) {
        child.material = GHOST_MATERIAL;
        child.castShadow = false;
        child.receiveShadow = false;
      }
    });
    holder.add(object);
    holder.updateMatrixWorld(true);
    return { target: object, ghost: holder };
  }, [doc, root, id]);

  // Contexte du magnétisme, figé au début du geste.
  const drag = useRef<{ start: Vector3; bounds: Bounds; others: Bounds[] } | null>(null);

  const onMouseDown = () => {
    if (!target) return;
    const rootId = getRootId(doc, id);
    drag.current = {
      start: target.getWorldPosition(new Vector3()),
      bounds: computeExactBounds(doc, [id]),
      others: doc.rootIds.filter((other) => other !== rootId).map((other) => computeExactBounds(doc, [other])),
    };
  };

  const onObjectChange = () => {
    const context = drag.current;
    if (target && context && tool === 'translate' && snap.faces && context.others.length > 0) {
      const world = target.getWorldPosition(new Vector3()).sub(context.start);
      const correction = new Vector3(
        ...snapToFaces(translateBounds(context.bounds, [world.x, world.y, world.z]), context.others, FACE_SNAP_DISTANCE),
      );
      if (correction.lengthSq() > 0 && target.parent) {
        const toLocal = new Matrix4().copy(target.parent.matrixWorld).invert().setPosition(0, 0, 0);
        target.position.add(correction.applyMatrix4(toLocal));
      }
    }
    invalidate();
  };

  const onMouseUp = () => {
    drag.current = null;
    if (!target) return;
    const transform: Transform = {
      position: roundTuple(target.position.x, target.position.y, target.position.z),
      rotation: roundTuple(target.rotation.x, target.rotation.y, target.rotation.z),
      scale: roundTuple(target.scale.x, target.scale.y, target.scale.z),
    };
    const labels = { translate: 'Déplacer', rotate: 'Tourner', scale: 'Redimensionner', select: 'Modifier' } as const;
    useStudioStore.getState().dispatch(applyGizmoTransform(id, transform), `${labels[tool]} ${doc.nodes[id]?.name ?? ''}`.trim());
  };

  if (!target) return null;
  return (
    <>
      {ghost && <primitive object={ghost} />}
      <TransformControls
        ref={controls}
        object={target}
        mode={tool === 'select' ? 'translate' : tool}
        size={0.85}
        translationSnap={snap.grid > 0 ? snap.grid : null}
        rotationSnap={snap.angle > 0 ? degToRad(snap.angle) : null}
        scaleSnap={snap.grid > 0 ? 0.05 : null}
        onMouseDown={onMouseDown}
        onMouseUp={onMouseUp}
        onObjectChange={onObjectChange}
      />
    </>
  );
}

/* ── Plan de coupe ────────────────────────────────────────────────────────────────────── */

const CUT_MATERIAL = new MeshBasicMaterial({
  color: SELECTION_COLOR,
  transparent: true,
  opacity: 0.32,
  side: DoubleSide,
  depthWrite: false,
});

function CutPlane({ doc, targetId, preview }: { doc: SceneDocument; targetId: NodeId; preview: CutPreview }) {
  const bounds = useMemo(() => computeExactBounds(doc, [targetId]), [doc, targetId]);
  const margin = 0.06;
  const { width, height, depth } = bounds.size;
  const [cx, cy, cz] = bounds.center;

  // Le plan est perpendiculaire à l'axe choisi et dépasse légèrement de la pièce.
  const config = {
    x: { size: [depth, height], rotation: [0, Math.PI / 2, 0], position: [preview.position, cy, cz] },
    y: { size: [width, depth], rotation: [-Math.PI / 2, 0, 0], position: [cx, preview.position, cz] },
    z: { size: [width, height], rotation: [0, 0, 0], position: [cx, cy, preview.position] },
  }[preview.axis] as { size: [number, number]; rotation: [number, number, number]; position: [number, number, number] };

  return (
    <mesh position={config.position} rotation={config.rotation} material={CUT_MATERIAL} renderOrder={5}>
      <planeGeometry args={[config.size[0] + margin * 2, config.size[1] + margin * 2]} />
    </mesh>
  );
}

/* ── Caméra ───────────────────────────────────────────────────────────────────────────── */

function CameraRig({ bounds, docId }: { bounds: Bounds; docId: string }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  const frameRequest = useStudioStore((state) => state.frameRequest);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const latestBounds = useRef(bounds);
  latestBounds.current = bounds;

  // Recadre à l'ouverture d'un document ou sur demande — jamais pendant l'édition.
  useEffect(() => {
    camera.aspect = size.width / Math.max(1, size.height);
    const target = frameBounds(camera, latestBounds.current, 32, 20, 1.5);
    if (controls.current) {
      controls.current.target.copy(target);
      controls.current.update();
    }
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, docId, frameRequest, invalidate]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.1}
      minDistance={0.3}
      maxDistance={30}
      maxPolarAngle={Math.PI / 2 - 0.02}
    />
  );
}
