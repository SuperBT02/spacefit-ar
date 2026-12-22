import { Check, Copy, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { QrCode } from '@/ui';

interface PhoneHandoffProps {
  /** Route interne de l'essai AR, ex. `/ar?produit=…&finition=…`. */
  arPath: string;
  productName: string;
}

/** Adresse complète de l'essai, valable sur GitHub Pages (`base` + routage par hash). */
function buildArUrl(arPath: string): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}#${arPath}`;
}

const isLocalOnly = (): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

/**
 * « Continuer sur mon téléphone » : sur ordinateur, un QR code ouvre l'essai AR du meuble
 * affiché, dans la finition choisie, directement sur le smartphone — là où la caméra et
 * l'AR existent.
 */
export function PhoneHandoff({ arPath, productName }: PhoneHandoffProps) {
  const url = buildArUrl(arPath);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Presse-papiers refusé : l'adresse reste lisible et sélectionnable ci-dessous.
    }
  };

  return (
    <section aria-labelledby="handoff-title" className="flex items-center gap-4 rounded-card border border-line bg-surface p-4">
      <QrCode value={url} size={132} label={`QR code pour essayer ${productName} en réalité augmentée sur un téléphone`} />
      <div className="min-w-0 flex-1">
        <h2 id="handoff-title" className="flex items-center gap-2 text-sm font-extrabold">
          <Smartphone size={16} className="text-brand" aria-hidden />
          Continuer sur mon téléphone
        </h2>
        <p className="mt-1 text-xs text-ink-soft text-pretty">
          Scannez ce code avec l’appareil photo du téléphone : l’essai s’ouvre sur ce meuble, dans la finition choisie.
        </p>
        {isLocalOnly() && (
          <p className="mt-1.5 text-xs font-semibold text-accent">
            Cette adresse (localhost) n’est joignable que depuis cet ordinateur. Lancez <code>npm run dev:host</code> et
            ouvrez l’adresse réseau, ou utilisez le site en ligne.
          </p>
        )}
        <button
          type="button"
          onClick={copy}
          className="mt-2.5 inline-flex min-h-10 items-center gap-2 rounded-full border border-line-strong px-3.5 text-xs font-bold hover:bg-sunken/60"
        >
          {copied ? <Check size={14} className="text-brand" aria-hidden /> : <Copy size={14} aria-hidden />}
          {copied ? 'Lien copié' : 'Copier le lien'}
        </button>
      </div>
    </section>
  );
}
