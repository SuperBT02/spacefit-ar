import { Boxes, Images, LayoutGrid, PencilRuler, ScanLine, SlidersHorizontal, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** `true` : actif uniquement sur l'URL exacte (sinon aussi sur les sous-routes). */
  end?: boolean;
  /** `true` : absent de la barre du téléphone, où la place manque (le catalogue y mène). */
  wideOnly?: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Catalogue', icon: LayoutGrid, end: true },
  { to: '/sur-mesure', label: 'Sur mesure', icon: SlidersHorizontal, wideOnly: true },
  { to: '/studio', label: 'Studio', icon: PencilRuler },
  { to: '/ar', label: 'Essayer', icon: ScanLine },
  { to: '/creations', label: 'Créations', icon: Boxes },
  { to: '/galerie', label: 'Galerie', icon: Images },
];
