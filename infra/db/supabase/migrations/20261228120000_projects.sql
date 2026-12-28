-- Phase SaaS 2 : projets clients, variantes, versions figées, accès du client, approbation,
-- relevé sur place et verrou de fabrication (EF-01 à EF-07).
--
-- Principes :
--   * chaque table porte `org_id`, la RLS est en refus par défaut, `anon` n'a aucun droit ;
--   * un membre lit les tables de son organisation ; il n'écrit directement que le projet et
--     ses variantes. Tout le reste (version, invitation, commentaire, relevé, fabrication)
--     passe par une fonction qui vérifie l'enchaînement ;
--   * le client final n'a AUCUNE politique sur les tables : il ne lit et n'écrit que par les
--     fonctions `guest_*`, qui vérifient son invitation (adresse confirmée, non expirée,
--     non retirée) pour un projet précis ;
--   * une version, une approbation et un relevé ne se modifient jamais.

create type public.project_status as enum (
  'draft', 'shared', 'changes_requested', 'approved', 'survey_confirmed', 'in_production'
);
create type public.decision as enum ('approved', 'changes_requested');
create type public.comment_author as enum ('member', 'guest');

-- Longueur en mètres, au dixième de millimètre. 100 m borne les fautes de frappe.
create domain public.length_m as numeric(7, 4) check (value > 0 and value <= 100);

/* ── Tables ──────────────────────────────────────────────────────────────────────────── */

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  client_name text not null default '' check (char_length(client_name) <= 120),
  -- Emplacement chez le client et porte d'accès (EF-01). Vide = non renseigné.
  space_width_m public.length_m,
  space_depth_m public.length_m,
  space_height_m public.length_m,
  door_width_m public.length_m,
  door_height_m public.length_m,
  -- Les quatre colonnes suivantes ne sont écrites que par les fonctions de ce fichier.
  status public.project_status not null default 'draft',
  approved_version_id uuid,
  survey_id uuid,
  production_started_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);
create index projects_org_idx on public.projects (org_id, updated_at desc);

create table public.variants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  label text not null check (char_length(btrim(label)) between 1 and 80),
  -- Création de l'atelier dont cette variante fige les versions.
  creation_id text not null,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, project_id) references public.projects (org_id, id) on delete cascade,
  foreign key (org_id, creation_id) references public.creations (org_id, id)
);
create index variants_project_idx on public.variants (project_id, created_at);

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  variant_id uuid not null,
  number integer not null check (number >= 1),
  note text not null default '' check (char_length(note) <= 200),
  document jsonb not null check (jsonb_typeof(document) = 'object'),
  schema_version integer not null check (schema_version >= 1),
  -- Empreinte SHA-256 du document tel qu'il est stocké (EF-03, EF-05).
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  -- Cotes hors-tout mesurées sur le document au moment où il est figé.
  width_m public.length_m not null,
  depth_m public.length_m not null,
  height_m public.length_m not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (variant_id, number),
  foreign key (org_id, project_id) references public.projects (org_id, id) on delete cascade,
  foreign key (org_id, variant_id) references public.variants (org_id, id) on delete cascade
);
create index document_versions_project_idx on public.document_versions (project_id);

create table public.project_guests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  name text not null default '' check (char_length(name) <= 120),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, email),
  foreign key (org_id, project_id) references public.projects (org_id, id) on delete cascade
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  version_id uuid,
  author public.comment_author not null,
  author_user_id uuid references auth.users (id) on delete set null,
  author_name text not null check (char_length(author_name) <= 120),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  foreign key (org_id, project_id) references public.projects (org_id, id) on delete cascade,
  foreign key (org_id, version_id) references public.document_versions (org_id, id) on delete cascade
);
create index comments_project_idx on public.comments (project_id, created_at);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  version_id uuid not null,
  decision public.decision not null,
  comment text not null default '' check (char_length(comment) <= 2000),
  guest_user_id uuid references auth.users (id) on delete set null,
  guest_email text not null,
  -- Copie de ce que le client avait sous les yeux : la preuve tient sans jointure (EF-05).
  version_number integer not null,
  sha256 text not null,
  width_m public.length_m not null,
  depth_m public.length_m not null,
  height_m public.length_m not null,
  decided_at timestamptz not null default now(),
  foreign key (org_id, project_id) references public.projects (org_id, id) on delete cascade,
  foreign key (org_id, version_id) references public.document_versions (org_id, id) on delete cascade
);
create index approvals_project_idx on public.approvals (project_id, decided_at desc);

create table public.site_surveys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  version_id uuid not null,
  space_width_m public.length_m,
  space_depth_m public.length_m,
  space_height_m public.length_m,
  door_width_m public.length_m,
  door_height_m public.length_m,
  confirmed_by uuid references auth.users (id) on delete set null,
  confirmed_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, project_id) references public.projects (org_id, id) on delete cascade,
  foreign key (org_id, version_id) references public.document_versions (org_id, id) on delete cascade
);

alter table public.projects
  add foreign key (org_id, approved_version_id) references public.document_versions (org_id, id),
  add foreign key (org_id, survey_id) references public.site_surveys (org_id, id);

/* ── Garde-fous par déclencheur ──────────────────────────────────────────────────────── */

create function private.projects_before_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.org_id <> old.org_id or new.id <> old.id then
    raise exception 'project identity is immutable' using errcode = '23514';
  end if;
  -- En fabrication, plus rien ne bouge (version verrouillée).
  if old.status = 'in_production' then
    raise exception 'project is in production' using errcode = 'SF001';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger projects_before_update before update on public.projects
for each row execute function private.projects_before_update();

create function private.variants_before_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (select p.status from public.projects p where p.id = new.project_id) = 'in_production' then
    raise exception 'project is in production' using errcode = 'SF001';
  end if;
  return new;
end $$;
create trigger variants_before_insert before insert on public.variants
for each row execute function private.variants_before_insert();

create function private.forbid_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% rows are immutable', tg_table_name using errcode = '23514';
end $$;
create trigger document_versions_immutable before update on public.document_versions
for each row execute function private.forbid_update();
create trigger approvals_immutable before update on public.approvals
for each row execute function private.forbid_update();
create trigger site_surveys_immutable before update on public.site_surveys
for each row execute function private.forbid_update();

/* ── Fonctions de l'atelier ──────────────────────────────────────────────────────────── */

-- Chaque fonction est `security definer` et commence par vérifier l'adhésion de l'appelant
-- à l'organisation de la ligne visée : même réponse (« introuvable ») que la ligne existe
-- ailleurs ou pas du tout.

create function private.member_project(target uuid)
returns public.projects language plpgsql stable security definer set search_path = '' as $$
declare found public.projects;
begin
  select * into found from public.projects p where p.id = target;
  if found.id is null or not private.is_org_member(found.org_id) then
    raise exception 'project not found' using errcode = 'SF404';
  end if;
  return found;
end $$;

/** Fige la création d'une variante en une nouvelle version et la rend visible au client. */
create function public.share_version(target_variant uuid, expected_revision integer, version_note text, width public.length_m, depth public.length_m, height public.length_m)
returns public.document_versions language plpgsql security definer set search_path = '' as $$
declare
  variant public.variants;
  project public.projects;
  source public.creations;
  created public.document_versions;
begin
  select * into variant from public.variants v where v.id = target_variant;
  if variant.id is null then
    raise exception 'variant not found' using errcode = 'SF404';
  end if;
  project := private.member_project(variant.project_id);
  if project.status = 'in_production' then
    raise exception 'project is in production' using errcode = 'SF001';
  end if;
  select * into source from public.creations c where c.org_id = variant.org_id and c.id = variant.creation_id;
  if source.id is null or source.deleted_at is not null then
    raise exception 'creation is missing' using errcode = 'SF002';
  end if;
  -- Les cotes passées ont été mesurées sur cette révision : une autre révision les fausserait.
  if source.revision <> expected_revision then
    raise exception 'creation changed since it was measured' using errcode = 'SF005';
  end if;

  -- Verrou sur le projet : deux partages simultanés ne prennent pas le même numéro.
  perform 1 from public.projects p where p.id = project.id for update;
  insert into public.document_versions
    (org_id, project_id, variant_id, number, note, document, schema_version, sha256, width_m, depth_m, height_m, created_by)
  values (
    variant.org_id, project.id, variant.id,
    (select coalesce(max(v.number), 0) + 1 from public.document_versions v where v.variant_id = variant.id),
    coalesce(btrim(version_note), ''), source.document, source.schema_version,
    encode(sha256(convert_to(source.document::text, 'UTF8')), 'hex'),
    width, depth, height, (select auth.uid()))
  returning * into created;

  -- Une nouvelle version repart en attente du client : l'accord précédent visait l'ancienne.
  update public.projects set status = 'shared', approved_version_id = null, survey_id = null where id = project.id;
  return created;
end $$;

/** Invite un client par son adresse, pour 30 jours. Réinviter prolonge et annule un retrait. */
create function public.invite_guest(target_project uuid, guest_email text, guest_name text)
returns public.project_guests language plpgsql security definer set search_path = '' as $$
declare
  project public.projects := private.member_project(target_project);
  invited public.project_guests;
begin
  insert into public.project_guests (org_id, project_id, email, name, expires_at, created_by)
  values (project.org_id, project.id, lower(btrim(guest_email)), coalesce(btrim(guest_name), ''), now() + interval '30 days', (select auth.uid()))
  on conflict (project_id, email) do update
    set name = excluded.name, expires_at = excluded.expires_at, revoked_at = null
  returning * into invited;
  return invited;
end $$;

create function public.revoke_guest(target_guest uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare guest public.project_guests;
begin
  select * into guest from public.project_guests g where g.id = target_guest;
  if guest.id is null then
    raise exception 'guest not found' using errcode = 'SF404';
  end if;
  perform private.member_project(guest.project_id);
  update public.project_guests set revoked_at = now() where id = guest.id and revoked_at is null;
end $$;

create function private.check_version(target_project uuid, target_version uuid)
returns public.document_versions language plpgsql stable security definer set search_path = '' as $$
declare version public.document_versions;
begin
  select * into version from public.document_versions v where v.id = target_version and v.project_id = target_project;
  if version.id is null then
    raise exception 'version not found' using errcode = 'SF404';
  end if;
  return version;
end $$;

create function public.add_comment(target_project uuid, target_version uuid, comment_body text)
returns public.comments language plpgsql security definer set search_path = '' as $$
declare
  project public.projects := private.member_project(target_project);
  created public.comments;
begin
  if target_version is not null then
    perform private.check_version(project.id, target_version);
  end if;
  insert into public.comments (org_id, project_id, version_id, author, author_user_id, author_name, body)
  values (project.org_id, project.id, target_version, 'member', (select auth.uid()),
          (select o.name from public.organizations o where o.id = project.org_id), btrim(comment_body))
  returning * into created;
  return created;
end $$;

/** Relevé sur place (EF-06) : seulement sur une version approuvée par le client. */
create function public.confirm_survey(
  target_project uuid,
  space_width public.length_m, space_depth public.length_m, space_height public.length_m,
  door_width public.length_m, door_height public.length_m)
returns public.site_surveys language plpgsql security definer set search_path = '' as $$
declare
  project public.projects := private.member_project(target_project);
  created public.site_surveys;
begin
  if project.status not in ('approved', 'survey_confirmed') or project.approved_version_id is null then
    raise exception 'no approved version' using errcode = 'SF003';
  end if;
  insert into public.site_surveys
    (org_id, project_id, version_id, space_width_m, space_depth_m, space_height_m, door_width_m, door_height_m, confirmed_by)
  values (project.org_id, project.id, project.approved_version_id, space_width, space_depth, space_height, door_width, door_height, (select auth.uid()))
  returning * into created;
  update public.projects set status = 'survey_confirmed', survey_id = created.id where id = project.id;
  return created;
end $$;

/** Passage en fabrication : impossible sans version approuvée ET relevé de cette version. */
create function public.start_production(target_project uuid)
returns public.projects language plpgsql security definer set search_path = '' as $$
declare
  project public.projects := private.member_project(target_project);
  updated public.projects;
begin
  if project.status <> 'survey_confirmed'
     or project.approved_version_id is null
     or not exists (select 1 from public.approvals a
                    where a.project_id = project.id and a.version_id = project.approved_version_id and a.decision = 'approved')
     or not exists (select 1 from public.site_surveys s
                    where s.id = project.survey_id and s.version_id = project.approved_version_id) then
    raise exception 'approval and on-site survey are both required' using errcode = 'SF003';
  end if;
  update public.projects set status = 'in_production', production_started_at = now() where id = project.id
  returning * into updated;
  return updated;
end $$;

/* ── Lectures de l'atelier (security invoker : la RLS s'applique) ────────────────────── */

create function private.dims(width numeric, depth numeric, height numeric)
returns jsonb language sql immutable set search_path = '' as $$
  select case when width is null and depth is null and height is null then null
    else jsonb_build_object('width', width, 'depth', depth, 'height', height) end;
$$;

create function private.door(width numeric, height numeric)
returns jsonb language sql immutable set search_path = '' as $$
  select case when width is null and height is null then null
    else jsonb_build_object('width', width, 'height', height) end;
$$;

create function private.project_json(p public.projects)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'title', p.title, 'clientName', p.client_name, 'status', p.status,
    'space', private.dims(p.space_width_m, p.space_depth_m, p.space_height_m),
    'door', private.door(p.door_width_m, p.door_height_m),
    'approvedVersionId', p.approved_version_id,
    'productionStartedAt', p.production_started_at,
    'createdAt', p.created_at, 'updatedAt', p.updated_at);
$$;

create function private.version_json(v public.document_versions, with_document boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', v.id, 'variantId', v.variant_id, 'number', v.number, 'note', v.note, 'sha256', v.sha256,
    'schemaVersion', v.schema_version,
    'dimensions', jsonb_build_object('width', v.width_m, 'depth', v.depth_m, 'height', v.height_m),
    'createdAt', v.created_at)
    || case when with_document then jsonb_build_object('document', v.document) else '{}'::jsonb end;
$$;

create function private.comment_json(c public.comments)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'versionId', c.version_id, 'author', c.author,
    'authorName', c.author_name, 'body', c.body, 'createdAt', c.created_at);
$$;

create function private.approval_json(a public.approvals)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'versionId', a.version_id, 'versionNumber', a.version_number,
    'decision', a.decision, 'comment', a.comment, 'guestEmail', a.guest_email, 'sha256', a.sha256,
    'dimensions', jsonb_build_object('width', a.width_m, 'depth', a.depth_m, 'height', a.height_m),
    'decidedAt', a.decided_at);
$$;

grant execute on function
  private.dims(numeric, numeric, numeric), private.door(numeric, numeric), private.project_json(public.projects),
  private.version_json(public.document_versions, boolean), private.comment_json(public.comments),
  private.approval_json(public.approvals)
  to authenticated;

create function public.project_list(target_org uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(
    private.project_json(p) || jsonb_build_object(
      'variantCount', (select count(*) from public.variants v where v.project_id = p.id),
      'coverCreationId', (select v.creation_id from public.variants v where v.project_id = p.id order by v.created_at limit 1))
    order by p.updated_at desc), '[]'::jsonb)
  from public.projects p where p.org_id = target_org;
$$;

create function public.project_detail(target_org uuid, target_project uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.project_json(p) || jsonb_build_object(
    'variants', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', v.id, 'label', v.label, 'creationId', v.creation_id,
        'creationName', (select c.name from public.creations c where c.org_id = v.org_id and c.id = v.creation_id),
        'versions', (select coalesce(jsonb_agg(private.version_json(d, false) order by d.number desc), '[]'::jsonb)
                     from public.document_versions d where d.variant_id = v.id))
        order by v.created_at), '[]'::jsonb)
      from public.variants v where v.project_id = p.id),
    'guests', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', g.id, 'email', g.email, 'name', g.name, 'expiresAt', g.expires_at, 'revokedAt', g.revoked_at)
        order by g.created_at), '[]'::jsonb)
      from public.project_guests g where g.project_id = p.id),
    'comments', (select coalesce(jsonb_agg(private.comment_json(c) order by c.created_at), '[]'::jsonb)
      from public.comments c where c.project_id = p.id),
    'approvals', (select coalesce(jsonb_agg(private.approval_json(a) order by a.decided_at desc), '[]'::jsonb)
      from public.approvals a where a.project_id = p.id),
    'survey', (select jsonb_build_object(
        'id', s.id, 'versionId', s.version_id,
        'space', private.dims(s.space_width_m, s.space_depth_m, s.space_height_m),
        'door', private.door(s.door_width_m, s.door_height_m), 'confirmedAt', s.confirmed_at)
      from public.site_surveys s where s.id = p.survey_id))
  from public.projects p where p.org_id = target_org and p.id = target_project;
$$;

/* ── Fonctions du client final ───────────────────────────────────────────────────────── */

-- Invitation valide de l'appelant pour ce projet : son adresse CONFIRMÉE (lue dans
-- `auth.users`, pas dans la requête) figure parmi les invités, non expirée, non retirée.
create function private.guest_access(target_project uuid)
returns public.project_guests language sql stable security definer set search_path = '' as $$
  select g.* from public.project_guests g
  join auth.users u on lower(u.email) = g.email
  where g.project_id = target_project
    and u.id = (select auth.uid()) and u.email_confirmed_at is not null
    and g.revoked_at is null and g.expires_at > now();
$$;
revoke all on function private.guest_access(uuid) from public;

/** Tout ce que le client voit de son projet. `null` sans invitation valide (EF-04). */
create function public.guest_project(target_project uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  guest public.project_guests := private.guest_access(target_project);
  p public.projects;
begin
  if guest.id is null then
    return null;
  end if;
  select * into p from public.projects where id = guest.project_id;
  return jsonb_build_object(
    'project', jsonb_build_object(
      'id', p.id, 'title', p.title, 'status', p.status, 'approvedVersionId', p.approved_version_id,
      'space', private.dims(p.space_width_m, p.space_depth_m, p.space_height_m),
      'door', private.door(p.door_width_m, p.door_height_m)),
    'organization', (select jsonb_build_object('name', o.name) from public.organizations o where o.id = p.org_id),
    'guest', jsonb_build_object('email', guest.email, 'name', guest.name, 'expiresAt', guest.expires_at),
    -- Seule la dernière version figée de chaque variante est montrée ; un brouillon, jamais.
    'variants', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', v.id, 'label', v.label, 'version', private.version_json(d.x, true)) order by v.created_at), '[]'::jsonb)
      from public.variants v
      join lateral (select x from public.document_versions x where x.variant_id = v.id order by x.number desc limit 1) d on true
      where v.project_id = p.id),
    'comments', (select coalesce(jsonb_agg(private.comment_json(c) order by c.created_at), '[]'::jsonb)
      from public.comments c where c.project_id = p.id),
    'decision', (select jsonb_build_object('versionId', a.version_id, 'decision', a.decision, 'decidedAt', a.decided_at)
      from public.approvals a where a.project_id = p.id order by a.decided_at desc limit 1));
end $$;

create function public.guest_add_comment(target_project uuid, target_version uuid, comment_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  guest public.project_guests := private.guest_access(target_project);
  created public.comments;
begin
  if guest.id is null then
    raise exception 'project not found' using errcode = 'SF404';
  end if;
  if target_version is not null then
    perform private.check_version(guest.project_id, target_version);
  end if;
  insert into public.comments (org_id, project_id, version_id, author, author_user_id, author_name, body)
  values (guest.org_id, guest.project_id, target_version, 'guest', (select auth.uid()),
          coalesce(nullif(guest.name, ''), guest.email), btrim(comment_body))
  returning * into created;
  return private.comment_json(created);
end $$;

/** Approbation ou demande de changement (EF-05), sur la dernière version d'une variante. */
create function public.guest_decide(target_project uuid, target_version uuid, guest_decision public.decision, guest_comment text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  guest public.project_guests := private.guest_access(target_project);
  project public.projects;
  version public.document_versions;
  created public.approvals;
begin
  if guest.id is null then
    raise exception 'project not found' using errcode = 'SF404';
  end if;
  select * into project from public.projects p where p.id = guest.project_id for update;
  version := private.check_version(project.id, target_version);
  if project.status not in ('shared', 'changes_requested', 'approved') then
    raise exception 'project is not awaiting a decision' using errcode = 'SF003';
  end if;
  if version.number <> (select max(v.number) from public.document_versions v where v.variant_id = version.variant_id) then
    raise exception 'version is superseded' using errcode = 'SF004';
  end if;
  if guest_decision = 'changes_requested' and coalesce(btrim(guest_comment), '') = '' then
    raise exception 'a change request needs a comment' using errcode = '23514';
  end if;

  insert into public.approvals
    (org_id, project_id, version_id, decision, comment, guest_user_id, guest_email, version_number, sha256, width_m, depth_m, height_m)
  values (project.org_id, project.id, version.id, guest_decision, coalesce(btrim(guest_comment), ''), (select auth.uid()), guest.email,
          version.number, version.sha256, version.width_m, version.depth_m, version.height_m)
  returning * into created;

  update public.projects
    set status = case when guest_decision = 'approved' then 'approved' else 'changes_requested' end::public.project_status,
        approved_version_id = case when guest_decision = 'approved' then version.id end,
        survey_id = null
    where id = project.id;
  return private.approval_json(created);
end $$;

/* ── Droits et politiques : refus par défaut ─────────────────────────────────────────── */

alter table public.projects enable row level security;
alter table public.variants enable row level security;
alter table public.document_versions enable row level security;
alter table public.project_guests enable row level security;
alter table public.comments enable row level security;
alter table public.approvals enable row level security;
alter table public.site_surveys enable row level security;

revoke all on public.projects, public.variants, public.document_versions, public.project_guests,
  public.comments, public.approvals, public.site_surveys from anon, authenticated;

grant select on public.projects, public.variants, public.document_versions, public.project_guests,
  public.comments, public.approvals, public.site_surveys to authenticated;
grant insert (org_id, title, client_name, space_width_m, space_depth_m, space_height_m, door_width_m, door_height_m)
  on public.projects to authenticated;
grant update (title, client_name, space_width_m, space_depth_m, space_height_m, door_width_m, door_height_m)
  on public.projects to authenticated;
grant insert (org_id, project_id, label, creation_id) on public.variants to authenticated;
grant update (label) on public.variants to authenticated;

create policy projects_select_member on public.projects for select to authenticated using (private.is_org_member(org_id));
create policy projects_insert_member on public.projects for insert to authenticated with check (private.is_org_member(org_id));
create policy projects_update_member on public.projects for update to authenticated
  using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));
create policy variants_select_member on public.variants for select to authenticated using (private.is_org_member(org_id));
create policy variants_insert_member on public.variants for insert to authenticated with check (private.is_org_member(org_id));
create policy variants_update_member on public.variants for update to authenticated
  using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));
create policy document_versions_select_member on public.document_versions for select to authenticated using (private.is_org_member(org_id));
create policy project_guests_select_member on public.project_guests for select to authenticated using (private.is_org_member(org_id));
create policy comments_select_member on public.comments for select to authenticated using (private.is_org_member(org_id));
create policy approvals_select_member on public.approvals for select to authenticated using (private.is_org_member(org_id));
create policy site_surveys_select_member on public.site_surveys for select to authenticated using (private.is_org_member(org_id));

revoke all on function
  public.share_version(uuid, integer, text, public.length_m, public.length_m, public.length_m),
  public.invite_guest(uuid, text, text), public.revoke_guest(uuid), public.add_comment(uuid, uuid, text),
  public.confirm_survey(uuid, public.length_m, public.length_m, public.length_m, public.length_m, public.length_m),
  public.start_production(uuid), public.project_list(uuid), public.project_detail(uuid, uuid),
  public.guest_project(uuid), public.guest_add_comment(uuid, uuid, text),
  public.guest_decide(uuid, uuid, public.decision, text),
  private.member_project(uuid), private.check_version(uuid, uuid)
  from public, anon;
grant execute on function
  public.share_version(uuid, integer, text, public.length_m, public.length_m, public.length_m),
  public.invite_guest(uuid, text, text), public.revoke_guest(uuid), public.add_comment(uuid, uuid, text),
  public.confirm_survey(uuid, public.length_m, public.length_m, public.length_m, public.length_m, public.length_m),
  public.start_production(uuid), public.project_list(uuid), public.project_detail(uuid, uuid),
  public.guest_project(uuid), public.guest_add_comment(uuid, uuid, text),
  public.guest_decide(uuid, uuid, public.decision, text)
  to authenticated;
