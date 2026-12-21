import type { Category, CategoryId, Manufacturer, ManufacturerId } from './types';

export const MANUFACTURERS: Record<ManufacturerId, Manufacturer> = {
  nordhem: {
    id: 'nordhem',
    name: 'Nordhem',
    origin: 'Aarhus, Danemark',
    tagline: 'Assises scandinaves aux volumes généreux.',
  },
  'atelier-brume': {
    id: 'atelier-brume',
    name: 'Atelier Brume',
    origin: 'Lyon, France',
    tagline: 'Pièces de salon en pierre, bois et acier.',
  },
  'linea-systeme': {
    id: 'linea-systeme',
    name: 'Linéa Système',
    origin: 'Milan, Italie',
    tagline: 'Rangements modulaires et mobilier de travail.',
  },
  'maison-severin': {
    id: 'maison-severin',
    name: 'Maison Séverin',
    origin: 'Nantes, France',
    tagline: 'Ébénisterie contemporaine pour la chambre et le séjour.',
  },
  'cucina-forma': {
    id: 'cucina-forma',
    name: 'Cucina Forma',
    origin: 'Vérone, Italie',
    tagline: 'Cuisines monolithiques sur plan.',
  },
};

export const MANUFACTURER_LIST: readonly Manufacturer[] = Object.values(MANUFACTURERS);

export const CATEGORIES: readonly Category[] = [
  { id: 'assises', label: 'Assises' },
  { id: 'tables', label: 'Tables' },
  { id: 'rangements', label: 'Rangements' },
  { id: 'bureau', label: 'Bureau' },
  { id: 'cuisine', label: 'Cuisine' },
  { id: 'multimedia', label: 'Multimédia' },
];

export const CATEGORY_LABELS: Record<CategoryId, string> = Object.fromEntries(
  CATEGORIES.map((category) => [category.id, category.label]),
) as Record<CategoryId, string>;
