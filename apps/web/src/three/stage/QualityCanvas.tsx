import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, type CanvasProps } from '@react-three/fiber';
import { useState, type ReactNode } from 'react';
import { usePrefsStore } from '@/stores/prefsStore';
import { AMBIANCES } from './ambiances';
import { useQuality } from './useQuality';

interface QualityCanvasProps extends Omit<CanvasProps, 'dpr' | 'shadows' | 'gl' | 'children'> {
  children: ReactNode;
  /** `true` : conserve le tampon de dessin (nécessaire pour capturer l'image). */
  preserveDrawingBuffer?: boolean;
  /** `true` : fond transparent (la 3D se superpose au flux caméra). */
  transparent?: boolean;
}

/**
 * `<Canvas>` R3F réglé par le profil de qualité : densité de pixels, ombres et
 * anti-crénelage. En mode Auto, la densité baisse d'elle-même si la fluidité chute
 * (et remonte quand elle revient), pour rester utilisable sur les machines modestes.
 */
export function QualityCanvas({ children, preserveDrawingBuffer = false, transparent = false, style, ...props }: QualityCanvasProps) {
  const { profile, epoch } = useQuality();
  const auto = usePrefsStore((state) => state.quality === 'auto');
  const ambiance = usePrefsStore((state) => state.ambiance);
  const [factor, setFactor] = useState(1);
  const maxDpr = auto ? Math.max(0.75, profile.maxDpr * (0.5 + 0.5 * factor)) : profile.maxDpr;
  const [top, bottom] = AMBIANCES[ambiance].backdrop;

  return (
    <Canvas
      // Anti-crénelage et tampon de dessin sont fixés à la création du contexte WebGL.
      key={`${epoch}-${preserveDrawingBuffer}`}
      shadows={profile.shadows ? 'percentage' : false}
      dpr={[Math.min(1, maxDpr), maxDpr]}
      gl={{ antialias: profile.antialias, powerPreference: 'high-performance', preserveDrawingBuffer, alpha: true }}
      style={transparent ? { ...style } : { background: `linear-gradient(${top}, ${bottom})`, ...style }}
      {...props}
    >
      {auto && <PerformanceMonitor onChange={({ factor: next }) => setFactor(Math.round(next * 4) / 4)} />}
      {children}
    </Canvas>
  );
}
