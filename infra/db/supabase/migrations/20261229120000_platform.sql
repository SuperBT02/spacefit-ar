-- Phase SaaS 4, étapes 1 et 2 : plateforme en phase de test (EF-44, EF-34).
--
-- Décisions de Rayen du 29/12/2026 :
--   * aucune inscription libre : un atelier n'existe que s'il est créé par l'administrateur
--     de la plateforme, qui l'active, règle ses limites et peut le suspendre ;
--   * l'administrateur entre avec deux preuves (code e-mail, puis application
--     d'authentification) : chaque fonction `admin_*` le vérifie ici, dans la base ;
--   * l'espace admin ne montre que des compteurs. Ouvrir le contenu d'un atelier exige un
--     motif, dure 30 minutes, se fait en lecture seule et s'inscrit au journal (EF-44) ;
--   * le journal ne se modifie ni ne s'efface.
--
-- Principes inchangés : RLS en refus par défaut, aucun droit de table pour `anon`, aucune
-- clé de service dans l'API. Les fonctions de ce fichier sont `security definer` et
-- commencent par vérifier qui les appelle.

create type public.org_status as enum ('pending', 'active', 'suspended');
create type public.activity_kind as enum (
  'sign_in', 'ar_open', 'showcase_view', 'quote_request', 'email_sent', 'download_bytes'
);

/* ── Organisations : état et limites réglées à la main ───────────────────────────────── */

alter table public.organizations
  add column status public.org_status not null default 'active',
  add column conversion_limit integer not null default 50 check (conversion_limit between 0 and 100000),
  add column storage_limit_bytes bigint not null default 10737418240 check (storage_limit_bytes between 0 and 1099511627776),
  add column showcase_limit integer not null default 10 check (showcase_limit between 0 and 10000),
  add column project_limit integer not null default 30 check (project_limit between 0 and 100000),
  add column created_by uuid references auth.users (id) on delete set null;

-- Invitation d'un propriétaire ou d'un membre par son adresse. L'adhésion naît à sa
-- première connexion (`my_organizations`), une fois l'adresse confirmée.
create table public.organization_invites (
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  role public.org_role not null default 'owner',
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (org_id, email)
);
create index organization_invites_email_idx on public.organization_invites (email);

-- Adresses autorisées à créer un compte sans invitation : celle de l'administrateur, posée à
-- la main avant sa première connexion. Schéma privé : invisible de l'API.
create table private.signup_allowlist (
  email text primary key check (email = lower(email)),
  note text not null default '',
  created_at timestamptz not null default now()
);

/* ── Adhésion : un atelier en attente ou suspendu ne donne plus aucun droit ──────────── */

create or replace function private.is_org_member(target_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    join public.organizations o on o.id = m.org_id
    where m.org_id = target_org and m.user_id = (select auth.uid()) and o.status = 'active'
  );
$$;

create or replace function private.is_org_owner(target_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    join public.organizations o on o.id = m.org_id
    where m.org_id = target_org and m.user_id = (select auth.uid()) and m.role = 'owner' and o.status = 'active'
  );
$$;

-- Le client invité perd lui aussi l'accès quand l'atelier est suspendu.
create or replace function private.guest_access(target_project uuid)
returns public.project_guests language sql stable security definer set search_path = '' as $$
  select g.* from public.project_guests g
  join auth.users u on lower(u.email) = g.email
  join public.organizations o on o.id = g.org_id
  where g.project_id = target_project
    and u.id = (select auth.uid()) and u.email_confirmed_at is not null
    and g.revoked_at is null and g.expires_at > now() and o.status = 'active';
$$;

/* ── Administrateur de la plateforme ─────────────────────────────────────────────────── */

-- Deuxième preuve de la session : `aal2`, obtenue par un code d'application d'authentification
-- (`totp`) saisi il y a moins d'une heure. Passé ce délai, le code est redemandé.
create function private.has_fresh_second_factor()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
     and exists (
       select 1 from jsonb_array_elements(coalesce((select auth.jwt()) -> 'amr', '[]'::jsonb)) method
       where method ->> 'method' = 'totp'
         and to_timestamp((method ->> 'timestamp')::double precision) > now() - interval '1 hour');
$$;

-- Vrai seulement pour un compte inscrit dans `platform_admins` ET dont la session porte une
-- deuxième preuve récente. La table ne s'écrit que par SQL, à la main.
create function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid()))
     and private.has_fresh_second_factor();
$$;

create function private.require_admin()
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'not found' using errcode = 'SF404';
  end if;
  return (select auth.uid());
end $$;

/** Où en est l'appelant : `none`, `needs_second_factor` (inscrit, une seule preuve) ou `ok`. */
create function public.admin_status()
returns text language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid())) then 'none'
    when private.has_fresh_second_factor() then 'ok'
    else 'needs_second_factor'
  end;
$$;

/* ── Journal de l'administrateur : ajout seul ────────────────────────────────────────── */

create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin_id uuid references auth.users (id) on delete set null,
  -- `sign_in`, `account`, `limits`, `content_access`.
  kind text not null check (kind in ('sign_in', 'account', 'limits', 'content_access')),
  org_id uuid references public.organizations (id) on delete set null,
  detail text not null check (char_length(detail) between 1 and 400),
  reason text not null default '' check (char_length(reason) <= 300)
);
create index admin_audit_log_at_idx on public.admin_audit_log (at desc);
create index admin_audit_log_org_idx on public.admin_audit_log (org_id, at desc);

create function private.forbid_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% rows are append-only', tg_table_name using errcode = '23514';
end $$;
create trigger admin_audit_log_append_only before update or delete on public.admin_audit_log
for each row execute function private.forbid_change();
create trigger admin_audit_log_no_truncate before truncate on public.admin_audit_log
for each statement execute function private.forbid_change();

create function private.audit(log_kind text, target_org uuid, log_detail text, log_reason text default '')
returns void language sql security definer set search_path = '' as $$
  insert into public.admin_audit_log (admin_id, kind, org_id, detail, reason)
  values ((select auth.uid()), log_kind, target_org, left(log_detail, 400), left(coalesce(log_reason, ''), 300));
$$;

-- Accès temporaire au contenu d'un atelier : 30 minutes, lecture seule, motif obligatoire.
create table public.admin_content_grants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  admin_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 5 and 300),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index admin_content_grants_idx on public.admin_content_grants (org_id, admin_id, expires_at desc);

/* ── Compteurs d'activité par jour ───────────────────────────────────────────────────── */

-- Ce que les tables métier ne disent pas : connexions, ouvertures de l'AR, vues de la
-- vitrine, demandes de devis, e-mails, volume téléchargé. L'historique commence avec cette
-- migration. `user_id` vaut l'identifiant nul pour un visiteur sans compte.
create table public.activity_daily (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000000',
  day date not null,
  kind public.activity_kind not null,
  quantity numeric(14, 0) not null default 0 check (quantity >= 0),
  primary key (org_id, user_id, day, kind)
);
create index activity_daily_day_idx on public.activity_daily (day, kind);

create function private.bump_activity(target_org uuid, target_user uuid, what public.activity_kind, amount numeric default 1)
returns void language sql security definer set search_path = '' as $$
  insert into public.activity_daily (org_id, user_id, day, kind, quantity)
  values (target_org, coalesce(target_user, '00000000-0000-0000-0000-000000000000'), (now() at time zone 'utc')::date, what, greatest(amount, 0))
  on conflict (org_id, user_id, day, kind) do update set quantity = public.activity_daily.quantity + excluded.quantity;
$$;

/**
 * Activité déclarée par un membre pour son propre atelier. Les vues de vitrine et les
 * demandes de devis sont comptées par leurs propres fonctions, pas d'ici.
 */
create function public.record_activity(target_org uuid, what public.activity_kind, amount numeric default 1)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  if what not in ('sign_in', 'ar_open', 'email_sent', 'download_bytes') or amount is null or amount <= 0 or amount > 1099511627776 then
    raise exception 'invalid activity' using errcode = 'SF400';
  end if;
  perform private.bump_activity(target_org, (select auth.uid()), what, amount);
end $$;

/* ── Inscription fermée ──────────────────────────────────────────────────────────────── */

-- Seul point d'entrée restant pour créer une organisation : `admin_create_organization`.
revoke execute on function public.create_organization(text, text) from authenticated;

/**
 * Crochet « avant la création d'un utilisateur » de Supabase Auth : un compte ne naît que
 * pour une adresse connue. Propriétaire ou membre invité par l'administrateur, client invité
 * à un projet, ou adresse posée à la main dans `private.signup_allowlist`.
 */
create function public.hook_before_user_created(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  address text := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
begin
  if address <> '' and (
       exists (select 1 from public.organization_invites i where i.email = address)
    or exists (select 1 from public.project_guests g where g.email = address and g.revoked_at is null and g.expires_at > now())
    or exists (select 1 from private.signup_allowlist a where a.email = address)
  ) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'signup_closed'));
end $$;

/**
 * Ateliers de l'appelant, quel que soit leur état, après avoir rattaché les invitations qui
 * attendaient son adresse confirmée.
 */
create function public.my_organizations()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  address text;
begin
  if caller is null then
    return '[]'::jsonb;
  end if;
  select lower(u.email) into address from auth.users u where u.id = caller and u.email_confirmed_at is not null;
  if address is not null then
    insert into public.memberships (org_id, user_id, role)
      select i.org_id, caller, i.role from public.organization_invites i where i.email = address and i.accepted_at is null
      on conflict (org_id, user_id) do nothing;
    update public.organization_invites i set accepted_at = now() where i.email = address and i.accepted_at is null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'role', m.role, 'status', o.status) order by m.created_at)
    from public.memberships m join public.organizations o on o.id = m.org_id
    where m.user_id = caller), '[]'::jsonb);
end $$;

/* ── Limites par atelier ─────────────────────────────────────────────────────────────── */

create or replace function public.asset_usage(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return jsonb_build_object(
    'limit', (select o.conversion_limit from public.organizations o where o.id = target_org),
    'used', (select coalesce(sum(u.quantity), 0) from public.usage_entries u
             where u.org_id = target_org and u.kind = 'conversion' and u.state in ('reserved', 'confirmed')
               and u.created_at >= date_trunc('month', now())));
end $$;

create or replace function public.create_asset(target_org uuid, file_name text, file_format public.asset_format, file_size bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid := gen_random_uuid();
  created public.assets;
begin
  if not private.is_org_member(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  if (select count(*) from public.assets a where a.org_id = target_org) >= private.max_assets_per_org() then
    raise exception 'asset limit reached' using errcode = 'SF010';
  end if;
  -- Stockage réglé par l'administrateur : les originaux déjà déclarés plus celui-ci.
  if (select coalesce(sum(a.size_bytes), 0) from public.assets a where a.org_id = target_org) + file_size
     > (select o.storage_limit_bytes from public.organizations o where o.id = target_org) then
    raise exception 'storage limit reached' using errcode = 'SF010';
  end if;
  insert into public.assets (id, org_id, name, format, size_bytes, original_key, created_by)
  values (new_id, target_org, btrim(file_name), file_format, file_size,
          'org/' || target_org || '/assets/' || new_id || '/original.' || file_format, (select auth.uid()))
  returning * into created;
  return private.asset_json(created);
end $$;

create or replace function public.confirm_asset(
  target_asset uuid, scale numeric, front_side public.asset_front, kind text,
  width public.length_m, depth public.length_m, height public.length_m, idem text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.assets := private.member_asset(target_asset);
  job jsonb;
begin
  if exists (select 1 from public.jobs j where j.org_id = a.org_id and j.idempotency_key = idem) then
    return jsonb_build_object('asset', private.asset_json(a), 'job', null);
  end if;
  if a.analysis is null or a.status not in ('needs_confirmation', 'rejected', 'failed') then
    raise exception 'asset is not awaiting confirmation' using errcode = 'SF003';
  end if;
  perform private.expire_jobs(a.org_id);
  -- Verrou sur l'organisation : deux confirmations simultanées ne dépassent pas la limite.
  perform 1 from public.organizations o where o.id = a.org_id for update;
  if (select coalesce(sum(u.quantity), 0) from public.usage_entries u
      where u.org_id = a.org_id and u.kind = 'conversion' and u.state in ('reserved', 'confirmed')
        and u.created_at >= date_trunc('month', now()))
     >= (select o.conversion_limit from public.organizations o where o.id = a.org_id) then
    raise exception 'conversion quota reached' using errcode = 'SF011';
  end if;
  job := private.new_job(a, 'cad_conversion', idem, interval '20 minutes');
  insert into public.usage_entries (org_id, kind, job_id) values (a.org_id, 'conversion', (job ->> 'id')::uuid);
  delete from public.asset_derivatives d where d.asset_id = a.id and d.kind <> 'preview';
  update public.assets
    set status = 'converting', unit_scale = scale, front = front_side, furniture_kind = coalesce(btrim(kind), ''),
        width_m = width, depth_m = depth, height_m = height, report = null, rejection = null, editability = null,
        updated_at = now()
    where id = a.id returning * into a;
  return jsonb_build_object('asset', private.asset_json(a), 'job', job);
end $$;

-- Projets actifs : tout projet qui n'est pas encore en fabrication.
create function private.projects_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.projects p where p.org_id = new.org_id and p.status <> 'in_production')
     >= (select o.project_limit from public.organizations o where o.id = new.org_id) then
    raise exception 'project limit reached' using errcode = 'SF010';
  end if;
  return new;
end $$;
create trigger projects_before_insert before insert on public.projects
for each row execute function private.projects_before_insert();

/* ── Fonctions de l'administrateur ───────────────────────────────────────────────────── */

create function private.org_admin_json(o public.organizations)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'name', o.name, 'slug', o.slug, 'status', o.status, 'createdAt', o.created_at,
    'limits', jsonb_build_object('conversions', o.conversion_limit, 'storageBytes', o.storage_limit_bytes,
                                 'showcase', o.showcase_limit, 'projects', o.project_limit),
    'ownerEmail', coalesce(
      (select u.email from public.memberships m join auth.users u on u.id = m.user_id
       where m.org_id = o.id and m.role = 'owner' order by m.created_at limit 1),
      (select i.email from public.organization_invites i where i.org_id = o.id and i.role = 'owner' order by i.created_at limit 1)),
    'users', (select count(*) from public.memberships m where m.org_id = o.id)
           + (select count(*) from public.organization_invites i where i.org_id = o.id and i.accepted_at is null));
$$;

/** Une ligne par connexion réussie à l'espace admin. */
create function public.admin_record_sign_in()
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  perform private.audit('sign_in', null, 'Connexion de l’administrateur, deux preuves validées.');
end $$;

create function public.admin_organizations()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return coalesce((select jsonb_agg(private.org_admin_json(o) order by o.created_at desc) from public.organizations o), '[]'::jsonb);
end $$;

/**
 * Crée un atelier et invite son propriétaire. `activate` à faux : l'atelier reste en attente,
 * son propriétaire peut se connecter mais ne peut rien y faire.
 */
create function public.admin_create_organization(
  org_name text, org_slug text, owner_email text, activate boolean,
  conversions integer, storage_bytes bigint, showcase integer, projects integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  admin uuid := private.require_admin();
  address text := lower(btrim(owner_email));
  created public.organizations;
begin
  insert into public.organizations (name, slug, status, conversion_limit, storage_limit_bytes, showcase_limit, project_limit, created_by)
  values (btrim(org_name), org_slug, case when activate then 'active' else 'pending' end::public.org_status,
          conversions, storage_bytes, showcase, projects, admin)
  returning * into created;
  insert into public.organization_invites (org_id, email, role, invited_by) values (created.id, address, 'owner', admin);
  perform private.audit('account', created.id,
    case when activate then 'Atelier créé et activé, propriétaire invité : ' else 'Atelier créé, en attente d’activation, propriétaire : ' end || address);
  return private.org_admin_json(created);
end $$;

/** Active, suspend ou réactive un atelier. Suspendre exige un motif. Rien n'est supprimé. */
create function public.admin_set_status(target_org uuid, new_status public.org_status, why text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.organizations;
begin
  perform private.require_admin();
  if new_status = 'pending' then
    raise exception 'invalid status' using errcode = 'SF400';
  end if;
  if new_status = 'suspended' and char_length(btrim(coalesce(why, ''))) < 5 then
    raise exception 'a reason is required' using errcode = 'SF400';
  end if;
  update public.organizations set status = new_status where id = target_org returning * into o;
  if o.id is null then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  perform private.audit('account', o.id, case new_status when 'active' then 'Atelier activé.' else 'Atelier suspendu.' end, why);
  return private.org_admin_json(o);
end $$;

create function public.admin_set_limits(target_org uuid, conversions integer, storage_bytes bigint, showcase integer, projects integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  before public.organizations;
  o public.organizations;
begin
  perform private.require_admin();
  select * into before from public.organizations where id = target_org for update;
  if before.id is null then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  update public.organizations
    set conversion_limit = conversions, storage_limit_bytes = storage_bytes, showcase_limit = showcase, project_limit = projects
    where id = target_org returning * into o;
  perform private.audit('limits', o.id, format(
    'Conversions par mois : %s → %s. Stockage, octets : %s → %s. Meubles publiés : %s → %s. Projets actifs : %s → %s.',
    before.conversion_limit, o.conversion_limit, before.storage_limit_bytes, o.storage_limit_bytes,
    before.showcase_limit, o.showcase_limit, before.project_limit, o.project_limit));
  return private.org_admin_json(o);
end $$;

/** Ajoute une invitation (propriétaire ou membre) à un atelier existant. */
create function public.admin_invite(target_org uuid, invite_email text, invite_role public.org_role)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  admin uuid := private.require_admin();
  address text := lower(btrim(invite_email));
  o public.organizations;
begin
  select * into o from public.organizations where id = target_org;
  if o.id is null then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  insert into public.organization_invites (org_id, email, role, invited_by) values (o.id, address, invite_role, admin)
    on conflict (org_id, email) do update set role = excluded.role;
  perform private.audit('account', o.id, 'Invitation envoyée à ' || address || '.');
  return private.org_admin_json(o);
end $$;

-- Consommation d'une période, par atelier ou par utilisateur. Bornes : [from_day, to_day].
create function private.usage_rows(from_day date, to_day date, per_user boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  with bounds as (select from_day::timestamptz as start_at, (to_day + 1)::timestamptz as end_at),
  conv as (
    select j.org_id, j.created_by as user_id,
           count(*) filter (where u.state = 'confirmed') as conversions,
           coalesce(sum(extract(epoch from (j.finished_at - j.created_at))) filter (where j.finished_at is not null), 0) as compute_seconds,
           count(*) filter (where j.status in ('failed', 'expired')) as failed
    from public.jobs j left join public.usage_entries u on u.job_id = j.id, bounds b
    where j.kind = 'cad_conversion' and j.created_at >= b.start_at and j.created_at < b.end_at
    group by 1, 2),
  sto as (
    select a.org_id, a.created_by as user_id, sum(a.size_bytes) as storage_bytes
    from public.assets a group by 1, 2),
  proj as (
    select p.org_id, p.created_by as user_id, count(*) as projects
    from public.projects p, bounds b where p.created_at >= b.start_at and p.created_at < b.end_at group by 1, 2),
  act as (
    select d.org_id, nullif(d.user_id, '00000000-0000-0000-0000-000000000000') as user_id,
           sum(d.quantity) filter (where d.kind = 'sign_in') as sign_ins,
           sum(d.quantity) filter (where d.kind = 'ar_open') as ar_opens,
           sum(d.quantity) filter (where d.kind = 'showcase_view') as showcase_views,
           sum(d.quantity) filter (where d.kind = 'quote_request') as quote_requests
    from public.activity_daily d where d.day between from_day and to_day group by 1, 2),
  keys as (
    select org_id, user_id from conv union select org_id, user_id from sto
    union select org_id, user_id from proj union select org_id, user_id from act),
  merged as (
    select k.org_id, case when per_user then k.user_id end as user_id,
           coalesce(sum(c.conversions), 0) as conversions, coalesce(sum(c.compute_seconds), 0) as compute_seconds,
           coalesce(sum(c.failed), 0) as failed, coalesce(sum(s.storage_bytes), 0) as storage_bytes,
           coalesce(sum(p.projects), 0) as projects, coalesce(sum(a.sign_ins), 0) as sign_ins,
           coalesce(sum(a.ar_opens), 0) as ar_opens, coalesce(sum(a.showcase_views), 0) as showcase_views,
           coalesce(sum(a.quote_requests), 0) as quote_requests
    from keys k
    left join conv c on c.org_id = k.org_id and c.user_id is not distinct from k.user_id
    left join sto s on s.org_id = k.org_id and s.user_id is not distinct from k.user_id
    left join proj p on p.org_id = k.org_id and p.user_id is not distinct from k.user_id
    left join act a on a.org_id = k.org_id and a.user_id is not distinct from k.user_id
    where not per_user or k.user_id is not null
    group by 1, 2)
  select coalesce(jsonb_agg(jsonb_build_object(
    'orgId', m.org_id, 'orgName', o.name, 'userId', m.user_id,
    'email', (select u.email from auth.users u where u.id = m.user_id),
    'role', (select ms.role from public.memberships ms where ms.org_id = m.org_id and ms.user_id = m.user_id),
    'conversions', m.conversions, 'computeSeconds', round(m.compute_seconds), 'failedConversions', m.failed,
    'storageBytes', m.storage_bytes, 'projects', m.projects, 'signIns', m.sign_ins, 'arOpens', m.ar_opens,
    'showcaseViews', m.showcase_views, 'quoteRequests', m.quote_requests,
    'conversionLimit', o.conversion_limit)), '[]'::jsonb)
  from merged m join public.organizations o on o.id = m.org_id;
$$;

/** Consommation par atelier et par utilisateur, du `from_day` au `to_day` inclus. */
create function public.admin_usage(from_day date, to_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if from_day is null or to_day is null or to_day < from_day or to_day - from_day > 400 then
    raise exception 'invalid period' using errcode = 'SF400';
  end if;
  return jsonb_build_object(
    'organizations', private.usage_rows(from_day, to_day, false),
    'users', private.usage_rows(from_day, to_day, true));
end $$;

/** Compteurs de la plateforme et activité par jour sur `days` jours. */
create function public.admin_overview(days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  span integer := least(greatest(coalesce(days, 30), 1), 120);
  first_day date := (now() at time zone 'utc')::date - (span - 1);
  month_start timestamptz := date_trunc('month', now());
begin
  perform private.require_admin();
  return jsonb_build_object(
    'organizations', jsonb_build_object(
      'total', (select count(*) from public.organizations),
      'active', (select count(*) from public.organizations where status = 'active'),
      'pending', (select count(*) from public.organizations where status = 'pending'),
      'suspended', (select count(*) from public.organizations where status = 'suspended')),
    'users', (select count(distinct m.user_id) from public.memberships m),
    'guests', (select count(distinct g.email) from public.project_guests g where g.revoked_at is null and g.expires_at > now()),
    'conversionsThisMonth', (select count(*) from public.usage_entries u where u.state = 'confirmed' and u.created_at >= month_start),
    'failedThisMonth', (select count(*) from public.jobs j where j.kind = 'cad_conversion' and j.status in ('failed', 'expired') and j.created_at >= month_start),
    'computeSecondsThisMonth', (select coalesce(round(sum(extract(epoch from (j.finished_at - j.created_at)))), 0)
                                from public.jobs j where j.finished_at is not null and j.created_at >= month_start),
    'storageBytes', (select coalesce(sum(a.size_bytes), 0) from public.assets a)
                  + (select coalesce(sum(d.size_bytes), 0) from public.asset_derivatives d),
    'projects', (select count(*) from public.projects),
    'series', (
      select jsonb_agg(jsonb_build_object(
        'day', s.day,
        'conversions', (select count(*) from public.jobs j where j.kind = 'cad_conversion' and (j.created_at at time zone 'utc')::date = s.day),
        'signIns', (select coalesce(sum(d.quantity), 0) from public.activity_daily d where d.day = s.day and d.kind = 'sign_in'),
        'showcaseViews', (select coalesce(sum(d.quantity), 0) from public.activity_daily d where d.day = s.day and d.kind = 'showcase_view'),
        'quoteRequests', (select coalesce(sum(d.quantity), 0) from public.activity_daily d where d.day = s.day and d.kind = 'quote_request')
      ) order by s.day)
      from (select generate_series(first_day, first_day + (span - 1), interval '1 day')::date as day) s));
end $$;

/** Fiche d'un atelier : limites et usage, utilisateurs, conversions en échec. Aucun contenu. */
create function public.admin_organization(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.organizations;
  month_start timestamptz := date_trunc('month', now());
begin
  perform private.require_admin();
  select * into o from public.organizations where id = target_org;
  if o.id is null then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  return private.org_admin_json(o) || jsonb_build_object(
    'usage', jsonb_build_object(
      'conversions', (select coalesce(sum(u.quantity), 0) from public.usage_entries u
                      where u.org_id = o.id and u.state in ('reserved', 'confirmed') and u.created_at >= month_start),
      'storageBytes', (select coalesce(sum(a.size_bytes), 0) from public.assets a where a.org_id = o.id),
      'projects', (select count(*) from public.projects p where p.org_id = o.id and p.status <> 'in_production')),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('email', u.email, 'role', m.role, 'lastSeenAt', u.last_sign_in_at, 'pending', false) order by m.created_at)
      from public.memberships m join auth.users u on u.id = m.user_id where m.org_id = o.id), '[]'::jsonb)
      || coalesce((
      select jsonb_agg(jsonb_build_object('email', i.email, 'role', i.role, 'lastSeenAt', null, 'pending', true) order by i.created_at)
      from public.organization_invites i where i.org_id = o.id and i.accepted_at is null), '[]'::jsonb),
    -- Format, taille et motif seulement : jamais le nom ni le contenu du fichier.
    'failedConversions', coalesce((
      select jsonb_agg(f.line order by f.at desc) from (
        select j.created_at as at, jsonb_build_object(
          'at', j.created_at, 'format', a.format, 'sizeBytes', a.size_bytes, 'status', j.status,
          'reason', coalesce(nullif(a.rejection, ''), nullif(j.error, ''), j.status::text)) as line
        from public.jobs j join public.assets a on a.id = j.asset_id
        where j.org_id = o.id and j.kind = 'cad_conversion' and j.status in ('failed', 'expired')
        order by j.created_at desc limit 20) f), '[]'::jsonb),
    'contentAccessUntil', (
      select max(g.expires_at) from public.admin_content_grants g
      where g.org_id = o.id and g.admin_id = (select auth.uid()) and g.expires_at > now()));
end $$;

-- Ce que l'administrateur lit du contenu d'un atelier : des listes, jamais un document ni un fichier.
create function private.org_content_json(target_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'creations', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'updatedAt', c.updated_at) order by c.updated_at desc)
                           from public.creations c where c.org_id = target_org and c.deleted_at is null), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('title', p.title, 'status', p.status, 'updatedAt', p.updated_at) order by p.updated_at desc)
                          from public.projects p where p.org_id = target_org), '[]'::jsonb),
    'assets', coalesce((select jsonb_agg(jsonb_build_object('name', a.name, 'format', a.format, 'sizeBytes', a.size_bytes, 'status', a.status,
                                                            'rejection', a.rejection, 'createdAt', a.created_at) order by a.created_at desc)
                        from public.assets a where a.org_id = target_org), '[]'::jsonb));
$$;

/** Ouvre le contenu d'un atelier pour 30 minutes, en lecture seule, et l'inscrit au journal. */
create function public.admin_open_content(target_org uuid, why text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  admin uuid := private.require_admin();
  until timestamptz := now() + interval '30 minutes';
begin
  if char_length(btrim(coalesce(why, ''))) < 5 then
    raise exception 'a reason is required' using errcode = 'SF400';
  end if;
  if not exists (select 1 from public.organizations o where o.id = target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  insert into public.admin_content_grants (org_id, admin_id, reason, expires_at) values (target_org, admin, btrim(why), until);
  perform private.audit('content_access', target_org, 'Contenu ouvert en lecture seule pour 30 minutes.', why);
  return jsonb_build_object('until', until) || private.org_content_json(target_org);
end $$;

/** Relit le contenu tant que l'accès ouvert par `admin_open_content` court encore. */
create function public.admin_content(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  admin uuid := private.require_admin();
  until timestamptz;
begin
  select max(g.expires_at) into until from public.admin_content_grants g
    where g.org_id = target_org and g.admin_id = admin and g.expires_at > now();
  if until is null then
    raise exception 'no open access' using errcode = 'SF404';
  end if;
  return jsonb_build_object('until', until) || private.org_content_json(target_org);
end $$;

/** Journal, du plus récent au plus ancien. `only_kind` vide : tout. */
create function public.admin_log(only_kind text, max_rows integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return coalesce((
    select jsonb_agg(l.line order by l.at desc, l.id desc) from (
      select a.at, a.id, jsonb_build_object('id', a.id, 'at', a.at, 'kind', a.kind, 'orgId', a.org_id,
        'orgName', (select o.name from public.organizations o where o.id = a.org_id), 'detail', a.detail, 'reason', a.reason) as line
      from public.admin_audit_log a
      where coalesce(only_kind, '') = '' or a.kind = only_kind
      order by a.at desc, a.id desc limit least(greatest(coalesce(max_rows, 100), 1), 500)) l), '[]'::jsonb);
end $$;

/** Ce que voit un atelier : les accès de l'administrateur à SON contenu (EF-44). */
create function public.content_access_log(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_owner(target_org) then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('at', a.at, 'detail', a.detail, 'reason', a.reason) order by a.at desc)
    from public.admin_audit_log a where a.org_id = target_org and a.kind = 'content_access'), '[]'::jsonb);
end $$;

/* ── Droits : refus par défaut ───────────────────────────────────────────────────────── */

alter table public.organization_invites enable row level security;
alter table public.admin_audit_log enable row level security;
alter table public.admin_content_grants enable row level security;
alter table public.activity_daily enable row level security;
alter table private.signup_allowlist enable row level security;

-- Aucune politique : ces tables ne se lisent et ne s'écrivent que par les fonctions ci-dessus.
revoke all on public.organization_invites, public.admin_audit_log, public.admin_content_grants, public.activity_daily
  from anon, authenticated;
revoke all on private.signup_allowlist from public, anon, authenticated;

-- L'état et les limites d'un atelier ne s'écrivent que par l'administrateur.
revoke update on public.organizations from authenticated;
grant update (name) on public.organizations to authenticated;

revoke all on function
  private.has_fresh_second_factor(), private.is_platform_admin(), private.require_admin(), private.forbid_change(),
  private.audit(text, uuid, text, text), private.bump_activity(uuid, uuid, public.activity_kind, numeric),
  private.projects_before_insert(), private.org_admin_json(public.organizations),
  private.usage_rows(date, date, boolean), private.org_content_json(uuid),
  public.admin_status(), public.record_activity(uuid, public.activity_kind, numeric),
  public.hook_before_user_created(jsonb), public.my_organizations(),
  public.admin_record_sign_in(), public.admin_organizations(),
  public.admin_create_organization(text, text, text, boolean, integer, bigint, integer, integer),
  public.admin_set_status(uuid, public.org_status, text), public.admin_set_limits(uuid, integer, bigint, integer, integer),
  public.admin_invite(uuid, text, public.org_role), public.admin_usage(date, date), public.admin_overview(integer),
  public.admin_organization(uuid), public.admin_open_content(uuid, text), public.admin_content(uuid),
  public.admin_log(text, integer), public.content_access_log(uuid)
  from public, anon, authenticated;

grant execute on function
  public.admin_status(), public.record_activity(uuid, public.activity_kind, numeric), public.my_organizations(),
  public.admin_record_sign_in(), public.admin_organizations(),
  public.admin_create_organization(text, text, text, boolean, integer, bigint, integer, integer),
  public.admin_set_status(uuid, public.org_status, text), public.admin_set_limits(uuid, integer, bigint, integer, integer),
  public.admin_invite(uuid, text, public.org_role), public.admin_usage(date, date), public.admin_overview(integer),
  public.admin_organization(uuid), public.admin_open_content(uuid, text), public.admin_content(uuid),
  public.admin_log(text, integer), public.content_access_log(uuid)
  to authenticated;

-- Le crochet d'inscription n'est appelé que par le service d'authentification.
grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
