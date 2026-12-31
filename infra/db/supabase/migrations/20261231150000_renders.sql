-- Phase 5 : rendus photoréalistes (EF-34). Un rendu réserve une unité sur la limite de l'atelier
-- à sa création ; il la garde s'il réussit et la rend s'il échoue ou dépasse son échéance : un
-- rendu échoué ne consomme pas le quota. Son coût réel (secondes de calcul) entre dans la dépense
-- du mois, face au même plafond que l'assistant.
--
-- Rien ne s'écrit directement dans `renders`, même par un membre : `create_render` réserve,
-- `start_render` lance une fois le modèle envoyé et tire le secret à usage unique du rendu, puis
-- `render_report` écrit le résultat avec ce secret, que seul le worker reçoit. Les clés de
-- stockage (modèle envoyé, image rendue) sont calculées ici, jamais reçues de la requête.

create type public.render_state as enum ('queued', 'succeeded', 'failed', 'expired');

create table public.renders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- Nom du meuble rendu, pour le retrouver dans la liste.
  label text not null check (char_length(btrim(label)) between 1 and 120),
  -- Recette de rendu validée par l'API : des choix dans des listes, aucun code.
  recipe jsonb not null,
  -- Cotes hors tout attendues, en mètres : le worker remesure le modèle et refuse s'il diffère.
  width_m public.length_m not null,
  depth_m public.length_m not null,
  height_m public.length_m not null,
  state public.render_state not null default 'queued',
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 120),
  -- Empreinte SHA-256 du secret remis au worker. Le secret lui-même n'est pas stocké.
  callback_hash text not null,
  deadline_at timestamptz not null,
  -- Posé par `start_render` : avant, le modèle n'est pas encore envoyé et aucun résultat n'est accepté.
  started_at timestamptz,
  input_key text not null,
  output_key text not null,
  output_bytes bigint check (output_bytes is null or output_bytes > 0),
  compute_seconds numeric(10, 2) not null default 0 check (compute_seconds >= 0),
  cost_usd numeric(10, 6) not null default 0 check (cost_usd between 0 and 100),
  error text not null default '' check (char_length(error) <= 400),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (org_id, idempotency_key)
);
create index renders_org_idx on public.renders (org_id, created_at desc);
create index renders_month_idx on public.renders (created_at);

alter table public.renders enable row level security;
revoke all on public.renders from anon, authenticated;
-- Un membre lit les rendus de son atelier, sans l'empreinte du secret. Il n'écrit rien.
grant select (id, org_id, label, recipe, width_m, depth_m, height_m, state, error, output_bytes, created_by, created_at, finished_at)
  on public.renders to authenticated;
create policy renders_select_member on public.renders for select to authenticated using (private.is_org_member(org_id));

/* ── Plafond commun et usage ─────────────────────────────────────────────────────────── */

-- La dépense du mois additionne désormais l'assistant et les rendus.
create or replace function private.ai_spent_this_month()
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(t.cost_usd) from public.ai_tasks t where t.created_at >= date_trunc('month', now())), 0)
       + coalesce((select sum(r.cost_usd) from public.renders r where r.created_at >= date_trunc('month', now())), 0);
$$;

create function private.render_used(target_org uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.renders r
  where r.org_id = target_org and r.state in ('queued', 'succeeded') and r.created_at >= date_trunc('month', now());
$$;

/** Un rendu resté sans réponse après son échéance est clos, et son unité rendue. */
create function private.expire_renders(target_org uuid)
returns void language sql security definer set search_path = '' as $$
  update public.renders r set state = 'expired', finished_at = now(), error = 'deadline exceeded'
  where r.org_id = target_org and r.state = 'queued' and r.deadline_at < now();
$$;

create function private.render_json(r public.renders)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'label', r.label, 'recipe', r.recipe,
    'dimensions', jsonb_build_object('width', r.width_m, 'depth', r.depth_m, 'height', r.height_m),
    'state', r.state, 'error', r.error, 'sizeBytes', r.output_bytes,
    'createdAt', r.created_at, 'finishedAt', r.finished_at);
$$;

/** Usage des rendus pour l'atelier de l'appelant. `null` s'il n'en est pas membre. Aucun montant. */
create function public.render_usage(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return jsonb_build_object(
    'limit', (select o.render_limit from public.organizations o where o.id = target_org),
    'used', private.render_used(target_org),
    'paused', private.ai_paused(),
    'resumesAt', date_trunc('month', now()) + interval '1 month');
end $$;

/**
 * Crée un rendu et réserve son unité. Rend `{ render, inputKey }` : l'API signe alors le lien
 * d'envoi du modèle. `render` est vide si cette demande a déjà été traitée (même clé
 * d'idempotence). Sans `start_render` dans les 30 minutes, le rendu est clos et l'unité rendue.
 */
create function public.create_render(
  target_org uuid, idem text, render_label text, render_recipe jsonb,
  width public.length_m, depth public.length_m, height public.length_m)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid := gen_random_uuid();
  secret text := encode(extensions.gen_random_bytes(32), 'hex');
  created public.renders;
begin
  if not private.is_org_member(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  if exists (select 1 from public.renders r where r.org_id = target_org and r.idempotency_key = idem) then
    return jsonb_build_object('render', null);
  end if;
  if render_recipe is null or jsonb_typeof(render_recipe) <> 'object' then
    raise exception 'invalid recipe' using errcode = 'SF400';
  end if;
  -- Verrou sur l'organisation : deux demandes simultanées ne dépassent pas la limite.
  perform 1 from public.organizations o where o.id = target_org for update;
  perform private.expire_renders(target_org);
  if private.ai_paused() then
    raise exception 'renders paused' using errcode = 'SF016';
  end if;
  if private.render_used(target_org) >= (select o.render_limit from public.organizations o where o.id = target_org) then
    raise exception 'render quota reached' using errcode = 'SF017';
  end if;
  insert into public.renders (id, org_id, label, recipe, width_m, depth_m, height_m, idempotency_key, callback_hash, deadline_at, input_key, output_key, created_by)
  values (new_id, target_org, btrim(render_label), render_recipe, width, depth, height, idem,
          encode(sha256(convert_to(secret, 'UTF8')), 'hex'), now() + interval '30 minutes',
          'org/' || target_org || '/renders/' || new_id || '/model.glb',
          'org/' || target_org || '/renders/' || new_id || '/image.png', (select auth.uid()))
  returning * into created;
  -- Le secret tiré ici n'est remis à personne : seul celui de `start_render` ouvre le résultat.
  return jsonb_build_object('render', private.render_json(created), 'inputKey', created.input_key);
end $$;

/**
 * Le modèle est envoyé : lance le rendu, une seule fois. Tire le secret du worker et rend
 * `{ render, secret, inputKey, outputKey, deadlineAt }`. Le worker a 20 minutes pour répondre.
 */
create function public.start_render(target_render uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  secret text := encode(extensions.gen_random_bytes(32), 'hex');
  r public.renders;
begin
  select * into r from public.renders x where x.id = target_render for update;
  if r.id is null or not private.is_org_member(r.org_id) then
    raise exception 'render not found' using errcode = 'SF404';
  end if;
  if r.state <> 'queued' or r.started_at is not null or r.deadline_at < now() then
    raise exception 'render cannot start' using errcode = 'SF003';
  end if;
  update public.renders
    set callback_hash = encode(sha256(convert_to(secret, 'UTF8')), 'hex'), started_at = now(), deadline_at = now() + interval '20 minutes'
    where id = r.id returning * into r;
  return jsonb_build_object('render', private.render_json(r), 'secret', secret,
                            'inputKey', r.input_key, 'outputKey', r.output_key, 'deadlineAt', r.deadline_at);
end $$;

/** Rendus de l'atelier, du plus récent au plus ancien. `null` si l'appelant n'en est pas membre. */
create function public.list_renders(target_org uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  perform private.expire_renders(target_org);
  return coalesce((
    select jsonb_agg(private.render_json(r) order by r.created_at desc)
    from (select * from public.renders x where x.org_id = target_org order by x.created_at desc limit 60) r), '[]'::jsonb);
end $$;

/** Un rendu de l'atelier de l'appelant, avec ses clés de stockage pour l'API. `null` sinon. */
create function public.member_render(target_render uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.renders;
begin
  select * into r from public.renders x where x.id = target_render;
  if r.id is null or not private.is_org_member(r.org_id) then
    return null;
  end if;
  return jsonb_build_object('render', private.render_json(r), 'orgId', r.org_id, 'inputKey', r.input_key, 'outputKey', r.output_key);
end $$;

/**
 * Résultat d'un rendu, écrit sans session avec le secret du rendu. Réussi : l'unité reste
 * comptée. Échoué : elle est rendue (EF-34). Le coût réel est gardé dans les deux cas.
 * `result` : `{ reason, computeSeconds, costUsd, outputBytes }`.
 */
create function public.render_report(target_render uuid, secret text, succeeded boolean, result jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  r public.renders;
begin
  select * into r from public.renders x where x.id = target_render for update;
  if r.id is null or r.callback_hash <> encode(sha256(convert_to(coalesce(secret, ''), 'UTF8')), 'hex') then
    raise exception 'render not found' using errcode = 'SF404';
  end if;
  if r.started_at is null then
    raise exception 'render not found' using errcode = 'SF404';
  end if;
  if r.state <> 'queued' then
    return 'duplicate';
  end if;
  if r.deadline_at < now() then
    perform private.expire_renders(r.org_id);
    return 'expired';
  end if;
  update public.renders
    set state = case when succeeded then 'succeeded' else 'failed' end::public.render_state,
        finished_at = now(),
        error = case when succeeded then '' else left(coalesce(result ->> 'reason', 'failed'), 400) end,
        output_bytes = case when succeeded then nullif(greatest(coalesce((result ->> 'outputBytes')::bigint, 0), 0), 0) end,
        compute_seconds = least(greatest(coalesce((result ->> 'computeSeconds')::numeric, 0), 0), 86400),
        cost_usd = least(greatest(coalesce((result ->> 'costUsd')::numeric, 0), 0), 100)
    where id = r.id;
  return 'ok';
end $$;

/* ── Administrateur : la dépense et l'usage comptent aussi les rendus ────────────────── */

create or replace function public.admin_ai_budget()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'ceilingUsd', (select b.ai_ceiling_usd from private.platform_budget b),
    'spentUsd', round(private.ai_spent_this_month(), 2),
    'paused', private.ai_paused(),
    'resumesAt', date_trunc('month', now()) + interval '1 month',
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', o.name, 'status', o.status,
        'assistantLimit', o.assistant_limit, 'renderLimit', o.render_limit,
        'assistantUsed', private.assistant_used(o.id),
        'renderUsed', private.render_used(o.id),
        'failed', (select count(*) from public.ai_tasks t where t.org_id = o.id and t.state = 'released' and t.created_at >= date_trunc('month', now()))
                + (select count(*) from public.renders r where r.org_id = o.id and r.state in ('failed', 'expired') and r.created_at >= date_trunc('month', now())),
        'costUsd', round(
          coalesce((select sum(t.cost_usd) from public.ai_tasks t where t.org_id = o.id and t.created_at >= date_trunc('month', now())), 0)
          + coalesce((select sum(r.cost_usd) from public.renders r where r.org_id = o.id and r.created_at >= date_trunc('month', now())), 0), 2))
        order by o.name)
      from public.organizations o), '[]'::jsonb));
end $$;

revoke all on function
  private.render_used(uuid), private.expire_renders(uuid), private.render_json(public.renders),
  public.render_usage(uuid), public.create_render(uuid, text, text, jsonb, public.length_m, public.length_m, public.length_m),
  public.start_render(uuid), public.list_renders(uuid), public.member_render(uuid), public.render_report(uuid, text, boolean, jsonb)
  from public, anon;
revoke all on function private.render_used(uuid), private.expire_renders(uuid) from authenticated;
grant execute on function private.render_json(public.renders) to authenticated;
grant execute on function
  public.render_usage(uuid), public.create_render(uuid, text, text, jsonb, public.length_m, public.length_m, public.length_m),
  public.start_render(uuid), public.list_renders(uuid), public.member_render(uuid)
  to authenticated;
-- Le worker n'a pas de session : le secret du rendu est sa seule preuve.
grant execute on function public.render_report(uuid, text, boolean, jsonb) to anon, authenticated;
