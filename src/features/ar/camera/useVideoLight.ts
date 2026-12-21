import { useEffect } from 'react';
import { useArStore } from '../arStore';

const SAMPLE = 16;

/**
 * Estime la lumière de la pièce à partir de l'image caméra : toutes les 600 ms, l'image
 * est réduite à 16 × 16 px et sa couleur moyenne donne l'intensité et la teinte de
 * l'éclairage 3D. Le meuble s'assombrit dans une pièce sombre et prend la teinte chaude
 * d'une lampe — c'est ce qui l'intègre visuellement au décor réel.
 */
export function useVideoLight(videoRef: React.RefObject<HTMLVideoElement | null>, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SAMPLE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    let smoothed: [number, number, number] | null = null;

    const sample = () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;
      context.drawImage(video, 0, 0, SAMPLE, SAMPLE);
      const { data } = context.getImageData(0, 0, SAMPLE, SAMPLE);
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i] ?? 0;
        g += data[i + 1] ?? 0;
        b += data[i + 2] ?? 0;
      }
      const count = data.length / 4;
      const current: [number, number, number] = [r / count, g / count, b / count];
      // Lissage exponentiel : pas de scintillement quand une source lumineuse traverse l'image.
      smoothed = smoothed ? (smoothed.map((value, i) => value * 0.7 + (current[i] ?? 0) * 0.3) as [number, number, number]) : current;
      const [sr, sg, sb] = smoothed;
      const luminance = (0.2126 * sr + 0.7152 * sg + 0.0722 * sb) / 255;
      // 0,45 de luminance moyenne ≈ pièce normalement éclairée.
      const intensity = Math.min(1.6, Math.max(0.35, luminance / 0.45));
      // Teinte normalisée (on garde la dominante, pas la luminosité), adoucie vers le blanc.
      const peak = Math.max(sr, sg, sb, 1);
      const tint = [sr, sg, sb].map((value) => Math.round(255 * (0.55 + 0.45 * (value / peak))));
      const color = `#${tint.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
      useArStore.getState().setLight({ intensity: Math.round(intensity * 20) / 20, color });
    };

    const timer = setInterval(sample, 600);
    return () => {
      clearInterval(timer);
      useArStore.getState().setLight({ intensity: 1, color: '#ffffff' });
    };
  }, [videoRef, active]);
}
