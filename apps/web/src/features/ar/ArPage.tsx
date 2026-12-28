import { Camera, LoaderCircle, ScanLine, ShieldAlert, VideoOff } from 'lucide-react';
import { InvalidShareLinkError } from '@spacefit/core/scene';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { QualitySettings } from '@/app/layout/QualitySettings';
import { cn } from '@/lib/cn';
import { formatDimensions } from '@spacefit/core/units';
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
import { openQuickLook } from './exportModel';
import { CreationNotFoundError, listSubjectChoices, resolveSubject, type SubjectChoice } from './subject';
import { requestXrPhoto, XrView, xrStore } from './webxr/XrView';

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
  const [xrError, setXrError] = useState<string | null>(null);
  const [quickLookBusy, setQuickLookBusy] = useState(false);
  const [problem, setProblem] = useState<'creation' | 'link' | null>(null);
  const [qualityOpen, setQualityOpen] = useState(false);
  const camera = useCameraStream();
  const bridge = useRef<SceneBridge | null>(null);

  /* ── Chargement de l'objet et des capacités ─────────────────────────────────────── */
  const request = params.toString();
  useEffect(() => {
    let cancelled = false;
    setProblem(null);
    resolveSubject(new URLSearchParams(request)).then(
      (resolved) => !cancelled && useArStore.getState().setSubject(resolved),
      (error: unknown) => {
        if (cancelled) return;
        if (error instanceof CreationNotFoundError) setProblem('creation');
        else if (error instanceof InvalidShareLinkError) setProblem('link');
        else console.error('Objet à essayer introuvable :', error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [request]);

  useEffect(() => {
    let cancelled = false;
    detectArCapabilities().then((detected) => !cancelled && setCapabilities(detected));
    listSubjectChoices().then((list) => !cancelled && setChoices(list));
    // Chaque visite repart d'un placement et d'une calibration neutres.
    useArStore.getState().setCalibration(DEFAULT_CALIBRATION);
    return () => {
      cancelled = true;
      // La scène (meubles posés) ne survit pas à la page : la prochaine visite repart de l'URL.
      useArStore.getState().resetScene();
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

  // La vue WebXR est déjà montée (voir le rendu) : `enterAR` trouve son canvas, et l'appel
  // part directement du geste de l'utilisateur, comme l'exige le navigateur.
  const startXr = useCallback(() => {
    setXrError(null);
    setStage('webxr');
    xrStore.enterAR().then(
      (session) => {
        if (!session) {
          setXrError('Le navigateur n’a pas ouvert de session AR.');
          setStage('intro');
        }
      },
      (error: unknown) => {
        console.warn('Session WebXR impossible :', error);
        setXrError(describeXrError(error));
        setStage('intro');
      },
    );
  }, []);

  const startQuickLook = useCallback(async () => {
    const current = useArStore.getState().subject;
    if (!current) return;
    setQuickLookBusy(true);
    try {
      await openQuickLook(current.doc, {
        title: current.name,
        subtitle: formatDimensions(current.size, usePrefsStore.getState().unit),
      });
    } catch (error) {
      console.error('AR Quick Look impossible :', error);
      setXrError('Le fichier AR n’a pas pu être préparé. Réessayez.');
    } finally {
      setQuickLookBusy(false);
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
  const savePhotoOf = async (photo: HTMLCanvasElement, label: string) => {
    const current = useArStore.getState().subject;
    if (!current) return;
    await savePhoto({
      blob: await canvasToBlob(photo, 'image/jpeg', 0.92),
      width: photo.width,
      height: photo.height,
      subjectName: current.name,
      subjectSize: current.size,
      label,
    });
    setPhotoCount((count) => count + 1);
  };
  const capture: CaptureActions = {
    count: photoCount,
    live: isLive,
    guided: true,
    openGallery: () => {
      camera.stop();
      navigate('/galerie');
    },
    shoot: async (label) => {
      const current = useArStore.getState().subject;
      if (!bridge.current || !current) return;
      bridge.current.render();
      await savePhotoOf(composePhoto({ scene: bridge.current.canvas, video: isLive ? camera.videoRef.current : null }), label);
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

  // AR native : la photo composite passe par l'image caméra prêtée par la session.
  const xrCapture: CaptureActions = {
    ...capture,
    live: false,
    guided: false,
    openGallery: () => {
      xrStore.getState().session?.end().catch(() => undefined);
      navigate('/galerie');
    },
    shoot: async () => savePhotoOf(await requestXrPhoto(), 'AR · dans ma pièce'),
  };

  // La caméra n'a pas pu démarrer : on bascule sur l'aperçu, avec l'explication.
  const cameraFailed = stage === 'camera' && (camera.status === 'denied' || camera.status === 'unavailable' || camera.status === 'error');

  if (problem) {
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-canvas p-6 text-ink">
        <div className="max-w-sm text-center" role="alert">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent">
            <VideoOff size={26} aria-hidden />
          </span>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight">
            {problem === 'creation' ? 'Création introuvable sur cet appareil' : 'Lien de partage illisible'}
          </h1>
          <p className="mt-2 text-sm text-ink-soft text-pretty">
            {problem === 'creation'
              ? 'Les créations sont enregistrées dans le navigateur où elles ont été dessinées. Depuis « Créations », partagez-la par lien ou QR code : la création voyage alors dans le lien.'
              : 'Le lien est incomplet : il a sans doute été coupé en le copiant. Demandez à nouveau le lien ou le QR code de la création.'}
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <button type="button" onClick={() => navigate('/creations')} className="min-h-12 rounded-full bg-brand px-5 text-sm font-semibold text-white">
              Ouvrir mes créations
            </button>
            <button type="button" onClick={() => navigate('/')} className="min-h-12 rounded-full border border-line-strong bg-surface px-5 text-sm font-semibold">
              Essayer un meuble du catalogue
            </button>
          </div>
        </div>
      </div>
    );
  }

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
      capture={mode === 'webxr' ? xrCapture : capture}
      {...(mode !== 'webxr' && { gyro: { supported: orientation.supported && capabilities.camera, active: orientation.active, toggle: toggleGyro } })}
    />
  );

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-ink">
      {/* La vue WebXR reste montée dès l'écran d'accueil : son canvas doit exister avant
          que l'on demande la session AR. */}
      {capabilities.webxr && (stage === 'intro' || stage === 'webxr') ? (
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
          quickLookBusy={quickLookBusy}
          onQuickLook={startQuickLook}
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
  xrError: string | null;
  quickLookBusy: boolean;
  onQuickLook: () => void;
  onStartXr: () => void;
  onStartCamera: () => void;
  onPreview: () => void;
  onClose: () => void;
}

function IntroCard({ name, capabilities, xrError, quickLookBusy, onQuickLook, onStartXr, onStartCamera, onPreview, onClose }: IntroCardProps) {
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
        <h1 id="ar-intro-title" className="mt-4 text-2xl font-semibold tracking-tight text-balance">
          Essayer « {name} » dans votre pièce
        </h1>
        <p className="mt-2 text-sm text-ink-soft text-pretty">
          {best === 'webxr' && 'Votre téléphone gère la réalité augmentée : l’objet sera ancré au sol, à sa taille réelle.'}
          {best === 'camera' &&
            (capabilities.ios
              ? 'Sur iPhone et iPad, « Voir en AR » ouvre la visionneuse d’Apple : l’objet est ancré au sol, à sa taille réelle, dans votre pièce.'
              : 'La caméra s’ouvre avec l’objet par-dessus, à l’échelle. Vous réglez la hauteur pour que la grille colle à votre sol.')}
          {best === 'preview' &&
            (capabilities.secure
              ? 'Aucune caméra n’est accessible sur cet appareil : vous pouvez tout de même prévisualiser l’objet et l’exporter.'
              : 'La caméra exige une connexion sécurisée (HTTPS). Ouvrez le site en https:// pour l’activer ; en attendant, un aperçu sans caméra est disponible.')}
        </p>

        {xrError && (
          <p className="mt-3 rounded-xl bg-accent-soft px-3 py-2 text-xs font-semibold text-accent" role="alert">
            {xrError}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          {capabilities.webxr && (
            <StartButton primary icon={<ScanLine size={19} aria-hidden />} onClick={onStartXr}>
              Démarrer l’AR à l’échelle 1:1
            </StartButton>
          )}
          {capabilities.ios && (
            <StartButton primary icon={<ScanLine size={19} aria-hidden />} onClick={onQuickLook}>
              {quickLookBusy ? 'Préparation du modèle…' : 'Voir en AR dans ma pièce'}
            </StartButton>
          )}
          {capabilities.camera && (
            <StartButton primary={!capabilities.webxr && !capabilities.ios} icon={<Camera size={19} aria-hidden />} onClick={onStartCamera}>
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

        <TrialOptions webxr={capabilities.webxr} />
        <Diagnostic capabilities={capabilities} />
      </section>
    </div>
  );
}

/** Traduit l'échec d'une demande de session WebXR en explication utile. */
function describeXrError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'L’AR a été refusée : autorisez la caméra pour ce site, puis réessayez.';
  }
  if (name === 'NotSupportedError') {
    return 'Ce téléphone ne peut pas ouvrir de session AR : installez ou mettez à jour « Services Google Play pour la RA » (ARCore), puis réessayez.';
  }
  const detail = error instanceof Error ? error.message : String(error);
  return `La session AR n’a pas pu démarrer (${detail}). Essayez la caméra simple.`;
}

/**
 * Explique, point par point, pourquoi tel mode est proposé : utile pour comprendre sur
 * place ce qui manque (HTTPS, navigateur, ARCore) quand l'AR native n'apparaît pas.
 */
function Diagnostic({ capabilities }: { capabilities: ArCapabilities }) {
  const xrApi = typeof navigator !== 'undefined' && 'xr' in navigator;
  const rows: Array<{ ok: boolean; label: string; help: string }> = [
    { ok: capabilities.secure, label: 'Connexion sécurisée (HTTPS)', help: 'Ouvrez le site avec une adresse en https://.' },
    { ok: capabilities.camera, label: 'Accès à la caméra', help: 'Indisponible sans HTTPS ou sans caméra.' },
    {
      ok: xrApi,
      label: 'Navigateur compatible WebXR',
      help: capabilities.ios ? 'Safari sur iPhone ne le propose pas : utilisez « Voir en AR ».' : 'Utilisez Chrome sur Android.',
    },
    {
      ok: capabilities.webxr,
      label: 'AR native (ARCore)',
      help: capabilities.ios
        ? 'Remplacée sur iPhone par AR Quick Look.'
        : 'Téléphone Android compatible ARCore requis, avec « Services Google Play pour la RA » à jour.',
    },
  ];
  return (
    <details className="mt-3 rounded-2xl bg-sunken/70 px-3.5 py-2.5 text-xs">
      <summary className="cursor-pointer font-semibold text-ink-soft">Ce que votre appareil permet</summary>
      <ul className="mt-2 flex flex-col gap-1.5">
        {rows.map((row) => (
          <li key={row.label} className="flex gap-2">
            <span className={cn('font-semibold', row.ok ? 'text-brand' : 'text-accent')} aria-hidden>
              {row.ok ? '✓' : '✕'}
            </span>
            <span>
              <span className="font-semibold">{row.label}</span>
              <span className="sr-only">{row.ok ? ' : disponible' : ' : indisponible'}</span>
              {!row.ok && <span className="block text-muted">{row.help}</span>}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Options de l'essai, mémorisées : annonces vocales et occlusion (AR native). */
function TrialOptions({ webxr }: { webxr: boolean }) {
  const voice = usePrefsStore((state) => state.voiceGuidance);
  const occlusion = usePrefsStore((state) => state.arOcclusion);
  const { setVoiceGuidance, setArOcclusion } = usePrefsStore.getState();
  const speech = typeof window !== 'undefined' && 'speechSynthesis' in window;
  if (!webxr) return null;
  const options = [
    ...(speech ? [{ id: 'voice', label: 'Annonces vocales', hint: 'Les étapes du scan sont dites à voix haute.', value: voice, set: setVoiceGuidance }] : []),
    { id: 'occlusion', label: 'Occlusion (bêta)', hint: 'Un objet réel placé devant le meuble le masque. Selon le téléphone.', value: occlusion, set: setArOcclusion },
  ];
  return (
    <ul className="mt-4 flex flex-col gap-2.5 border-t border-line pt-3.5">
      {options.map((option) => (
        <li key={option.id} className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p id={`ar-option-${option.id}`} className="text-sm font-semibold">
              {option.label}
            </p>
            <p className="text-xs text-muted">{option.hint}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={option.value}
            aria-labelledby={`ar-option-${option.id}`}
            onClick={() => option.set(!option.value)}
            className={cn('flex h-8 w-14 shrink-0 items-center rounded-full p-0.5 transition-colors', option.value ? 'justify-end bg-brand' : 'justify-start bg-line-strong')}
          >
            <span className="size-7 rounded-full bg-white shadow-sm" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function StartButton({ primary, icon, onClick, children }: { primary?: boolean; icon?: React.ReactNode; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex min-h-13 items-center justify-center gap-2 rounded-full px-5 text-base font-semibold',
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
          <p className="text-sm font-semibold">{title}</p>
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
          <p className="text-sm font-semibold">{denied ? 'Accès à la caméra refusé' : 'Caméra indisponible'}</p>
          <p className="mt-0.5 text-xs text-ink-soft">
            {denied
              ? 'Autorisez la caméra pour ce site dans les réglages du navigateur (icône à gauche de l’adresse), puis réessayez.'
              : secure
                ? 'Aucune caméra n’a été trouvée, ou elle est utilisée par une autre application.'
                : 'La caméra n’est accessible qu’en HTTPS. Ouvrez le site avec une adresse en https://.'}
            {' '}L’aperçu sans caméra reste utilisable.
          </p>
          <button type="button" onClick={onRetry} className="mt-2 min-h-10 rounded-full bg-brand px-4 text-xs font-semibold text-white">
            Réessayer
          </button>
        </div>
      </div>
    </div>
  );
}
