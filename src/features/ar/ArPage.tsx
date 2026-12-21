import { Camera, LoaderCircle, ScanLine, ShieldAlert, VideoOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { QualitySettings } from '@/app/layout/QualitySettings';
import { cn } from '@/lib/cn';
import { canvasToBlob, composePhoto } from '@/features/capture/compose';
import { buildSheet } from '@/features/capture/sheet';
import { savePhoto } from '@/lib/persistence/gallery';
import { usePrefsStore } from '@/stores/prefsStore';
import { DEFAULT_CALIBRATION, useArStore } from './arStore';
import { applyOrientation, CameraView, type SceneBridge } from './camera/CameraView';
import { useCameraStream, type CameraStatus } from './camera/useCameraStream';
import { useDeviceOrientation } from './camera/useDeviceOrientation';
import { useVideoLight } from './camera/useVideoLight';
import { detectArCapabilities, preferredMode, type ArCapabilities, type ArMode } from './capabilities';
import { ArHud, type CaptureActions } from './components/ArHud';
import { listSubjectChoices, resolveSubject, type SubjectChoice } from './subject';
import { XrView, xrStore } from './webxr/XrView';

/** Étapes de l'essai : choix du mode, puis l'un des trois modes. */
type Stage = 'intro' | ArMode;

/**
 * « Essayer dans ma pièce » : plein écran, hors de la coquille de l'application.
 * Choisit la meilleure stratégie disponible — AR native (WebXR), caméra en direct
 * calibrable, ou aperçu sans caméra — et gère proprement permissions et erreurs.
 */
export function ArPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const subject = useArStore((state) => state.subject);
  const [capabilities, setCapabilities] = useState<ArCapabilities | null>(null);
  const [choices, setChoices] = useState<SubjectChoice[]>([]);
  const [stage, setStage] = useState<Stage>('intro');
  const [xrError, setXrError] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const camera = useCameraStream();
  const bridge = useRef<SceneBridge | null>(null);

  /* ── Chargement de l'objet et des capacités ─────────────────────────────────────── */
  const request = `${params.get('produit') ?? ''}|${params.get('finition') ?? ''}|${params.get('creation') ?? ''}`;
  useEffect(() => {
    let cancelled = false;
    resolveSubject(params).then(
      (resolved) => !cancelled && useArStore.getState().setSubject(resolved),
      (error: unknown) => console.error('Objet à essayer introuvable :', error),
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  useEffect(() => {
    let cancelled = false;
    detectArCapabilities().then((detected) => !cancelled && setCapabilities(detected));
    listSubjectChoices().then((list) => !cancelled && setChoices(list));
    // Chaque visite repart d'un placement et d'une calibration neutres.
    useArStore.getState().setCalibration(DEFAULT_CALIBRATION);
    return () => {
      cancelled = true;
    };
  }, []);

  /* ── Gyroscope et lumière (mode Caméra Live) ────────────────────────────────────── */
  const orientation = useDeviceOrientation((value) => applyOrientation(bridge.current, value));
  const toggleGyro = useCallback(async () => {
    if (orientation.active) {
      orientation.disable();
      useArStore.getState().setGyro(false);
      // Rend la main aux curseurs : on ré-applique la calibration manuelle.
      if (bridge.current) bridge.current.camera.rotation.y = 0;
      useArStore.getState().setCalibration({});
    } else if (await orientation.enable()) {
      useArStore.getState().setGyro(true);
    }
  }, [orientation]);

  useVideoLight(camera.videoRef, stage === 'camera' && camera.status === 'live');

  /* ── Démarrage des modes ────────────────────────────────────────────────────────── */
  const startCamera = useCallback(async () => {
    setStage('camera');
    await camera.start();
  }, [camera]);

  const startXr = useCallback(async () => {
    setXrError(false);
    setStage('webxr');
    try {
      const session = await xrStore.enterAR();
      if (!session) throw new Error('Session AR refusée');
    } catch (error) {
      console.warn('Session WebXR impossible :', error);
      setXrError(true);
      setStage('intro');
    }
  }, []);

  const close = useCallback(() => {
    xrStore.getState().session?.end().catch(() => undefined);
    camera.stop();
    // Retour à la page d'où l'on vient, sinon au catalogue.
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  }, [camera, navigate]);

  const onXrEnd = useCallback(() => setStage('intro'), []);

  /* ── Capture photo ──────────────────────────────────────────────────────────────── */
  const [photoCount, setPhotoCount] = useState(0);
  const isLive = stage === 'camera' && camera.status === 'live';
  const capture: CaptureActions = {
    count: photoCount,
    live: isLive,
    openGallery: () => {
      camera.stop();
      navigate('/galerie');
    },
    shoot: async (label) => {
      const current = useArStore.getState().subject;
      if (!bridge.current || !current) return;
      bridge.current.render();
      const photo = composePhoto({ scene: bridge.current.canvas, video: isLive ? camera.videoRef.current : null });
      await savePhoto({
        blob: await canvasToBlob(photo, 'image/jpeg', 0.92),
        width: photo.width,
        height: photo.height,
        subjectName: current.name,
        subjectSize: current.size,
        label,
      });
      setPhotoCount((count) => count + 1);
    },
    sheet: async (withRoom) => {
      const current = useArStore.getState().subject;
      if (!current) return;
      const video = withRoom && isLive ? camera.videoRef.current : null;
      const sheet = await buildSheet({
        doc: current.doc,
        name: current.name,
        caption: current.caption,
        size: current.size,
        unit: usePrefsStore.getState().unit,
        backdrop: video,
        ...(video && { backdropSize: { width: video.videoWidth, height: video.videoHeight } }),
      });
      await savePhoto({
        blob: await canvasToBlob(sheet, 'image/jpeg', 0.92),
        width: sheet.width,
        height: sheet.height,
        subjectName: current.name,
        subjectSize: current.size,
        label: withRoom ? 'Planche 4 angles · ma pièce' : 'Planche 4 angles · studio',
      });
      setPhotoCount((count) => count + 1);
    },
  };

  // La caméra n'a pas pu démarrer : on bascule sur l'aperçu, avec l'explication.
  const cameraFailed = stage === 'camera' && (camera.status === 'denied' || camera.status === 'unavailable' || camera.status === 'error');

  if (!subject || !capabilities) {
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-ink text-white" role="status" aria-label="Préparation de l’essai">
        <LoaderCircle size={30} className="animate-spin" aria-hidden />
      </div>
    );
  }

  const mode: ArMode = stage === 'intro' ? 'preview' : cameraFailed ? 'preview' : stage;
  const hud = (
    <ArHud
      mode={mode}
      capabilities={capabilities}
      choices={choices}
      onClose={close}
      onOpenQuality={() => setQualityOpen(true)}
      {...(mode !== 'webxr' && { capture })}
      {...(mode !== 'webxr' && { gyro: { supported: orientation.supported && capabilities.camera, active: orientation.active, toggle: toggleGyro } })}
    />
  );

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-ink">
      {stage === 'webxr' ? (
        <XrView overlay={hud} onSessionEnd={onXrEnd} />
      ) : (
        <>
          <CameraView videoRef={camera.videoRef} live={stage === 'camera' && camera.status === 'live'} bridgeRef={bridge} />
          {stage !== 'intro' && hud}
        </>
      )}

      {stage === 'intro' && (
        <IntroCard
          name={subject.name}
          capabilities={capabilities}
          xrError={xrError}
          onStartXr={startXr}
          onStartCamera={startCamera}
          onPreview={() => setStage('preview')}
          onClose={close}
        />
      )}
      {stage === 'camera' && camera.status === 'requesting' && (
        <Notice icon={<LoaderCircle size={22} className="animate-spin" aria-hidden />} title="Autorisez l’accès à la caméra">
          Votre navigateur vous demande la permission d’utiliser la caméra. L’image reste sur votre appareil.
        </Notice>
      )}
      {cameraFailed && <CameraFailure status={camera.status} secure={capabilities.secure} onRetry={startCamera} />}

      <QualitySettings open={qualityOpen} onClose={() => setQualityOpen(false)} />
    </div>
  );
}

/* ── Écran de démarrage ───────────────────────────────────────────────────────────────── */

interface IntroCardProps {
  name: string;
  capabilities: ArCapabilities;
  xrError: boolean;
  onStartXr: () => void;
  onStartCamera: () => void;
  onPreview: () => void;
  onClose: () => void;
}

function IntroCard({ name, capabilities, xrError, onStartXr, onStartCamera, onPreview, onClose }: IntroCardProps) {
  const best = preferredMode(capabilities);
  return (
    <div className="absolute inset-0 grid place-items-end bg-ink/45 p-3 sm:place-items-center">
      <section
        aria-labelledby="ar-intro-title"
        className="w-full max-w-md rounded-3xl bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink shadow-float"
      >
        <span className="grid size-12 place-items-center rounded-2xl bg-brand-soft text-brand">
          <ScanLine size={24} aria-hidden />
        </span>
        <h1 id="ar-intro-title" className="mt-4 text-2xl font-extrabold tracking-tight text-balance">
          Essayer « {name} » dans votre pièce
        </h1>
        <p className="mt-2 text-sm text-ink-soft text-pretty">
          {best === 'webxr' && 'Votre téléphone gère la réalité augmentée : l’objet sera ancré au sol, à sa taille réelle.'}
          {best === 'camera' &&
            (capabilities.ios
              ? 'La caméra s’ouvre avec l’objet par-dessus. Pour un ancrage réel au sol, utilisez ensuite « Voir en AR (Quick Look) » dans Exporter.'
              : 'La caméra s’ouvre avec l’objet par-dessus, à l’échelle. Vous réglez la hauteur pour que la grille colle à votre sol.')}
          {best === 'preview' &&
            (capabilities.secure
              ? 'Aucune caméra n’est accessible sur cet appareil : vous pouvez tout de même prévisualiser l’objet et l’exporter.'
              : 'La caméra exige une connexion sécurisée (HTTPS). Ouvrez le site en https:// pour l’activer ; en attendant, un aperçu sans caméra est disponible.')}
        </p>

        {xrError && (
          <p className="mt-3 rounded-xl bg-accent-soft px-3 py-2 text-xs font-semibold text-accent" role="alert">
            La session AR n’a pas pu démarrer (autorisation refusée ou ARCore indisponible). Essayez la caméra simple.
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          {capabilities.webxr && (
            <StartButton primary icon={<ScanLine size={19} aria-hidden />} onClick={onStartXr}>
              Démarrer l’AR à l’échelle 1:1
            </StartButton>
          )}
          {capabilities.camera && (
            <StartButton primary={!capabilities.webxr} icon={<Camera size={19} aria-hidden />} onClick={onStartCamera}>
              {capabilities.webxr ? 'Utiliser la caméra simple' : 'Activer la caméra'}
            </StartButton>
          )}
          <StartButton primary={best === 'preview'} onClick={onPreview}>
            Aperçu sans caméra
          </StartButton>
          <button type="button" onClick={onClose} className="min-h-11 text-sm font-semibold text-muted hover:text-ink">
            Retour
          </button>
        </div>
      </section>
    </div>
  );
}

function StartButton({ primary, icon, onClick, children }: { primary?: boolean; icon?: React.ReactNode; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex min-h-13 items-center justify-center gap-2 rounded-full px-5 text-base font-bold',
        primary ? 'bg-brand text-white hover:bg-brand-strong' : 'border border-line-strong bg-surface hover:bg-sunken/60',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

/* ── Messages d'état de la caméra ─────────────────────────────────────────────────────── */

function Notice({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-3 top-24 mx-auto max-w-sm rounded-2xl bg-surface p-4 text-ink shadow-float" role="status">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-brand">{icon}</span>
        <div>
          <p className="text-sm font-extrabold">{title}</p>
          <p className="mt-0.5 text-xs text-ink-soft">{children}</p>
        </div>
      </div>
    </div>
  );
}

function CameraFailure({ status, secure, onRetry }: { status: CameraStatus; secure: boolean; onRetry: () => void }) {
  const denied = status === 'denied';
  return (
    <div className="absolute inset-x-3 top-24 mx-auto max-w-sm rounded-2xl bg-surface p-4 text-ink shadow-float" role="alert">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-accent">{denied ? <ShieldAlert size={22} aria-hidden /> : <VideoOff size={22} aria-hidden />}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold">{denied ? 'Accès à la caméra refusé' : 'Caméra indisponible'}</p>
          <p className="mt-0.5 text-xs text-ink-soft">
            {denied
              ? 'Autorisez la caméra pour ce site dans les réglages du navigateur (icône à gauche de l’adresse), puis réessayez.'
              : secure
                ? 'Aucune caméra n’a été trouvée, ou elle est utilisée par une autre application.'
                : 'La caméra n’est accessible qu’en HTTPS. Ouvrez le site avec une adresse en https://.'}
            {' '}L’aperçu sans caméra reste utilisable.
          </p>
          <button type="button" onClick={onRetry} className="mt-2 min-h-10 rounded-full bg-brand px-4 text-xs font-bold text-white">
            Réessayer
          </button>
        </div>
      </div>
    </div>
  );
}
