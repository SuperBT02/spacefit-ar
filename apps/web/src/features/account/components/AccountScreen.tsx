import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Halos } from '@/ui';

type Layout = 'step' | 'split' | 'page';

interface AccountScreenProps {
  children: ReactNode;
  /**
   * Mise en page sur grand écran (sur téléphone, toujours une colonne) :
   * `step` : carte en verre centrée, le bouton juste sous les champs ;
   * `split` : deux colonnes, la présentation à gauche et le formulaire à droite ;
   * `page` : pleine largeur, pour une liste.
   */
  layout?: Layout;
  className?: string;
  /** Variables de la marque d'un atelier, pour l'espace de son client invité. */
  style?: CSSProperties;
}

const MAIN: Record<Layout, string> = {
  step: 'max-w-md lg:sf-step-card lg:min-h-0 lg:max-w-lg lg:gap-5 lg:rounded-[2.5rem] lg:p-9',
  split: 'max-w-md lg:max-w-7xl lg:flex-row lg:items-center lg:gap-14 lg:px-10 lg:py-8',
  page: 'max-w-md md:max-w-3xl lg:max-w-7xl lg:px-10',
};

/** Cadre commun des écrans de compte : fond flou animé, colonne mobile, mise en page large. */
export function AccountScreen({ children, layout = 'step', className, style }: AccountScreenProps) {
  return (
    <div className={cn('sf-scene', layout === 'step' && 'lg:grid lg:place-items-center lg:p-10')} {...(style ? { style } : {})}>
      <Halos />
      <main className={cn('mx-auto flex min-h-dvh w-full flex-col gap-4 px-5 pb-6 pt-5', MAIN[layout], className)}>{children}</main>
    </div>
  );
}
