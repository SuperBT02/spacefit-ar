import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, type ReactNode } from 'react';
import { usePrefsStore } from '@/stores/prefsStore';
import { onLibraryTextureLoaded } from '../materials/libraryTextures';
import { getStudioEnvironment } from './environment';
import { createStudioLighting } from './lighting';
import { useQuality } from './useQuality';

interface StudioStageProps {
  /** Rayon de la sphère englobante de l'objet présenté (mètres). */
  radius: number;
  children: ReactNode;
}

/**
 * Plateau de prise de vue : environnement procédural (reflets), trois lumières et sol
 * attrape-ombres, réglés par l'ambiance choisie et le profil de qualité.
 */
export function StudioStage({ radius, children }: StudioStageProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  const ambiance = usePrefsStore((state) => state.ambiance);
  const { profile } = useQuality();

  // Le rayon est arrondi : redimensionner une pièce de quelques cm ne recrée pas l'éclairage.
  const reach = Math.ceil(radius * 4) / 4;
  const lighting = useMemo(
    () => createStudioLighting(reach, { ambiance, shadows: profile.shadows, shadowMapSize: profile.shadowMapSize }),
    [reach, ambiance, profile.shadows, profile.shadowMapSize],
  );
  useEffect(() => () => lighting.dispose(), [lighting]);

  useEffect(() => {
    scene.environment = getStudioEnvironment(gl);
    scene.environmentIntensity = lighting.environmentIntensity;
    invalidate();
    return () => {
      scene.environment = null;
    };
  }, [gl, scene, lighting, invalidate]);

  // Une texture scannée arrive après le premier rendu : la vue se redessine à ce moment-là.
  useEffect(() => onLibraryTextureLoaded(() => invalidate()), [invalidate]);

  return (
    <>
      {lighting.objects.map((object) => (
        <primitive key={object.uuid} object={object} />
      ))}
      {children}
    </>
  );
}
