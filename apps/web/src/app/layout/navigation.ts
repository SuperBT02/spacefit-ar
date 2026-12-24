import { Boxes, Images, LayoutGrid, PencilRuler, ScanLine, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** `true` : actif uniquement sur l'URL exacte (sinon aussi sur les sous-routes). */
  end?: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Catalogue', icon: LayoutGrid, end: true },
  { to: '/studio', label: 'Studio', icon: PencilRuler },
  { to: '/ar', label: 'Essayer', icon: ScanLine },
  { to: '/creations', label: 'Créations', icon: Boxes },
  { to: '/galerie', label: 'Galerie', icon: Images },
];
