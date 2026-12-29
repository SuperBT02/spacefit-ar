-- Matières de l'atelier (décembre 2026). L'artisan compose sa palette dans la bibliothèque de
-- la plateforme : ce sont les seules matières qu'il peut proposer au client sur un meuble publié.
--
-- La base ne garde que la clé de la matière (`hetre`, `marbre-beige-veine`…) et un nom
-- personnalisé. Le rendu d'une matière appartient au moteur : rien ici ne le décrit.
-- Une palette vide ne restreint rien : l'atelier n'a pas encore fait son choix.

create table public.org_materials (
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- Même forme que `materialRefSchema` des contrats.
  material text not null check (material ~ '^[a-zA-Z0-9][a-zA-Z0-9-]{0,39}$'),
  -- Nom donné par l'atelier (« Hêtre vapeur »). Vide : celui de la bibliothèque.
  label text check (label is null or char_length(label) between 1 and 40),
  position integer not null,
  created_at timestamptz not null default now(),
  primary key (org_id, material)
);

alter table public.org_materials enable row level security;
revoke all on public.org_materials from anon, authenticated;
-- Un membre lit la palette de son atelier ; il ne l'écrit que par la fonction.
grant select on public.org_materials to authenticated;
create policy org_materials_select_member on public.org_materials for select to authenticated using (private.is_org_member(org_id));

create function private.org_materials_json(target_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('material', m.material, 'label', m.label) order by m.position), '[]'::jsonb)
  from public.org_materials m where m.org_id = target_org;
$$;

/** Palette de l'atelier, pour ses membres, dans l'ordre choisi. */
create function public.workshop_materials(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return private.org_materials_json(target_org);
end $$;

/**
 * Remplace la palette par la liste reçue : `[{ "material": "hetre", "label": null }, …]`,
 * 80 matières au plus, sans doublon. L'API a déjà vérifié que chaque clé existe dans la
 * bibliothèque ; la base, elle, tient la forme et l'appartenance à l'atelier.
 */
create function public.set_workshop_materials(target_org uuid, items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 80 then
    raise exception 'invalid palette' using errcode = 'SF400';
  end if;
  if (select count(distinct entry ->> 'material') from jsonb_array_elements(items) entry) <> jsonb_array_length(items) then
    raise exception 'duplicate material' using errcode = 'SF400';
  end if;
  delete from public.org_materials m where m.org_id = target_org;
  insert into public.org_materials (org_id, material, label, position)
  select target_org, entry ->> 'material', nullif(btrim(coalesce(entry ->> 'label', '')), ''), position
  from jsonb_array_elements(items) with ordinality as list(entry, position);
  return private.org_materials_json(target_org);
end $$;

revoke all on function private.org_materials_json(uuid), public.workshop_materials(uuid), public.set_workshop_materials(uuid, jsonb) from public, anon;
grant execute on function public.workshop_materials(uuid), public.set_workshop_materials(uuid, jsonb) to authenticated;

/* ── La publication respecte la palette ──────────────────────────────────────────────── */

create or replace function public.publish_showcase_item(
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
  -- Palette de l'atelier : dès qu'elle existe, une matière proposée au client doit en venir.
  -- La première option de chaque partie est la matière du meuble lui-même : elle passe toujours.
  if exists (select 1 from public.org_materials m where m.org_id = target_org)
     and exists (
       select 1
       from jsonb_each(coalesce(options, '{}'::jsonb)) part,
            jsonb_array_elements(part.value -> 'options') with ordinality as opt(ref, position)
       where opt.position > 1
         and not exists (select 1 from public.org_materials m where m.org_id = target_org and m.material = opt.ref ->> 'material'))
  then
    raise exception 'material outside the workshop palette' using errcode = 'SF014';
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
