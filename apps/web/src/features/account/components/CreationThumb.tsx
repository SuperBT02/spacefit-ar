import { useEffect, useState } from 'react';

interface CreationThumbProps {
  blob: Blob | null;
  className?: string;
}

/** Vignette d'une création (image enregistrée avec elle). Vide si le rendu avait échoué. */
export function CreationThumb({ blob, className }: CreationThumbProps) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) return;
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [blob]);

  return url ? <img src={url} alt="" className={className} /> : <span aria-hidden className={className} />;
}
