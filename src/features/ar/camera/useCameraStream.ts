import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraStatus = 'idle' | 'requesting' | 'live' | 'denied' | 'unavailable' | 'error';

export interface CameraStream {
  status: CameraStatus;
  /** À poser sur l'élément `<video>` qui affiche le flux. */
  videoRef: React.RefObject<HTMLVideoElement | null>;
  /** Demande l'accès à la caméra (à appeler depuis un geste de l'utilisateur). */
  start: () => Promise<void>;
  stop: () => void;
}

/**
 * Flux de la caméra ARRIÈRE (`facingMode: environment`), avec repli sur n'importe quelle
 * caméra (webcam d'ordinateur). Le flux est coupé au démontage : le voyant s'éteint.
 */
export function useCameraStream(): CameraStream {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>('idle');

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStatus('idle');
  }, []);

  const start = useCallback(async () => {
    if (!window.isSecureContext || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      setStatus('unavailable');
      return;
    }
    setStatus('requesting');
    try {
      const ideal = { width: { ideal: 1920 }, height: { ideal: 1080 } };
      const stream = await navigator.mediaDevices
        .getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, ...ideal } })
        .catch(() => navigator.mediaDevices.getUserMedia({ audio: false, video: true }));
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        // `play()` peut être refusé si l'onglet a perdu le focus : le flux reprendra seul.
        await video.play().catch(() => undefined);
      }
      setStatus('live');
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') setStatus('denied');
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') setStatus('unavailable');
      else setStatus('error');
    }
  }, []);

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    },
    [],
  );

  return { status, videoRef, start, stop };
}
