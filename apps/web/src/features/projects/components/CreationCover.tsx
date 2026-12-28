import { useEffect, useState } from 'react';
import { CreationThumb } from '@/features/account/components/CreationThumb';
import { getCreation } from '@/lib/persistence/creations';

interface CreationCoverProps {
  creationId: string | null;
  className?: string;
}

/** Vignette d'une création de l'atelier, lue sur l'appareil (elle n'est pas synchronisée). */
export function CreationCover({ creationId, className }: CreationCoverProps) {
  const [blob, setBlob] = useState<Blob | null>(null);

  useEffect(() => {
    if (!creationId) return;
    let cancelled = false;
    getCreation(creationId).then(
      (stored) => !cancelled && setBlob(stored?.thumbnail ?? null),
      () => undefined,
    );
    return () => {
      cancelled = true;
      setBlob(null);
    };
  }, [creationId]);

  return <CreationThumb blob={blob} {...(className === undefined ? {} : { className })} />;
}
