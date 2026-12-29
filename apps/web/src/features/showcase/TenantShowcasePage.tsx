import { useEffect, useState } from 'react';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import type { Tenant } from '@/lib/tenant';
import { fetchHostSlug } from './api';
import { SHOWCASE_TEXT as T } from './messages';
import { PublicShowcasePage } from './PublicShowcasePage';

/**
 * Accueil servi sous l'adresse d'un atelier (EF-42) : son sous-domaine donne directement son
 * identifiant ; pour un domaine propre, l'API dit quel atelier il sert, s'il est en service.
 */
export function TenantShowcasePage({ tenant }: { tenant: Tenant }) {
  const [slug, setSlug] = useState<string | null | undefined>(tenant.kind === 'subdomain' ? tenant.slug : undefined);

  useEffect(() => {
    if (tenant.kind !== 'custom') return;
    let cancelled = false;
    fetchHostSlug(tenant.hostname).then(
      (found) => !cancelled && setSlug(found),
      () => !cancelled && setSlug(null),
    );
    return () => {
      cancelled = true;
    };
  }, [tenant]);

  if (slug) return <PublicShowcasePage slug={slug} />;
  return (
    <AccountScreen>
      {slug === undefined ? (
        <p role="status" className="pt-6 text-sm text-[var(--sf-muted)]">
          {T.loading}
        </p>
      ) : (
        <>
          <h1 className="sf-title pt-6 text-[2.375rem]">
            <span>{T.notFoundTitle[0]}</span>
            <span>{T.notFoundTitle[1]}</span>
          </h1>
          <p role="alert" className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">
            {T.notFoundDetail}
          </p>
        </>
      )}
    </AccountScreen>
  );
}
