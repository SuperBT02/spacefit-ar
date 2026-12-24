import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

interface QrCodeProps {
  value: string;
  /** Côté du code en pixels CSS. */
  size?: number;
  /** Description lue par les lecteurs d'écran. */
  label: string;
}

/** Au-delà, on baisse la correction d'erreur pour gagner de la capacité (liens de partage). */
const LONG_VALUE = 900;

/**
 * QR code vectoriel, généré dans le navigateur (aucun service externe). Une marge blanche
 * de 4 modules l'entoure : sans elle, certains téléphones ne le lisent pas. Si le contenu
 * dépasse la capacité d'un QR code, un message le dit à la place du code.
 */
export function QrCode({ value, size = 168, label }: QrCodeProps) {
  const code = useMemo(() => {
    try {
      const generator = qrcode(0, value.length > LONG_VALUE ? 'L' : 'M');
      generator.addData(value);
      generator.make();
      const modules = generator.getModuleCount();
      let d = '';
      for (let row = 0; row < modules; row += 1) {
        for (let column = 0; column < modules; column += 1) {
          if (generator.isDark(row, column)) d += `M${column} ${row}h1v1h-1z`;
        }
      }
      return { path: d, count: modules };
    } catch {
      return null;
    }
  }, [value]);

  if (!code) {
    return (
      <p role="status" style={{ width: size, height: size }} className="grid shrink-0 place-items-center rounded-xl bg-sunken p-3 text-center text-xs font-semibold text-ink-soft">
        Lien trop long pour un QR code : copiez-le.
      </p>
    );
  }

  const quiet = 4;
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`${-quiet} ${-quiet} ${code.count + quiet * 2} ${code.count + quiet * 2}`}
      shapeRendering="crispEdges"
      className="shrink-0 rounded-xl bg-white"
    >
      <path d={code.path} fill="#1b1d1c" />
    </svg>
  );
}
