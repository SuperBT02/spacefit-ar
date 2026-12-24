import { useCallback, useEffect, useRef, useState } from 'react';

export interface Orientation {
  /** Inclinaison vers le bas, en degrés (0 = téléphone vertical, 90 = à plat vers le sol). */
  pitch: number;
  /** Rotation autour de la verticale depuis l'activation, en degrés. */
  yaw: number;
}

interface PermissionCapable {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

/**
 * Orientation du téléphone (gyroscope). `enable()` doit être appelé depuis un geste :
 * iOS exige une autorisation explicite. `onChange` est appelé à chaque mesure, hors React,
 * pour ne pas déclencher un rendu à 60 Hz.
 */
export function useDeviceOrientation(onChange: (orientation: Orientation) => void) {
  const [active, setActive] = useState(false);
  const [supported] = useState(() => typeof window !== 'undefined' && 'DeviceOrientationEvent' in window);
  const handler = useRef(onChange);
  handler.current = onChange;
  const origin = useRef<number | null>(null);

  const enable = useCallback(async (): Promise<boolean> => {
    if (!supported) return false;
    try {
      const request = (DeviceOrientationEvent as unknown as PermissionCapable).requestPermission;
      if (typeof request === 'function' && (await request()) !== 'granted') return false;
    } catch {
      return false;
    }
    origin.current = null;
    setActive(true);
    return true;
  }, [supported]);

  const disable = useCallback(() => setActive(false), []);

  useEffect(() => {
    if (!active) return;
    const onOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.alpha === null) return;
      origin.current ??= event.alpha;
      let yaw = event.alpha - origin.current;
      if (yaw > 180) yaw -= 360;
      if (yaw < -180) yaw += 360;
      // Téléphone tenu en portrait : beta = 90° quand il est vertical.
      handler.current({ pitch: Math.min(89, Math.max(-30, 90 - event.beta)), yaw });
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, [active]);

  return { supported, active, enable, disable };
}
