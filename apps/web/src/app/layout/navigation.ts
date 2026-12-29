import type { AccessLevel } from '@/stores/accessStore';
import { Boxes, Images, LayoutGrid, PencilRuler, ScanLine, SlidersHorizontal, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** `true` : actif uniquement sur l'URL exacte (sinon aussi sur les sous-routes). */
  end?: boolean;
  /** `true` : absent de la barre du téléphone, où la place manque (le catalogue y mène). */
  wideOnly?: boolean;
  /** Accès minimal pour voir cette entrée. Absent : tout le monde. Dans la démo, tout le monde a tout. */
  need?: AccessLevel;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Catalogue', icon: LayoutGrid, end: true },
  { to: '/sur-mesure', label: 'Sur mesure', icon: SlidersHorizontal, wideOnly: true, need: 'member' },
  { to: '/studio', label: 'Studio', icon: PencilRuler, need: 'member' },
  { to: '/ar', label: 'Essayer', icon: ScanLine, need: 'guest' },
  { to: '/creations', label: 'Créations', icon: Boxes, need: 'member' },
  { to: '/galerie', label: 'Galerie', icon: Images, need: 'member' },
];
