-- Phase SaaS 4, étape 3 : vitrine publique d'un atelier et demandes de devis.
--
-- Décisions de Rayen du 29/12/2026 :
--   * un visiteur sans compte voit les meubles PUBLIÉS en 3D, change de matière parmi celles
--     que l'artisan propose, et peut au plus demander un devis. Ni caméra ni AR pour lui ;
--   * aucun prix fixe sur un meuble. Le seul montant qu'un client voit est celui que l'artisan
--     écrit dans sa réponse ;
--   * l'essai à taille réelle reste réservé aux clients invités à un projet (phase 2).
--
-- C'est la première fois que le rôle `anon` reçoit un droit : il n'en a toujours AUCUN sur une
-- table. Il appelle quatre fonctions `public_*`, qui ne rendent que ce qui est publié par un
-- atelier actif. Un meuble publié est une copie figée : il ne suit pas la création et ne
-- donne accès à rien d'autre.

create type public.quote_status as enum ('new', 'answered', 'archived');

/* ── Tables ──────────────────────────────────────────────────────────────────────────── */

create table public.showcase_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- Création dont ce meuble est la copie. Une création n'a qu'une fiche dans la vitrine.
  creation_id text not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  -- Copie figée du document au moment de la publication, avec son empreinte et ses cotes mesurées.
  document jsonb not null,
  schema_version integer not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  creation_revision integer not null,
  width_m public.length_m not null,
  depth_m public.length_m not null,
  height_m public.length_m not null,
  -- Matières proposées au client, par partie du meuble : { [partie]: { label, options: MaterialRef[] } }.
  -- Vide : aucun choix. La forme est validée par l'API (contrat `materialOptionsSchema`).
  material_options jsonb not null default '{}'::jsonb check (jsonb_typeof(material_options) = 'object'),
  show_dimensions boolean not null default true,
  accept_quotes boolean not null default true,
  -- Vide : retiré de la vitrine. La fiche et ses demandes restent à l'atelier.
  published_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, creation_id),
  foreign key (org_id, creation_id) references public.creations (org_id, id)
);
create index showcase_items_published_idx on public.showcase_items (org_id, published_at desc) where published_at is not null;

create table public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  item_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  message text not null default '' check (char_length(message) <= 1500),
  -- Emplacement saisi par le visiteur. Une indication : l'artisan relève les cotes sur place (EF-06).
  space_width_m public.length_m,
  space_depth_m public.length_m,
  space_height_m public.length_m,
  -- Matière choisie par partie, RÉSOLUE au moment de la demande : { [partie]: MaterialRef }.
  material_selection jsonb not null default '{}'::jsonb check (jsonb_typeof(material_selection) = 'object'),
  status public.quote_status not null default 'new',
  -- Empreinte du jeton du lien envoyé au demandeur. Le jeton lui-même n'est pas stocké.
  token_hash text not null unique,
  -- Réponse de l'artisan. Le montant est un texte libre, avec sa devise : aucun calcul n'est fait dessus.
  reply_message text check (char_length(reply_message) <= 1500),
  reply_amount text check (char_length(reply_amount) <= 40),
  reply_lead_time text check (char_length(reply_lead_time) <= 60),
  reply_valid_until date,
  replied_at timestamptz,
  replied_by uuid references auth.users (id) on delete set null,
  -- Projet ouvert pour ce client, s'il a été invité à l'essayer chez lui.
  project_id uuid,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, item_id) references public.showcase_items (org_id, id) on delete cascade,
  foreign key (org_id, project_id) references public.projects (org_id, id) on delete set null (project_id)
);
create index quote_requests_org_idx on public.quote_requests (org_id, created_at desc);
create index quote_requests_email_idx on public.quote_requests (org_id, email, created_at desc);

create function private.showcase_items_before_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.org_id <> old.org_id or new.id <> old.id or new.creation_id <> old.creation_id then
    raise exception 'showcase item identity is immutable' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger showcase_items_before_update before update on public.showcase_items
for each row execute function private.showcase_items_before_update();

/* ── Lecture publique ────────────────────────────────────────────────────────────────── */

create function private.showcase_org(org_slug text)
returns public.organizations language sql stable security definer set search_path = '' as $$
  select o.* from public.organizations o where o.slug = lower(org_slug) and o.status = 'active';
$$;

create function private.showcase_item_json(i public.showcase_items, with_document boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'name', i.name, 'description', i.description,
    'dimensions', case when i.show_dimensions then jsonb_build_object('width', i.width_m, 'depth', i.depth_m, 'height', i.height_m) end,
    'materialOptions', i.material_options, 'acceptQuotes', i.accept_quotes, 'publishedAt', i.published_at)
    || case when with_document then jsonb_build_object('document', i.document, 'schemaVersion', i.schema_version) else '{}'::jsonb end;
$$;

/** Vitrine d'un atelier actif : son nom, sa marque, ses meubles publiés. `null` si elle n'existe pas. */
create function public.public_showcase(org_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.organizations := private.showcase_org(org_slug);
begin
  if o.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'slug', o.slug, 'name', o.name,
    'items', coalesce((
      select jsonb_agg(private.showcase_item_json(i, true) order by i.published_at desc)
      from public.showcase_items i where i.org_id = o.id and i.published_at is not null), '[]'::jsonb));
end $$;

/** Un meuble publié, avec son document. Compte une vue de la vitrine pour l'atelier. */
create function public.public_showcase_item(org_slug text, target_item uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.organizations := private.showcase_org(org_slug);
  i public.showcase_items;
begin
  if o.id is null then
    return null;
  end if;
  select * into i from public.showcase_items x where x.org_id = o.id and x.id = target_item and x.published_at is not null;
  if i.id is null then
    return null;
  end if;
  perform private.bump_activity(o.id, null, 'showcase_view', 1);
  return jsonb_build_object('slug', o.slug, 'workshop', o.name, 'item', private.showcase_item_json(i, true));
end $$;

/**
 * Modèle converti d'un fichier importé, pour un visiteur : seulement si un meuble PUBLIÉ de
 * cet atelier le contient. L'API n'en sert que les dérivés, jamais l'original (EF-24).
 */
create function public.public_showcase_asset(org_slug text, target_item uuid, target_asset uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.organizations := private.showcase_org(org_slug);
  a public.assets;
begin
  if o.id is null then
    return null;
  end if;
  select x.* into a from public.assets x
  where x.id = target_asset and x.org_id = o.id and x.status = 'ready'
    and exists (
      select 1 from public.showcase_items i, jsonb_each(i.document -> 'nodes') n
      where i.org_id = o.id and i.id = target_item and i.published_at is not null
        and n.value ->> 'kind' = 'asset' and n.value ->> 'assetId' = target_asset::text);
  if a.id is null then
    return null;
  end if;
  return private.asset_json(a);
end $$;

/* ── Demande de devis d'un visiteur ──────────────────────────────────────────────────── */

/**
 * Dépose une demande de devis. `selection` désigne, par partie, l'indice de la matière choisie
 * dans les options du meuble : tout indice hors liste est refusé, et c'est la matière RÉSOLUE
 * qui est enregistrée (la liste peut changer ensuite). Rend le jeton du lien de suivi, une
 * seule fois : la base n'en garde que l'empreinte.
 */
create function public.public_request_quote(
  org_slug text, target_item uuid, requester_name text, requester_email text, request_message text,
  space_width public.length_m, space_depth public.length_m, space_height public.length_m, selection jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.organizations := private.showcase_org(org_slug);
  i public.showcase_items;
  address text := lower(btrim(coalesce(requester_email, '')));
  resolved jsonb := '{}'::jsonb;
  part record;
  token text := encode(extensions.gen_random_bytes(24), 'hex');
  created public.quote_requests;
begin
  if o.id is null then
    raise exception 'showcase not found' using errcode = 'SF404';
  end if;
  select * into i from public.showcase_items x where x.org_id = o.id and x.id = target_item and x.published_at is not null;
  if i.id is null or not i.accept_quotes then
    raise exception 'item not found' using errcode = 'SF404';
  end if;
  -- Garde-fous de volume, en attendant le contrôle anti-robots : par adresse et par atelier.
  if (select count(*) from public.quote_requests q where q.org_id = o.id and q.email = address and q.created_at > now() - interval '1 day') >= 5
     or (select count(*) from public.quote_requests q where q.org_id = o.id and q.created_at > now() - interval '1 day') >= 200 then
    raise exception 'too many requests' using errcode = 'SF012';
  end if;
  if jsonb_typeof(coalesce(selection, '{}'::jsonb)) <> 'object' then
    raise exception 'invalid selection' using errcode = 'SF400';
  end if;
  for part in select key, value from jsonb_each(coalesce(selection, '{}'::jsonb)) loop
    if jsonb_typeof(part.value) <> 'number' or (part.value::text)::numeric <> floor((part.value::text)::numeric)
       or i.material_options -> part.key -> 'options' -> ((part.value::text)::integer) is null
       or (part.value::text)::integer < 0 then
      raise exception 'material is not offered for this part' using errcode = 'SF400';
    end if;
    resolved := resolved || jsonb_build_object(part.key, i.material_options -> part.key -> 'options' -> ((part.value::text)::integer));
  end loop;
  insert into public.quote_requests
    (org_id, item_id, name, email, message, space_width_m, space_depth_m, space_height_m, material_selection, token_hash)
  values (o.id, i.id, btrim(requester_name), address, coalesce(btrim(request_message), ''),
          space_width, space_depth, space_height, resolved, encode(sha256(convert_to(token, 'UTF8')), 'hex'))
  returning * into created;
  perform private.bump_activity(o.id, null, 'quote_request', 1);
  return jsonb_build_object('id', created.id, 'token', token, 'workshop', o.name, 'item', i.name,
    'ownerEmails', coalesce((select jsonb_agg(u.email) from public.memberships m join auth.users u on u.id = m.user_id
                             where m.org_id = o.id and m.role = 'owner' and u.email is not null), '[]'::jsonb));
end $$;

create function private.quote_json(q public.quote_requests)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', q.id, 'itemId', q.item_id,
    'itemName', (select i.name from public.showcase_items i where i.id = q.item_id),
    'itemDimensions', (select jsonb_build_object('width', i.width_m, 'depth', i.depth_m, 'height', i.height_m) from public.showcase_items i where i.id = q.item_id),
    'creationId', (select i.creation_id from public.showcase_items i where i.id = q.item_id),
    'name', q.name, 'email', q.email, 'message', q.message,
    'space', case when q.space_width_m is not null and q.space_depth_m is not null and q.space_height_m is not null
                  then jsonb_build_object('width', q.space_width_m, 'depth', q.space_depth_m, 'height', q.space_height_m) end,
    'materialSelection', q.material_selection, 'status', q.status, 'createdAt', q.created_at,
    'reply', case when q.replied_at is not null then jsonb_build_object(
      'message', coalesce(q.reply_message, ''), 'amount', coalesce(q.reply_amount, ''), 'leadTime', coalesce(q.reply_lead_time, ''),
      'validUntil', q.reply_valid_until, 'repliedAt', q.replied_at) end,
    'projectId', q.project_id);
$$;

/** Ce que le demandeur lit avec le jeton de son lien : sa demande et la réponse de l'atelier. */
create function public.public_quote(token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q public.quote_requests;
  o public.organizations;
begin
  select * into q from public.quote_requests x where x.token_hash = encode(sha256(convert_to(coalesce(token, ''), 'UTF8')), 'hex');
  if q.id is null then
    return null;
  end if;
  select * into o from public.organizations x where x.id = q.org_id and x.status = 'active';
  if o.id is null then
    return null;
  end if;
  return private.quote_json(q) - 'email' - 'creationId' || jsonb_build_object('slug', o.slug, 'workshop', o.name);
end $$;

/* ── Fonctions de l'atelier ──────────────────────────────────────────────────────────── */

create function private.member_item(target uuid)
returns public.showcase_items language plpgsql stable security definer set search_path = '' as $$
declare found public.showcase_items;
begin
  select * into found from public.showcase_items i where i.id = target;
  if found.id is null or not private.is_org_member(found.org_id) then
    raise exception 'item not found' using errcode = 'SF404';
  end if;
  return found;
end $$;

create function private.member_item_json(i public.showcase_items)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'creationId', i.creation_id, 'name', i.name, 'description', i.description,
    'dimensions', jsonb_build_object('width', i.width_m, 'depth', i.depth_m, 'height', i.height_m),
    'materialOptions', i.material_options, 'showDimensions', i.show_dimensions, 'acceptQuotes', i.accept_quotes,
    'publishedAt', i.published_at, 'creationRevision', i.creation_revision, 'updatedAt', i.updated_at,
    'newQuotes', (select count(*) from public.quote_requests q where q.item_id = i.id and q.status = 'new'));
$$;

/** Fiches de la vitrine de l'atelier, publiées ou non, et sa limite de meubles publiés. */
create function public.showcase_list(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return jsonb_build_object(
    'limit', (select o.showcase_limit from public.organizations o where o.id = target_org),
    'slug', (select o.slug from public.organizations o where o.id = target_org),
    'items', coalesce((select jsonb_agg(private.member_item_json(i) order by i.updated_at desc)
                       from public.showcase_items i where i.org_id = target_org), '[]'::jsonb));
end $$;

/**
 * Publie une création dans la vitrine, ou met à jour sa fiche : le document de la création, à
 * la révision mesurée par l'API, est copié et figé. La limite de meubles publiés de l'atelier
 * s'applique à une nouvelle publication, pas à la mise à jour d'un meuble déjà publié.
 */
create function public.publish_showcase_item(
  target_org uuid, target_creation text, expected_revision integer, item_name text, item_description text,
  width public.length_m, depth public.length_m, height public.length_m,
  options jsonb, with_dimensions boolean, with_quotes boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  source public.creations;
  existing public.showcase_items;
  saved public.showcase_items;
begin
  if not private.is_org_member(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  select * into source from public.creations c where c.org_id = target_org and c.id = target_creation;
  if source.id is null or source.deleted_at is not null then
    raise exception 'creation is missing' using errcode = 'SF002';
  end if;
  if source.revision <> expected_revision then
    raise exception 'creation changed since it was measured' using errcode = 'SF005';
  end if;
  -- Verrou sur l'organisation : deux publications simultanées ne dépassent pas la limite.
  perform 1 from public.organizations o where o.id = target_org for update;
  select * into existing from public.showcase_items i where i.org_id = target_org and i.creation_id = target_creation;
  if (existing.id is null or existing.published_at is null)
     and (select count(*) from public.showcase_items i where i.org_id = target_org and i.published_at is not null)
         >= (select o.showcase_limit from public.organizations o where o.id = target_org) then
    raise exception 'showcase limit reached' using errcode = 'SF010';
  end if;
  insert into public.showcase_items
    (org_id, creation_id, name, description, document, schema_version, sha256, creation_revision,
     width_m, depth_m, height_m, material_options, show_dimensions, accept_quotes, published_at, created_by)
  values (target_org, target_creation, btrim(item_name), coalesce(btrim(item_description), ''), source.document, source.schema_version,
          encode(sha256(convert_to(source.document::text, 'UTF8')), 'hex'), source.revision,
          width, depth, height, coalesce(options, '{}'::jsonb), with_dimensions, with_quotes, now(), (select auth.uid()))
  on conflict (org_id, creation_id) do update set
    name = excluded.name, description = excluded.description, document = excluded.document,
    schema_version = excluded.schema_version, sha256 = excluded.sha256, creation_revision = excluded.creation_revision,
    width_m = excluded.width_m, depth_m = excluded.depth_m, height_m = excluded.height_m,
    material_options = excluded.material_options, show_dimensions = excluded.show_dimensions,
    accept_quotes = excluded.accept_quotes, published_at = coalesce(public.showcase_items.published_at, now())
  returning * into saved;
  return private.member_item_json(saved);
end $$;

/** Retire un meuble de la vitrine. Sa fiche et ses demandes de devis restent à l'atelier. */
create function public.unpublish_showcase_item(target_item uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i public.showcase_items := private.member_item(target_item);
begin
  update public.showcase_items set published_at = null where id = i.id returning * into i;
  return private.member_item_json(i);
end $$;

create function public.quote_list(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return coalesce((select jsonb_agg(private.quote_json(q) order by q.created_at desc)
                   from public.quote_requests q where q.org_id = target_org), '[]'::jsonb);
end $$;

create function private.member_quote(target uuid)
returns public.quote_requests language plpgsql stable security definer set search_path = '' as $$
declare found public.quote_requests;
begin
  select * into found from public.quote_requests q where q.id = target;
  if found.id is null or not private.is_org_member(found.org_id) then
    raise exception 'quote not found' using errcode = 'SF404';
  end if;
  return found;
end $$;

/**
 * Réponse de l'artisan : un message, et s'il le veut un montant, un délai et une date de
 * validité. Rend la demande et un NOUVEAU jeton pour le lien envoyé au demandeur.
 */
create function public.reply_quote(target_quote uuid, reply text, amount text, lead_time text, valid_until date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q public.quote_requests := private.member_quote(target_quote);
  token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if char_length(btrim(coalesce(reply, ''))) < 1 then
    raise exception 'a reply is required' using errcode = 'SF400';
  end if;
  update public.quote_requests
    set reply_message = btrim(reply), reply_amount = nullif(btrim(coalesce(amount, '')), ''),
        reply_lead_time = nullif(btrim(coalesce(lead_time, '')), ''), reply_valid_until = valid_until,
        replied_at = now(), replied_by = (select auth.uid()), status = 'answered',
        token_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex')
    where id = q.id returning * into q;
  return jsonb_build_object('quote', private.quote_json(q), 'token', token,
                            'workshop', (select o.name from public.organizations o where o.id = q.org_id));
end $$;

/** Classe une demande sans y répondre, ou la rattache au projet ouvert pour ce client. */
create function public.update_quote(target_quote uuid, archive boolean, linked_project uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q public.quote_requests := private.member_quote(target_quote);
begin
  if linked_project is not null and not exists (select 1 from public.projects p where p.id = linked_project and p.org_id = q.org_id) then
    raise exception 'project not found' using errcode = 'SF404';
  end if;
  update public.quote_requests
    set status = case when archive then 'archived'::public.quote_status else status end,
        project_id = coalesce(linked_project, project_id)
    where id = q.id returning * into q;
  return private.quote_json(q);
end $$;

/* ── Droits : refus par défaut ───────────────────────────────────────────────────────── */

alter table public.showcase_items enable row level security;
alter table public.quote_requests enable row level security;
revoke all on public.showcase_items, public.quote_requests from anon, authenticated;

-- Un membre lit les fiches et les demandes de son atelier ; il n'écrit que par les fonctions.
grant select on public.showcase_items, public.quote_requests to authenticated;
create policy showcase_items_select_member on public.showcase_items for select to authenticated using (private.is_org_member(org_id));
create policy quote_requests_select_member on public.quote_requests for select to authenticated using (private.is_org_member(org_id));

revoke all on function
  private.showcase_items_before_update(), private.showcase_org(text), private.showcase_item_json(public.showcase_items, boolean), private.quote_json(public.quote_requests),
  private.member_item(uuid), private.member_item_json(public.showcase_items), private.member_quote(uuid),
  public.public_showcase(text), public.public_showcase_item(text, uuid), public.public_showcase_asset(text, uuid, uuid),
  public.public_request_quote(text, uuid, text, text, text, public.length_m, public.length_m, public.length_m, jsonb),
  public.public_quote(text), public.showcase_list(uuid),
  public.publish_showcase_item(uuid, text, integer, text, text, public.length_m, public.length_m, public.length_m, jsonb, boolean, boolean),
  public.unpublish_showcase_item(uuid), public.quote_list(uuid), public.reply_quote(uuid, text, text, text, date),
  public.update_quote(uuid, boolean, uuid)
  from public, anon, authenticated;

grant execute on function
  public.showcase_list(uuid),
  public.publish_showcase_item(uuid, text, integer, text, text, public.length_m, public.length_m, public.length_m, jsonb, boolean, boolean),
  public.unpublish_showcase_item(uuid), public.quote_list(uuid), public.reply_quote(uuid, text, text, text, date),
  public.update_quote(uuid, boolean, uuid)
  to authenticated;

-- Lecture et demande publiques : sans session. Ces quatre fonctions sont les seules portes du visiteur.
grant execute on function
  public.public_showcase(text), public.public_showcase_item(text, uuid), public.public_showcase_asset(text, uuid, uuid),
  public.public_request_quote(text, uuid, text, text, text, public.length_m, public.length_m, public.length_m, jsonb),
  public.public_quote(text)
  to anon, authenticated;
