-- Phase SaaS 4, étape 5 : adresse de l'atelier (EF-42). Le sous-domaine vient de l'identifiant
-- de l'atelier (`slug`) et fonctionne toujours. Un domaine propre s'y AJOUTE : tant qu'il
-- n'est pas en service, et même s'il ne l'est jamais, rien ne change pour le sous-domaine.
--
-- Pendant la phase de test, c'est l'administrateur qui ouvre le droit à un domaine propre,
-- puis qui le met en service une fois le DNS vérifié et le certificat prêt. Un propriétaire
-- ne peut pas déclarer lui-même son domaine « en service » : il ne fait que le demander.

create type public.domain_status as enum ('pending', 'active');

alter table public.organizations
  add column custom_domain_allowed boolean not null default false;

create table public.org_domains (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  -- Nom d'hôte complet, en minuscules : `meubles.exemple.tn`. Un nom ne sert qu'un atelier.
  hostname text not null unique check (
    hostname = lower(hostname) and char_length(hostname) between 4 and 253
    and hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'),
  status public.domain_status not null default 'pending',
  requested_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  activated_at timestamptz
);

create function private.domain_json(target_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', o.slug, 'allowed', o.custom_domain_allowed,
    'domain', (select jsonb_build_object('hostname', d.hostname, 'status', d.status, 'requestedAt', d.created_at, 'activatedAt', d.activated_at)
               from public.org_domains d where d.org_id = o.id))
  from public.organizations o where o.id = target_org;
$$;

/** Adresse de l'atelier, pour ses membres : son sous-domaine, et son domaine propre s'il en a demandé un. */
create function public.workshop_domain(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return private.domain_json(target_org);
end $$;

/**
 * Le propriétaire demande un domaine propre, ou le retire (`new_hostname` vide). Changer de
 * nom remet la demande en attente. Refusé tant que l'administrateur n'a pas ouvert ce droit.
 */
create function public.request_domain(target_org uuid, new_hostname text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  host text := nullif(lower(btrim(coalesce(new_hostname, ''))), '');
begin
  if not private.is_org_owner(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  if host is null then
    delete from public.org_domains d where d.org_id = target_org;
    return private.domain_json(target_org);
  end if;
  if not (select o.custom_domain_allowed from public.organizations o where o.id = target_org) then
    raise exception 'custom domain is not enabled for this workshop' using errcode = 'SF013';
  end if;
  insert into public.org_domains (org_id, hostname, requested_by) values (target_org, host, (select auth.uid()))
  on conflict (org_id) do update
    set hostname = excluded.hostname,
        status = case when public.org_domains.hostname = excluded.hostname then public.org_domains.status else 'pending' end,
        activated_at = case when public.org_domains.hostname = excluded.hostname then public.org_domains.activated_at end,
        requested_by = excluded.requested_by;
  return private.domain_json(target_org);
end $$;

/** L'administrateur ouvre ou ferme le droit à un domaine propre. Le fermer retire le domaine du service. */
create function public.admin_set_domain_allowed(target_org uuid, allowed boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.organizations set custom_domain_allowed = allowed where id = target_org;
  if not found then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  if not allowed then
    update public.org_domains set status = 'pending', activated_at = null where org_id = target_org;
  end if;
  perform private.audit('account', target_org, case when allowed then 'Domaine propre autorisé.' else 'Domaine propre retiré.' end);
  return private.domain_json(target_org);
end $$;

/** L'administrateur met le domaine demandé en service, ou l'en retire. */
create function public.admin_set_domain_status(target_org uuid, new_status public.domain_status)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.org_domains;
begin
  perform private.require_admin();
  update public.org_domains
    set status = new_status, activated_at = case when new_status = 'active' then now() end
    where org_id = target_org returning * into d;
  if d.org_id is null then
    raise exception 'no domain requested' using errcode = 'SF404';
  end if;
  perform private.audit('account', target_org, case new_status when 'active' then 'Domaine mis en service : ' else 'Domaine retiré du service : ' end || d.hostname);
  return private.domain_json(target_org);
end $$;

create function public.admin_domain(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return private.domain_json(target_org);
end $$;

/** Atelier servi sous un nom d'hôte : seulement un domaine EN SERVICE d'un atelier actif. */
create function public.public_showcase_host(host text)
returns text language sql stable security definer set search_path = '' as $$
  select o.slug from public.org_domains d join public.organizations o on o.id = d.org_id
  where d.hostname = lower(btrim(host)) and d.status = 'active' and o.status = 'active' and o.custom_domain_allowed;
$$;

alter table public.org_domains enable row level security;
revoke all on public.org_domains from anon, authenticated;

revoke all on function
  private.domain_json(uuid), public.workshop_domain(uuid), public.request_domain(uuid, text),
  public.admin_set_domain_allowed(uuid, boolean), public.admin_set_domain_status(uuid, public.domain_status),
  public.admin_domain(uuid), public.public_showcase_host(text)
  from public, anon, authenticated;
grant execute on function
  public.workshop_domain(uuid), public.request_domain(uuid, text),
  public.admin_set_domain_allowed(uuid, boolean), public.admin_set_domain_status(uuid, public.domain_status), public.admin_domain(uuid)
  to authenticated;
grant execute on function public.public_showcase_host(text) to anon, authenticated;
