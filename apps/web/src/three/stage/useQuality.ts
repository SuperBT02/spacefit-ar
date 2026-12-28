import { useMemo } from 'react';
import { usePrefsStore } from '@/stores/prefsStore';
import { applyRenderDetail } from '@/three/applyRenderDetail';
import { resolveQuality, type QualityProfile } from '@/three/quality';

export interface ActiveQuality {
  profile: QualityProfile;
  /** Change quand les caches de rendu ont été vidés : sert de `key` pour reconstruire. */
  epoch: string;
}

/** Profil de qualité actif (préférences + détection de l'appareil), appliqué aux caches. */
export function useQuality(): ActiveQuality {
  const quality = usePrefsStore((state) => state.quality);
  const shadows = usePrefsStore((state) => state.shadows);
  const detailedTextures = usePrefsStore((state) => state.detailedTextures);
  const retina = usePrefsStore((state) => state.retina);

  return useMemo(() => {
    const profile = resolveQuality(quality, { shadows, detailedTextures, retina });
    // Idempotent : ne vide les caches que si la définition des textures ou des formes change.
    applyRenderDetail(profile);
    return { profile, epoch: `${profile.textureSize}-${profile.radialSegments}-${profile.antialias}` };
  }, [quality, shadows, detailedTextures, retina]);
}
