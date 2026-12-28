import { Check, Copy, PencilRuler, ScanLine, Share2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isShareable, packDocument, type SceneDocument } from '@spacefit/core/scene';
import { cn } from '@/lib/cn';
import { appUrl, isLocalOnlyOrigin } from '@/lib/download';
import { QrCode } from '@/ui';

interface ShareDialogProps {
  /** Création à partager ; `null` = fenêtre fermée. */
  doc: SceneDocument | null;
  onClose: () => void;
}

type Target = 'ar' | 'studio';

const TARGETS: ReadonlyArray<{ id: Target; label: string; hint: string; icon: typeof ScanLine }> = [
  { id: 'ar', label: 'Essayer en AR', hint: 'Le lien ouvre directement l’essai dans la pièce.', icon: ScanLine },
  { id: 'studio', label: 'Modifier', hint: 'Le lien ouvre une copie de la création dans le Studio.', icon: PencilRuler },
];

/**
 * Partage sans serveur ni compte : la création entière est encodée dans le lien. Celui qui
 * l'ouvre — sur un autre appareil, dans un autre navigateur — retrouve l'objet à l'identique.
 */
export function ShareDialog({ doc, onClose }: ShareDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<Target>('ar');
  const [copied, setCopied] = useState(false);
  const open = doc !== null;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  // Un meuble importé vit derrière un compte : aucun lien public ne peut le porter.
  const shareable = doc !== null && isShareable(doc);
  const url = useMemo(() => (doc && shareable ? appUrl(`/${target === 'ar' ? 'ar' : 'studio'}?doc=${packDocument(doc)}`) : ''), [doc, shareable, target]);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Presse-papiers refusé : l'adresse reste sélectionnable dans le champ ci-dessous.
    }
  };

  const share = () => {
    if (!doc) return;
    // Fermeture de la feuille de partage par l'utilisateur : rien à signaler.
    navigator.share({ title: `${doc.name} — SpaceFit AR`, url }).catch(() => undefined);
  };

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      aria-labelledby="share-title"
      className="m-auto w-[min(27rem,calc(100vw-2rem))] rounded-card border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-ink/40"
    >
      {doc && !shareable && (
        <div className="flex flex-col gap-3 p-5">
          <h2 id="share-title" className="text-lg leading-tight font-semibold tracking-tight">
            Partager la création
          </h2>
          <p className="text-sm text-pretty text-ink-soft">
            Cette création contient un fichier importé : elle ne se partage pas par lien public. Ajoutez-la à un projet client, votre client la verra depuis son accès.
          </p>
          <button type="button" onClick={onClose} className="min-h-11 self-end rounded-full bg-sunken px-5 text-sm font-semibold">
            Fermer
          </button>
        </div>
      )}
      {doc && shareable && (
        <div className="flex flex-col gap-4 p-5">
          <header className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand">
              <Share2 size={19} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="share-title" className="text-lg leading-tight font-semibold tracking-tight">
                Partager la création
              </h2>
              <p className="truncate text-xs text-muted">{doc.name}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Fermer" className="grid size-11 place-items-center rounded-full text-ink-soft hover:bg-sunken">
              <X size={20} aria-hidden />
            </button>
          </header>

          <div className="grid grid-cols-2 gap-1 rounded-full bg-sunken p-1" role="radiogroup" aria-label="Ce que le lien ouvre">
            {TARGETS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={target === item.id}
                onClick={() => setTarget(item.id)}
                className={cn(
                  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors',
                  target === item.id ? 'bg-surface text-ink shadow-sm' : 'text-ink-soft',
                )}
              >
                <item.icon size={15} aria-hidden />
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4">
            <QrCode value={url} size={148} label={`QR code du lien de partage de ${doc.name}`} />
            <div className="min-w-0 flex-1 text-xs text-ink-soft">
              <p className="text-pretty">{TARGETS.find((item) => item.id === target)?.hint}</p>
              <p className="mt-1.5 text-pretty">
                Toute la création est contenue dans le lien : rien n’est envoyé à un serveur, aucun compte n’est nécessaire.
              </p>
              {isLocalOnlyOrigin() && (
                <p className="mt-1.5 font-semibold text-accent">
                  Cette adresse (localhost) n’est joignable que depuis cet ordinateur : utilisez l’adresse réseau ou le site en ligne.
                </p>
              )}
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-[0.6875rem] font-semibold text-muted">Lien de partage · {url.length} caractères</span>
            <input
              readOnly
              value={url}
              onFocus={(event) => event.currentTarget.select()}
              className="h-11 w-full rounded-xl border border-line bg-sunken/50 px-3 text-xs text-ink-soft outline-none focus:border-brand"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-strong">
              {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              <span aria-live="polite">{copied ? 'Lien copié' : 'Copier le lien'}</span>
            </button>
            {canShare && (
              <button type="button" onClick={share} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border border-line-strong px-5 text-sm font-semibold hover:bg-sunken/60">
                <Share2 size={16} aria-hidden />
                Envoyer…
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
