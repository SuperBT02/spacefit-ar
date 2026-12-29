import type { Brand } from '@spacefit/contracts';
import { initials } from '@/features/projects/format';
import { logoUrl } from '../brand';

interface WorkshopMarkProps {
  workshop: string;
  slug: string;
  brand: Brand | null;
}

/** Pastille de l'atelier : son logo, ou ses initiales sur sa couleur principale. */
export function WorkshopMark({ workshop, slug, brand }: WorkshopMarkProps) {
  const logo = logoUrl(slug, brand);
  return logo ? (
    <img src={logo} alt="" className="size-11.5 shrink-0 rounded-2xl bg-white object-contain" />
  ) : (
    <span aria-hidden className="sf-brand-solid grid size-11.5 shrink-0 place-items-center rounded-2xl text-[0.8125rem] font-semibold">
      {initials(workshop)}
    </span>
  );
}
