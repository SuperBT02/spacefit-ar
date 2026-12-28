import { Maximize, Minus, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { moveNodes } from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import {
  computeOutlines,
  projectPoint,
  snapToFaces,
  translateBounds,
  unprojectDelta,
  type BlueprintView as View,
  type Bounds,
} from '@spacefit/core/geometry';
import { isLocked, type NodeId } from '@spacefit/core/scene';
import { formatLength, snap as snapValue, toUnit } from '@spacefit/core/units';
import { usePrefsStore } from '@/stores/prefsStore';
import { useStudioStore } from '../store/studioStore';

const PAPER = '#f4f5f6';
const INK = '#0e0e0e';
const ACCENT = '#e8541a';
const RULER = 24;
const FACE_SNAP_DISTANCE = 0.015;

const VIEW_LABELS: Record<View, string> = { top: 'Dessus', front: 'Face', side: 'Profil' };
const AXIS_LABELS: Record<View, [string, string]> = { top: ['X', 'Z'], front: ['X', 'Y'], side: ['Z', 'Y'] };

/** Pas de grille (m) : le plus fin dont les traits restent espacés d'au moins 9 px. */
const GRID_STEPS = [0.01, 0.05, 0.1, 0.5, 1, 5];
const pickStep = (scale: number) => GRID_STEPS.find((step) => step * scale >= 9) ?? 5;

interface Camera {
  /** Point du plan de vue (m) affiché au centre. */
  u: number;
  v: number;
  /** Pixels par mètre. */
  scale: number;
}

interface Rect2 {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/** Rectangle englobant d'une boîte 3D dans le plan de vue. */
function projectBounds(view: View, bounds: Bounds): Rect2 {
  const a = projectPoint(view, ...bounds.min);
  const b = projectPoint(view, ...bounds.max);
  return { u0: Math.min(a[0], b[0]), v0: Math.min(a[1], b[1]), u1: Math.max(a[0], b[0]), v1: Math.max(a[1], b[1]) };
}

interface BlueprintViewProps {
  view: View;
}

/**
 * Vue Blueprint : projection orthographique vectorielle (SVG) du document, avec grille
 * graduée, règles en cm, cotations dynamiques et déplacement des pièces à la souris.
 * Aucun WebGL : elle reste nette et fluide même sur une machine modeste.
 */
export function BlueprintView({ view }: BlueprintViewProps) {
  const doc = useStudioStore((state) => state.doc);
  const selection = useStudioStore((state) => state.selection);
  const snap = useStudioStore((state) => state.snap);
  const cutPreview = useStudioStore((state) => state.cutPreview);
  const frameRequest = useStudioStore((state) => state.frameRequest);
  const unit = usePrefsStore((state) => state.unit);

  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 400, height: 400 });
  const [camera, setCamera] = useState<Camera>({ u: 0, v: 0.4, scale: 300 });
  /** Déplacement en cours (m, plan de vue) des pièces sélectionnées. */
  const [dragOffset, setDragOffset] = useState<[number, number] | null>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const outlines = useMemo(() => computeOutlines(doc, view), [doc, view]);
  const hasContent = doc.rootIds.length > 0;
  const bounds = useMemo(() => (hasContent ? computeExactBounds(doc) : null), [doc, hasContent]);
  const overall = useMemo(() => (bounds ? projectBounds(view, bounds) : null), [bounds, view]);

  const fit = useCallback(() => {
    const target = overall ?? { u0: -0.5, v0: view === 'top' ? -0.5 : 0, u1: 0.5, v1: view === 'top' ? 0.5 : 1 };
    const width = Math.max(target.u1 - target.u0, 0.2);
    const height = Math.max(target.v1 - target.v0, 0.2);
    const scale = Math.min((size.width - RULER - 150) / width, (size.height - RULER - 150) / height);
    setCamera({ u: (target.u0 + target.u1) / 2, v: (target.v0 + target.v1) / 2, scale: Math.max(40, Math.min(scale, 4000)) });
  }, [overall, size.width, size.height, view]);

  // Recadrage à l'ouverture d'un document, au changement de vue ou de taille, et sur demande.
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useEffect(() => fitRef.current(), [doc.id, view, frameRequest, size.width, size.height]);

  const toScreen = useCallback(
    (u: number, v: number): [number, number] => [
      size.width / 2 + (u - camera.u) * camera.scale,
      size.height / 2 - (v - camera.v) * camera.scale,
    ],
    [camera, size],
  );

  /* ── Interactions ───────────────────────────────────────────────────────────────── */

  const gesture = useRef<
    | { kind: 'pan'; x: number; y: number; camera: Camera }
    | { kind: 'move'; x: number; y: number; bounds: Bounds; others: Bounds[]; moved: boolean }
    | null
  >(null);

  const onPointerDownBackground = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { kind: 'pan', x: event.clientX, y: event.clientY, camera };
  };

  const onPointerDownPiece = (event: ReactPointerEvent<SVGElement>, rootId: NodeId) => {
    event.stopPropagation();
    const store = useStudioStore.getState();
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    if (additive) {
      store.select(rootId, true);
      return;
    }
    const ids = store.selection.includes(rootId) ? store.selection : [rootId];
    if (!store.selection.includes(rootId)) store.select(rootId);
    if (ids.some((id) => isLocked(doc, id))) return;
    (event.currentTarget.ownerSVGElement ?? event.currentTarget).setPointerCapture(event.pointerId);
    gesture.current = {
      kind: 'move',
      x: event.clientX,
      y: event.clientY,
      bounds: computeExactBounds(doc, ids),
      others: doc.rootIds.filter((id) => !ids.includes(id)).map((id) => computeExactBounds(doc, [id])),
      moved: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const current = gesture.current;
    if (!current) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (current.kind === 'pan') {
      setCamera({ ...current.camera, u: current.camera.u - dx / camera.scale, v: current.camera.v + dy / camera.scale });
      return;
    }
    if (!current.moved && Math.hypot(dx, dy) < 3) return;
    current.moved = true;
    let du = dx / camera.scale;
    let dv = -dy / camera.scale;
    if (snap.grid > 0) {
      du = snapValue(du, snap.grid);
      dv = snapValue(dv, snap.grid);
    }
    if (snap.faces && current.others.length > 0) {
      const world = unprojectDelta(view, du, dv);
      const correction = snapToFaces(translateBounds(current.bounds, world), current.others, FACE_SNAP_DISTANCE);
      const [cu, cv] = projectPoint(view, ...correction);
      du += cu;
      dv += cv;
    }
    setDragOffset([du, dv]);
  };

  const onPointerUp = () => {
    const current = gesture.current;
    gesture.current = null;
    if (current?.kind === 'move' && dragOffset && (dragOffset[0] !== 0 || dragOffset[1] !== 0)) {
      const store = useStudioStore.getState();
      const count = store.selection.length;
      store.dispatch(
        moveNodes(store.selection, unprojectDelta(view, dragOffset[0], dragOffset[1])),
        count > 1 ? `Déplacer ${count} pièces` : `Déplacer ${doc.nodes[store.selection[0] as NodeId]?.name ?? 'la pièce'}`,
      );
    }
    setDragOffset(null);
  };

  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    setCamera((current) => {
      const scale = Math.max(30, Math.min(current.scale * factor, 6000));
      const rect = container.current?.getBoundingClientRect();
      if (!rect || clientX === undefined || clientY === undefined) return { ...current, scale };
      // Le point sous le curseur reste fixe pendant le zoom.
      const px = clientX - rect.left - size.width / 2;
      const py = clientY - rect.top - size.height / 2;
      return {
        scale,
        u: current.u + px / current.scale - px / scale,
        v: current.v - py / current.scale + py / scale,
      };
    });
  };

  // `wheel` doit être non passif pour bloquer le défilement de la page.
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt(event.deltaY < 0 ? 1.12 : 1 / 1.12, event.clientX, event.clientY);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height]);

  /* ── Grille et règles ───────────────────────────────────────────────────────────── */

  const grid = useMemo(() => {
    const minor = pickStep(camera.scale);
    const major = GRID_STEPS[GRID_STEPS.indexOf(minor) + 1] ?? minor * 5;
    const labelStep = [0.05, 0.1, 0.5, 1, 5, 10].find((step) => step * camera.scale >= 44) ?? 10;
    const uMin = camera.u - size.width / 2 / camera.scale;
    const uMax = camera.u + size.width / 2 / camera.scale;
    const vMin = camera.v - size.height / 2 / camera.scale;
    const vMax = camera.v + size.height / 2 / camera.scale;
    const range = (from: number, to: number, step: number) => {
      const values: number[] = [];
      for (let i = Math.ceil(from / step); i <= Math.floor(to / step); i += 1) values.push(i * step);
      return values;
    };
    const isMajor = (value: number) => Math.abs(value / major - Math.round(value / major)) < 1e-6;
    return {
      vertical: range(uMin, uMax, minor).map((u) => ({ at: u, major: isMajor(u) })),
      horizontal: range(vMin, vMax, minor).map((v) => ({ at: v, major: isMajor(v) })),
      uLabels: range(uMin, uMax, labelStep),
      vLabels: range(vMin, vMax, labelStep),
    };
  }, [camera, size]);

  const selected = new Set(selection);
  const selectionRect = useMemo(() => {
    const ids = selection.filter((id) => id in doc.nodes);
    return ids.length > 0 ? projectBounds(view, computeExactBounds(doc, ids)) : null;
  }, [doc, selection, view]);

  const path = (points: ReadonlyArray<readonly [number, number]>, offset: [number, number] | null) =>
    points
      .map(([u, v], index) => {
        const [x, y] = toScreen(u + (offset?.[0] ?? 0), v + (offset?.[1] ?? 0));
        return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ') + ' Z';

  const [ox, oy] = toScreen(0, 0);
  const rulerValue = (meters: number) => String(Math.round(toUnit(meters, unit)));

  return (
    <div ref={container} className="relative size-full touch-none overflow-hidden select-none" style={{ background: PAPER }}>
      <svg
        width={size.width}
        height={size.height}
        role="img"
        aria-label={`Plan coté, vue de ${VIEW_LABELS[view].toLowerCase()}`}
        onPointerDown={onPointerDownBackground}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ cursor: gesture.current?.kind === 'pan' ? 'grabbing' : 'default', display: 'block' }}
      >
        {/* Grille */}
        <g stroke={INK}>
          {grid.vertical.map(({ at, major }) => {
            const [x] = toScreen(at, 0);
            return <line key={`v${at}`} x1={x} x2={x} y1={0} y2={size.height} strokeOpacity={major ? 0.16 : 0.06} />;
          })}
          {grid.horizontal.map(({ at, major }) => {
            const [, y] = toScreen(0, at);
            return <line key={`h${at}`} x1={0} x2={size.width} y1={y} y2={y} strokeOpacity={major ? 0.16 : 0.06} />;
          })}
        </g>
        {/* Axes d'origine : le sol en vue de face et de profil. */}
        <line x1={0} x2={size.width} y1={oy} y2={oy} stroke={INK} strokeWidth={view === 'top' ? 1 : 1.6} strokeOpacity={view === 'top' ? 0.35 : 0.9} />
        <line x1={ox} x2={ox} y1={0} y2={size.height} stroke={INK} strokeOpacity={0.35} />

        {/* Pièces */}
        {outlines.map((outline) => {
          const isSelected = selected.has(outline.rootId) || selected.has(outline.nodeId);
          const offset = isSelected && selected.has(outline.rootId) ? dragOffset : null;
          if (outline.role === 'cavity') {
            return (
              <path
                key={outline.nodeId}
                d={path(outline.points, selected.has(outline.rootId) ? dragOffset : null)}
                fill={PAPER}
                fillOpacity={0.75}
                stroke={INK}
                strokeWidth={1}
                strokeLinejoin="round"
                pointerEvents="none"
              />
            );
          }
          const tool = outline.role === 'tool';
          return (
            <path
              key={outline.nodeId}
              d={path(outline.points, offset)}
              fill={tool ? 'none' : isSelected ? `${ACCENT}26` : `${INK}14`}
              stroke={tool || isSelected ? ACCENT : INK}
              strokeWidth={isSelected ? 2 : 1.4}
              strokeDasharray={tool ? '5 4' : undefined}
              strokeLinejoin="round"
              style={{ cursor: 'move' }}
              onPointerDown={(event) => onPointerDownPiece(event, outline.rootId)}
            />
          );
        })}

        {/* Plan de coupe en cours de réglage */}
        {cutPreview && <CutLine view={view} preview={cutPreview} toScreen={toScreen} width={size.width} height={size.height} />}

        {/* Cotes de la sélection (ou hors-tout si rien n'est sélectionné) */}
        {(selectionRect ?? overall) && (
          <DimensionMarks
            rect={(selectionRect ?? overall) as Rect2}
            offset={selectionRect ? dragOffset : null}
            toScreen={toScreen}
            color={selectionRect ? ACCENT : INK}
            format={(meters) => formatLength(meters, unit)}
          />
        )}

        {/* Règles graduées */}
        <rect x={0} y={0} width={size.width} height={RULER} fill="#ffffff" fillOpacity={0.92} />
        <rect x={0} y={0} width={RULER + 4} height={size.height} fill="#ffffff" fillOpacity={0.92} />
        <g fontSize={10} fontWeight={600} fill="#676b66" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {grid.uLabels.map((u) => {
            const [x] = toScreen(u, 0);
            return x > RULER + 12 ? (
              <text key={`lu${u}`} x={x} y={16} textAnchor="middle">
                {rulerValue(u)}
              </text>
            ) : null;
          })}
          {grid.vLabels.map((v) => {
            const [, y] = toScreen(0, v);
            return y > RULER + 8 ? (
              <text key={`lv${v}`} x={RULER / 2 + 2} y={y + 3.5} textAnchor="middle">
                {rulerValue(view === 'top' ? -v : v)}
              </text>
            ) : null;
          })}
        </g>
        <rect x={0} y={0} width={RULER + 4} height={RULER} fill="#ffffff" />
        <text x={(RULER + 4) / 2} y={16} textAnchor="middle" fontSize={9} fontWeight={700} fill="#676b66">
          {unit}
        </text>
      </svg>

      <p className="pointer-events-none absolute bottom-3 left-10 rounded-full bg-white/85 px-2.5 py-1 text-[0.6875rem] font-semibold text-ink-soft">
        Blueprint · {VIEW_LABELS[view]} · axes {AXIS_LABELS[view][0]} / {AXIS_LABELS[view][1]}
      </p>

      <div className="absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-xl border border-line bg-surface/95 shadow-card">
        {(
          [
            ['Zoom avant', Plus, () => zoomAt(1.3)],
            ['Zoom arrière', Minus, () => zoomAt(1 / 1.3)],
            ['Ajuster à l’objet', Maximize, fit],
          ] as const
        ).map(([label, Icon, action]) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            title={label}
            onClick={action}
            className="grid size-11 place-items-center text-ink-soft hover:bg-sunken hover:text-ink lg:size-10"
          >
            <Icon size={16} aria-hidden />
          </button>
        ))}
      </div>
    </div>
  );
}

/* ── Cotations ────────────────────────────────────────────────────────────────────────── */

interface DimensionMarksProps {
  rect: Rect2;
  offset: [number, number] | null;
  toScreen: (u: number, v: number) => [number, number];
  color: string;
  format: (meters: number) => string;
}

/** Deux lignes de cote (largeur au-dessus, hauteur à droite) avec butées et étiquettes. */
function DimensionMarks({ rect, offset, toScreen, color, format }: DimensionMarksProps) {
  const du = offset?.[0] ?? 0;
  const dv = offset?.[1] ?? 0;
  const [x0, y1] = toScreen(rect.u0 + du, rect.v0 + dv);
  const [x1, y0] = toScreen(rect.u1 + du, rect.v1 + dv);
  const gap = 26;
  const tick = 5;
  const top = y0 - gap;
  const right = x1 + gap;
  const width = rect.u1 - rect.u0;
  const height = rect.v1 - rect.v0;

  const label = (x: number, y: number, text: string) => {
    const w = text.length * 6.6 + 16;
    return (
      <g>
        <rect x={x - w / 2} y={y - 11} width={w} height={22} rx={11} fill={color} />
        <text x={x} y={y + 4} textAnchor="middle" fontSize={11.5} fontWeight={700} fill="#ffffff">
          {text}
        </text>
      </g>
    );
  };

  return (
    <g stroke={color} strokeWidth={1.6} pointerEvents="none">
      {width > 0.0005 && (
        <>
          <line x1={x0} x2={x1} y1={top} y2={top} />
          <line x1={x0} x2={x0} y1={top - tick} y2={top + tick} />
          <line x1={x1} x2={x1} y1={top - tick} y2={top + tick} />
          <g stroke="none">{label((x0 + x1) / 2, top, format(width))}</g>
        </>
      )}
      {height > 0.0005 && (
        <>
          <line x1={right} x2={right} y1={y0} y2={y1} />
          <line x1={right - tick} x2={right + tick} y1={y0} y2={y0} />
          <line x1={right - tick} x2={right + tick} y1={y1} y2={y1} />
          <g stroke="none">{label(right, (y0 + y1) / 2, format(height))}</g>
        </>
      )}
    </g>
  );
}

interface CutLineProps {
  view: View;
  preview: { axis: 'x' | 'y' | 'z'; position: number };
  toScreen: (u: number, v: number) => [number, number];
  width: number;
  height: number;
}

/** Trace du plan de coupe dans la vue (invisible s'il est parallèle au plan de vue). */
function CutLine({ view, preview, toScreen, width, height }: CutLineProps) {
  const at: [number, number, number] = [0, 0, 0];
  at[{ x: 0, y: 1, z: 2 }[preview.axis]] = preview.position;
  const [u, v] = projectPoint(view, ...at);
  const [x, y] = toScreen(u, v);
  const horizontalAxis = { top: 'x', front: 'x', side: 'z' }[view];
  const verticalAxis = { top: 'z', front: 'y', side: 'y' }[view];
  const props = { stroke: ACCENT, strokeWidth: 2, strokeDasharray: '8 5', pointerEvents: 'none' as const };
  if (preview.axis === horizontalAxis) return <line x1={x} x2={x} y1={0} y2={height} {...props} />;
  if (preview.axis === verticalAxis) return <line x1={0} x2={width} y1={y} y2={y} {...props} />;
  return null;
}
