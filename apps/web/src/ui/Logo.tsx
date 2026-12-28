interface LogoProps {
  /** Côté en pixels. */
  size?: number;
  className?: string;
}

/** Marque SpaceFit : un carré aux coins coupés, percé d'un carré. Suit la couleur du texte. */
export function Logo({ size = 28, className }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" className={className} aria-hidden>
      <path fillRule="evenodd" d="M9 3h22v22l-6 6H3V9zM12 12v10h10V12z" fill="currentColor" />
    </svg>
  );
}
