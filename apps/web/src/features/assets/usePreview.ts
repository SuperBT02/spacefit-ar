import type { Asset, AssetFront } from '@spacefit/contracts';
import { useEffect, useState } from 'react';
import { FRONT_QUARTER_TURNS, scaledSize } from '@spacefit/core/import';
import { createAssetDocument, type SceneDocument } from '@spacefit/core/scene';
import { parseAssetModel, putAssetModel, removeAssetModel, type AssetModel } from '@/three/assets/assetModels';
import { renderDocumentCanvas } from '@/three/thumbnails';
import { getAssetFile } from './api';

const FRONTS: readonly AssetFront[] = ['front', 'right', 'back', 'left'];
/** Azimut de la caméra pour regarder chaque côté du fichier (0 = face, positif = côté droit). */
const AZIMUTH: Record<AssetFront, number> = { front: 0, right: 90, back: 180, left: -90 };

/** Copie d'un modèle mise à l'échelle et tournée. L'aperçu d'analyse est réduit : plus grande cote = 1. */
function transformed(base: AssetModel, scale: number, quarterTurns: number): AssetModel {
  return {
    ...base,
    parts: base.parts.map((part) => {
      const geometry = part.geometry.clone();
      geometry.scale(scale, scale, scale);
      if (quarterTurns !== 0) geometry.rotateY((quarterTurns * Math.PI) / 2);
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      return { id: part.id, geometry };
    }),
  };
}

function previewDocument(key: string, name: string, size: { width: number; depth: number; height: number }): SceneDocument {
  // Document jetable, jamais enregistré : il sert seulement à passer par le chemin de rendu commun.
  return createAssetDocument({ assetId: '00000000-0000-4000-8000-000000000000', sha256: key, name, size });
}

export interface AssetPreview {
  /** Aperçu aux cotes et à l'orientation en cours de confirmation ; `null` tant qu'il charge. */
  doc: SceneDocument | null;
  /** Une image par côté du fichier, pour désigner la face avant. */
  sides: Partial<Record<AssetFront, string>>;
  failed: boolean;
}

/**
 * Aperçu 3D d'un fichier analysé, avant conversion. Il suit l'unité et la face avant que
 * l'artisan est en train de choisir : c'est en le voyant coté qu'il confirme l'échelle (EF-21).
 */
export function usePreview(orgId: string | undefined, asset: Asset, unitScale: number | null, front: AssetFront): AssetPreview {
  const [base, setBase] = useState<AssetModel | null>(null);
  const [sides, setSides] = useState<Partial<Record<AssetFront, string>>>({});
  const [failed, setFailed] = useState(false);
  const key = `preview:${asset.id}`;
  const raw = asset.analysis?.rawSize;
  const hasPreview = asset.derivatives.some((derivative) => derivative.kind === 'preview');

  useEffect(() => {
    if (!orgId || !hasPreview) return;
    let cancelled = false;
    let loaded: AssetModel | null = null;
    void (async () => {
      try {
        const link = await getAssetFile(orgId, asset.id, 'preview');
        const response = await fetch(link.url);
        if (!response.ok) throw new Error(String(response.status));
        loaded = await parseAssetModel(await response.arrayBuffer());
        if (cancelled) return;
        setBase(loaded);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      for (const part of loaded?.parts ?? []) part.geometry.dispose();
      setBase(null);
    };
  }, [orgId, asset.id, hasPreview]);

  // Les quatre vues se rendent une fois, sur l'aperçu réduit, dans l'orientation du fichier.
  useEffect(() => {
    if (!base || !raw) return;
    const longest = Math.max(raw.width, raw.depth, raw.height);
    const sideKey = `${key}:sides`;
    putAssetModel(sideKey, transformed(base, 1, 0));
    const doc = previewDocument(sideKey, asset.name, { width: raw.width / longest, depth: raw.depth / longest, height: raw.height / longest });
    const rendered: Partial<Record<AssetFront, string>> = {};
    for (const side of FRONTS) rendered[side] = renderDocumentCanvas(doc, { width: 360, height: 270, azimuth: AZIMUTH[side], elevation: 8 }).toDataURL('image/png');
    removeAssetModel(sideKey);
    setSides(rendered);
  }, [base, raw, key, asset.name]);

  const [doc, setDoc] = useState<SceneDocument | null>(null);
  useEffect(() => {
    if (!base || !raw || unitScale === null) {
      setDoc(null);
      return;
    }
    const longest = Math.max(raw.width, raw.depth, raw.height);
    putAssetModel(key, transformed(base, longest * unitScale, FRONT_QUARTER_TURNS[front]));
    setDoc(previewDocument(key, asset.name, scaledSize(raw, unitScale, front)));
  }, [base, raw, unitScale, front, key, asset.name]);

  useEffect(() => () => removeAssetModel(key), [key]);

  return { doc, sides, failed };
}
