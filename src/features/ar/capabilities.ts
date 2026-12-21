/** Ce que l'appareil sait faire, pour choisir la meilleure stratégie d'essai en situation. */
export interface ArCapabilities {
  /** WebXR `immersive-ar` (Chrome Android avec ARCore) : ancrage réel à l'échelle 1:1. */
  webxr: boolean;
  /** Accès caméra par `getUserMedia` (exige HTTPS ou localhost). */
  camera: boolean;
  /** iPhone / iPad : pas de WebXR, mais AR Quick Look via un fichier .usdz. */
  ios: boolean;
  /** Page servie en contexte sécurisé. */
  secure: boolean;
}

export type ArMode = 'webxr' | 'camera' | 'preview';

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  // iPadOS se présente comme un Mac : on le reconnaît à son écran tactile.
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export async function detectArCapabilities(): Promise<ArCapabilities> {
  const secure = typeof window !== 'undefined' && window.isSecureContext;
  // API présente mais bloquée (politique de permissions, iframe…) : on retombe sur `false`.
  const webxr = secure && !!navigator.xr && (await navigator.xr.isSessionSupported('immersive-ar').catch(() => false));
  return {
    webxr,
    camera: secure && typeof navigator.mediaDevices?.getUserMedia === 'function',
    ios: isIos(),
    secure,
  };
}

/** Mode proposé par défaut : le plus fidèle disponible. */
export function preferredMode(capabilities: ArCapabilities): ArMode {
  if (capabilities.webxr) return 'webxr';
  if (capabilities.camera) return 'camera';
  return 'preview';
}
