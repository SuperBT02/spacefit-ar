-- La marque de l'atelier accompagne aussi l'espace du client invité (EF-41). `guest_project` rend
-- en plus l'adresse de l'atelier et sa marque : deux couleurs et la version du logo, rien d'autre.
-- Le logo se lit par la route publique de la vitrine ; aucune table ne s'ouvre au client.

create or replace function public.guest_project(target_project uuid)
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
    'organization', (select jsonb_build_object('name', o.name, 'slug', o.slug, 'brand', private.brand_json(o))
      from public.organizations o where o.id = p.org_id),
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
