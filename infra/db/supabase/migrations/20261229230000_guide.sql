-- Guide de première connexion (décembre 2026). À sa première connexion, un artisan voit un
-- accueil, puis chaque page lui montre une fois ce qu'elle contient. Ce qui est vu ou ignoré
-- se garde ici, avec son adhésion à l'atelier : le guide ne revient pas sur un autre appareil.
--
-- La base ne connaît pas la liste des pages : elle tient la forme d'une clé et l'appartenance.
-- L'API valide la clé contre la liste des contrats (`GUIDE_PAGES`).

create table public.guide_states (
  org_id uuid not null,
  user_id uuid not null,
  -- Guides vus ou ignorés (`welcome`, `studio`…).
  seen text[] not null default '{}' check (cardinality(seen) <= 40),
  -- « Ne plus afficher le guide ».
  stopped boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id),
  -- L'état disparaît avec l'adhésion.
  foreign key (org_id, user_id) references public.memberships (org_id, user_id) on delete cascade
);

alter table public.guide_states enable row level security;
revoke all on public.guide_states from anon, authenticated;
-- Chacun lit son propre état, dans un atelier actif ; il ne l'écrit que par la fonction.
grant select on public.guide_states to authenticated;
create policy guide_states_select_own on public.guide_states for select to authenticated
  using (user_id = (select auth.uid()) and private.is_org_member(org_id));

-- Les comptes qui existent déjà connaissent l'application : ils ne voient pas le guide.
insert into public.guide_states (org_id, user_id, stopped)
select m.org_id, m.user_id, true from public.memberships m;

create function private.guide_json(target_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('seen', to_jsonb(g.seen), 'stopped', g.stopped)
     from public.guide_states g where g.org_id = target_org and g.user_id = (select auth.uid())),
    jsonb_build_object('seen', '[]'::jsonb, 'stopped', false));
$$;

/** État du guide de l'appelant dans cet atelier. `null` s'il n'en est pas membre. */
create function public.my_guide(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return private.guide_json(target_org);
end $$;

/**
 * Fait avancer le guide de l'appelant : `seen` note une page vue ou ignorée, `stop` arrête
 * tout le guide, `restart` le remet à zéro (« Revoir le guide »). Rend le nouvel état.
 */
create function public.update_guide(target_org uuid, what text, page text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if not private.is_org_member(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  if what = 'seen' then
    if page is null or page !~ '^[a-z][a-z0-9-]{0,39}$' then
      raise exception 'invalid guide page' using errcode = 'SF400';
    end if;
    insert into public.guide_states (org_id, user_id, seen) values (target_org, me, array[page])
    on conflict (org_id, user_id) do update
      set seen = case when page = any (public.guide_states.seen) then public.guide_states.seen
                      else public.guide_states.seen || page end,
          updated_at = now();
  elsif what = 'stop' then
    insert into public.guide_states (org_id, user_id, stopped) values (target_org, me, true)
    on conflict (org_id, user_id) do update set stopped = true, updated_at = now();
  elsif what = 'restart' then
    insert into public.guide_states (org_id, user_id) values (target_org, me)
    on conflict (org_id, user_id) do update set seen = '{}', stopped = false, updated_at = now();
  else
    raise exception 'invalid guide action' using errcode = 'SF400';
  end if;
  return private.guide_json(target_org);
end $$;

revoke all on function private.guide_json(uuid), public.my_guide(uuid), public.update_guide(uuid, text, text) from public, anon;
grant execute on function public.my_guide(uuid), public.update_guide(uuid, text, text) to authenticated;

/* ── Client invité : une seule carte, retenue avec son invitation ────────────────────── */

alter table public.project_guests add column guide_seen_at timestamptz;

/**
 * La carte d'accueil du client a-t-elle déjà été vue ? Avec `mark`, elle est notée vue.
 * `null` sans invitation valide : comme pour le reste, rien ne dit si le projet existe.
 */
create function public.guest_guide(target_project uuid, mark boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  guest public.project_guests := private.guest_access(target_project);
begin
  if guest.id is null then
    return null;
  end if;
  if mark and guest.guide_seen_at is null then
    update public.project_guests g set guide_seen_at = now() where g.id = guest.id;
    return true;
  end if;
  return guest.guide_seen_at is not null;
end $$;

revoke all on function public.guest_guide(uuid, boolean) from public, anon;
grant execute on function public.guest_guide(uuid, boolean) to authenticated;
