import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

interface QrCodeProps {
  value: string;
  /** Côté du code en pixels CSS. */
  size?: number;
  /** Description lue par les lecteurs d'écran. */
  label: string;
}

/**
 * QR code vectoriel, généré dans le navigateur (aucun service externe). Une marge blanche
 * de 4 modules l'entoure : sans elle, certains téléphones ne le lisent pas.
 */
export function QrCode({ value, size = 168, label }: QrCodeProps) {
  const { path, count } = useMemo(() => {
    const code = qrcode(0, 'M');
    code.addData(value);
    code.make();
    const modules = code.getModuleCount();
    let d = '';
    for (let row = 0; row < modules; row += 1) {
      for (let column = 0; column < modules; column += 1) {
        if (code.isDark(row, column)) d += `M${column} ${row}h1v1h-1z`;
      }
    }
    return { path: d, count: modules };
  }, [value]);

  const quiet = 4;
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`${-quiet} ${-quiet} ${count + quiet * 2} ${count + quiet * 2}`}
      shapeRendering="crispEdges"
      className="rounded-xl bg-white"
    >
      <path d={path} fill="#1b1d1c" />
    </svg>
  );
}
