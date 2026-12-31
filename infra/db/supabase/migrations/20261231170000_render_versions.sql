-- Phase 5 : un rendu réussi peut être joint à une version figée d'un projet, pour que le client
-- invité le voie. L'image doit montrer le meuble de la version : la jonction est refusée si les
-- cotes du rendu ne sont pas celles de la version, à 1 mm près.
--
-- Le client invité n'a toujours aucune politique sur les tables : il passe par `guest_renders`
-- et `guest_render`, qui vérifient son invitation et ne rendent que les rendus joints à la
-- dernière version figée d'une variante de SON projet.

alter table public.renders
  add column version_id uuid references public.document_versions (id) on delete set null;
create index renders_version_idx on public.renders (version_id) where version_id is not null;
grant select (version_id) on public.renders to authenticated;

create or replace function private.render_json(r public.renders)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'label', r.label, 'recipe', r.recipe,
    'dimensions', jsonb_build_object('width', r.width_m, 'depth', r.depth_m, 'height', r.height_m),
    'state', r.state, 'error', r.error, 'sizeBytes', r.output_bytes, 'versionId', r.version_id,
    'createdAt', r.created_at, 'finishedAt', r.finished_at);
$$;

/**
 * Joint un rendu réussi à une version figée du même atelier, ou l'en détache (`null`).
 * Refusé si les cotes du rendu ne sont pas celles de la version.
 */
create function public.attach_render(target_render uuid, target_version uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.renders;
  v public.document_versions;
begin
  select * into r from public.renders x where x.id = target_render for update;
  if r.id is null or not private.is_org_member(r.org_id) then
    raise exception 'render not found' using errcode = 'SF404';
  end if;
  if target_version is not null then
    select * into v from public.document_versions x where x.id = target_version and x.org_id = r.org_id;
    if v.id is null then
      raise exception 'version not found' using errcode = 'SF404';
    end if;
    if r.state <> 'succeeded' then
      raise exception 'render is not ready' using errcode = 'SF003';
    end if;
    if greatest(abs(r.width_m - v.width_m), abs(r.depth_m - v.depth_m), abs(r.height_m - v.height_m)) > 0.001 then
      raise exception 'render dimensions differ from the version' using errcode = 'SF018';
    end if;
  end if;
  update public.renders set version_id = target_version where id = r.id returning * into r;
  return private.render_json(r);
end $$;

/** Versions qu'un client invité voit : la dernière version figée de chaque variante de son projet. */
create function private.shown_versions(target_project uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select d.id
  from public.variants v
  join lateral (select x.id from public.document_versions x where x.variant_id = v.id order by x.number desc limit 1) d on true
  where v.project_id = target_project;
$$;

/** Rendus que le client invité peut voir dans son projet. `null` sans invitation valable. */
create function public.guest_renders(target_project uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  guest public.project_guests := private.guest_access(target_project);
begin
  if guest.id is null then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'versionId', r.version_id, 'recipe', r.recipe,
      'dimensions', jsonb_build_object('width', r.width_m, 'depth', r.depth_m, 'height', r.height_m),
      'sizeBytes', r.output_bytes, 'createdAt', r.created_at) order by r.created_at desc)
    from public.renders r
    where r.state = 'succeeded' and r.version_id in (select private.shown_versions(guest.project_id))), '[]'::jsonb);
end $$;

/** Clé de l'image d'un rendu visible par le client invité, pour que l'API signe le lien. `null` sinon. */
create function public.guest_render(target_project uuid, target_render uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  guest public.project_guests := private.guest_access(target_project);
  r public.renders;
begin
  if guest.id is null then
    return null;
  end if;
  select * into r from public.renders x
    where x.id = target_render and x.state = 'succeeded' and x.version_id in (select private.shown_versions(guest.project_id));
  if r.id is null then
    return null;
  end if;
  return jsonb_build_object('outputKey', r.output_key, 'sizeBytes', r.output_bytes);
end $$;

revoke all on function
  private.shown_versions(uuid), public.attach_render(uuid, uuid), public.guest_renders(uuid), public.guest_render(uuid, uuid)
  from public, anon;
revoke all on function private.shown_versions(uuid) from authenticated;
grant execute on function public.attach_render(uuid, uuid), public.guest_renders(uuid), public.guest_render(uuid, uuid) to authenticated;
