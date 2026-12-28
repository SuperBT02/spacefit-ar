-- Phase SaaS 1 : organisations, adhésions et créations synchronisées.
--
-- Règles (CLAUDE.md, « SaaS : données et sécurité ») :
--   * chaque table porte `org_id` et une politique RLS, refus par défaut ;
--   * aucun droit n'est accordé au rôle `anon` ;
--   * toute migration met à jour `tests/isolation.test.sql`.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.org_role as enum ('owner', 'member');

/* ── Organisations ───────────────────────────────────────────────────────────────────── */

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$'),
  -- Région d'hébergement des données. Une seule valeur tant qu'il n'existe qu'un projet (UE).
  data_region text not null default 'eu' check (data_region in ('eu')),
  created_at timestamptz not null default now()
);

create table public.memberships (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.org_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_id_idx on public.memberships (user_id);

-- Administrateurs de la plateforme. Aucune politique : lisible par le seul rôle de service.
create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

/* ── Fonctions d'appartenance ────────────────────────────────────────────────────────── */

-- `security definer` : la fonction lit `memberships` sans repasser par la RLS de cette table
-- (sinon la politique s'appellerait elle-même). Elle ne répond que pour l'utilisateur courant.
create function private.is_org_member(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target_org and m.user_id = (select auth.uid())
  );
$$;

create function private.is_org_owner(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target_org and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;

revoke all on function private.is_org_member(uuid), private.is_org_owner(uuid) from public;
grant execute on function private.is_org_member(uuid), private.is_org_owner(uuid) to authenticated;

/* ── Créations ───────────────────────────────────────────────────────────────────────── */

create table public.creations (
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- Identifiant du `SceneDocument`, généré sur l'appareil. Unique par organisation seulement :
  -- deux organisations peuvent importer le même lien partagé sans se voir.
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  name text not null check (char_length(name) between 1 and 120),
  schema_version integer not null check (schema_version >= 1),
  document jsonb not null check (jsonb_typeof(document) = 'object' and octet_length(document::text) <= 2097152),
  -- Compteur de modifications : +1 à chaque écriture, sert au contrôle de concurrence.
  revision integer not null default 1 check (revision >= 1),
  -- Suppression douce : les autres appareils doivent apprendre qu'une création a disparu.
  deleted_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (org_id, id)
);

create function private.creations_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.revision := 1;
    new.created_by := (select auth.uid());
    new.created_at := now();
  else
    if new.org_id <> old.org_id or new.id <> old.id then
      raise exception 'creation identity is immutable' using errcode = '23514';
    end if;
    if new.revision <> old.revision + 1 then
      raise exception 'revision must increase by exactly one' using errcode = '23514';
    end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  return new;
end;
$$;

create trigger creations_before_write
before insert or update on public.creations
for each row execute function private.creations_before_write();

/* ── Création d'une organisation ─────────────────────────────────────────────────────── */

-- Seul point d'entrée pour créer une organisation : elle et son propriétaire naissent dans la
-- même transaction. Il n'existe donc aucune politique d'insertion sur ces deux tables.
create function public.create_organization(org_name text, org_slug text)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  created public.organizations;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if (select count(*) from public.memberships m where m.user_id = caller and m.role = 'owner') >= 5 then
    raise exception 'organization limit reached' using errcode = '53400';
  end if;
  insert into public.organizations (name, slug) values (btrim(org_name), org_slug) returning * into created;
  insert into public.memberships (org_id, user_id, role) values (created.id, caller, 'owner');
  return created;
end;
$$;

revoke all on function public.create_organization(text, text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;

/* ── Droits et politiques : refus par défaut ─────────────────────────────────────────── */

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.platform_admins enable row level security;
alter table public.creations enable row level security;

revoke all on public.organizations, public.memberships, public.platform_admins, public.creations
  from anon, authenticated;

grant select on public.organizations to authenticated;
grant update (name) on public.organizations to authenticated;
grant select on public.memberships to authenticated;
grant select, insert on public.creations to authenticated;
grant update (name, schema_version, document, revision, deleted_at) on public.creations to authenticated;

create policy organizations_select_member on public.organizations
  for select to authenticated
  using (private.is_org_member(id));

create policy organizations_update_owner on public.organizations
  for update to authenticated
  using (private.is_org_owner(id))
  with check (private.is_org_owner(id));

create policy memberships_select_member on public.memberships
  for select to authenticated
  using (private.is_org_member(org_id));

create policy creations_select_member on public.creations
  for select to authenticated
  using (private.is_org_member(org_id));

create policy creations_insert_member on public.creations
  for insert to authenticated
  with check (private.is_org_member(org_id));

create policy creations_update_member on public.creations
  for update to authenticated
  using (private.is_org_member(org_id))
  with check (private.is_org_member(org_id));
