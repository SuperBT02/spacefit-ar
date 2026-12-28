-- Phase SaaS 3 : fichiers CAO importés, leurs dérivés, les jobs de conversion et le quota
-- (EF-20 à EF-24, EF-34).
--
-- Principes :
--   * chaque table porte `org_id`, la RLS est en refus par défaut ;
--   * un membre LIT les tables de son organisation et n'y écrit jamais directement : tout
--     passe par les fonctions de ce fichier, qui tiennent l'enchaînement
--     (envoi → analyse → confirmation des cotes → conversion → rapport) ;
--   * le convertisseur n'a aucun accès à la base. Il rend son résultat à l'API avec le secret
--     à usage unique de SON job ; seule l'empreinte de ce secret est stockée ici ;
--   * un job a une clé d'idempotence, une durée maximale, et un quota réservé puis confirmé
--     ou rendu. Un échec ne débite rien (EF-34) ;
--   * l'original n'est jamais réécrit : sa clé est fixée à la création (EF-24).

create type public.asset_format as enum ('step', 'glb', 'obj', 'stl', 'fbx');
create type public.asset_status as enum (
  'uploading', 'analysing', 'needs_confirmation', 'converting', 'ready', 'rejected', 'failed'
);
-- Niveau d'édition (docs/ARCHITECTURE.md §10.4) : B « solide » ou C « maillage ».
create type public.asset_editability as enum ('solid', 'mesh');
create type public.asset_front as enum ('front', 'right', 'back', 'left');
create type public.derivative_kind as enum ('preview', 'web', 'mobile', 'usdz');
create type public.job_kind as enum ('cad_analysis', 'cad_conversion');
create type public.job_status as enum ('queued', 'succeeded', 'failed', 'expired');
create type public.usage_kind as enum ('conversion');
create type public.usage_state as enum ('reserved', 'confirmed', 'released');

/* ── Tables ──────────────────────────────────────────────────────────────────────────── */

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  format public.asset_format not null,
  -- 200 Mo au plus (décision du 28/12/2026).
  size_bytes bigint not null check (size_bytes between 1 and 209715200),
  -- Clé de l'original dans le stockage, sous `org/{org_id}/`. Jamais modifiée (EF-24).
  original_key text not null,
  status public.asset_status not null default 'uploading',
  -- Empreinte SHA-256 de l'original, calculée par l'analyse.
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  -- Ce que l'analyse a lu : unité déclarée, cotes brutes, pièces, face proposée.
  analysis jsonb,
  -- Ce que l'artisan a confirmé (EF-21) : mètres par unité du fichier, face avant, type de meuble.
  unit_scale numeric check (unit_scale > 0),
  front public.asset_front,
  furniture_kind text not null default '' check (char_length(furniture_kind) <= 40),
  -- Cotes hors-tout : confirmées par l'artisan, puis mesurées sur le modèle converti.
  width_m public.length_m,
  depth_m public.length_m,
  height_m public.length_m,
  editability public.asset_editability,
  -- Rapport de fidélité (EF-22), ou explication d'un refus.
  report jsonb,
  rejection text check (char_length(rejection) <= 40),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);
create index assets_org_idx on public.assets (org_id, created_at desc);

create table public.asset_derivatives (
  org_id uuid not null,
  asset_id uuid not null,
  kind public.derivative_kind not null,
  key text not null,
  size_bytes bigint not null check (size_bytes > 0),
  triangles integer not null check (triangles >= 0),
  -- Écart maximal mesuré face à l'original, en mètres. Vide pour l'aperçu d'analyse.
  max_deviation_m numeric(9, 6) check (max_deviation_m >= 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  primary key (asset_id, kind),
  foreign key (org_id, asset_id) references public.assets (org_id, id) on delete cascade
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  asset_id uuid not null,
  kind public.job_kind not null,
  status public.job_status not null default 'queued',
  -- Fournie par l'API : rejouer la même demande ne crée pas un second job.
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 120),
  -- Empreinte SHA-256 du secret remis au convertisseur. Le secret lui-même n'est pas stocké.
  callback_hash text not null,
  deadline_at timestamptz not null,
  error text not null default '' check (char_length(error) <= 400),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (org_id, idempotency_key),
  unique (org_id, id),
  foreign key (org_id, asset_id) references public.assets (org_id, id) on delete cascade
);
create index jobs_asset_idx on public.jobs (asset_id, created_at desc);
create index jobs_queued_idx on public.jobs (deadline_at) where status = 'queued';

create table public.usage_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  kind public.usage_kind not null,
  quantity numeric(10, 2) not null default 1 check (quantity > 0),
  state public.usage_state not null default 'reserved',
  job_id uuid not null unique,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  foreign key (org_id, job_id) references public.jobs (org_id, id) on delete cascade
);
create index usage_entries_org_idx on public.usage_entries (org_id, kind, created_at);

/* ── Réglages ────────────────────────────────────────────────────────────────────────── */

-- Conversions par organisation et par mois. Valeur unique tant que les plans n'existent pas
-- (phase 4) : elle protège le budget de calcul, pas un tarif.
create function private.conversion_quota() returns integer language sql immutable set search_path = '' as $$ select 50 $$;
create function private.max_assets_per_org() returns integer language sql immutable set search_path = '' as $$ select 500 $$;

/* ── Lecture ─────────────────────────────────────────────────────────────────────────── */

create function private.asset_json(a public.assets)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'name', a.name, 'format', a.format, 'sizeBytes', a.size_bytes, 'status', a.status,
    'sha256', a.sha256, 'analysis', a.analysis, 'unitScale', a.unit_scale, 'front', a.front,
    'furnitureKind', a.furniture_kind,
    'dimensions', case when a.width_m is null then null
      else jsonb_build_object('width', a.width_m, 'depth', a.depth_m, 'height', a.height_m) end,
    'editability', a.editability, 'report', a.report, 'rejection', a.rejection,
    'originalKey', a.original_key,
    'derivatives', (select coalesce(jsonb_agg(jsonb_build_object(
        'kind', d.kind, 'key', d.key, 'sizeBytes', d.size_bytes, 'triangles', d.triangles,
        'maxDeviationM', d.max_deviation_m, 'sha256', d.sha256) order by d.kind), '[]'::jsonb)
      from public.asset_derivatives d where d.asset_id = a.id),
    'deadlineAt', (select max(j.deadline_at) from public.jobs j where j.asset_id = a.id and j.status = 'queued'),
    'createdAt', a.created_at, 'updatedAt', a.updated_at);
$$;
grant execute on function private.asset_json(public.assets) to authenticated;

create function private.member_asset(target uuid)
returns public.assets language plpgsql stable security definer set search_path = '' as $$
declare found public.assets;
begin
  select * into found from public.assets a where a.id = target;
  if found.id is null or not private.is_org_member(found.org_id) then
    raise exception 'asset not found' using errcode = 'SF404';
  end if;
  return found;
end $$;

create function private.derivative_key(a public.assets, kind public.derivative_kind)
returns text language sql immutable set search_path = '' as $$
  select 'org/' || a.org_id || '/assets/' || a.id || '/' || kind || case when kind = 'usdz' then '.usdz' else '.glb' end;
$$;

/* ── Échéance des jobs ───────────────────────────────────────────────────────────────── */

-- Un job resté sans réponse après sa durée maximale est clos : le fichier passe en échec et le
-- quota réservé est rendu.
create function private.expire_jobs(target_org uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare expired integer;
begin
  with closed as (
    update public.jobs j set status = 'expired', finished_at = now(), error = 'deadline exceeded'
    where j.org_id = target_org and j.status = 'queued' and j.deadline_at < now()
    returning j.id, j.asset_id
  ), freed as (
    update public.usage_entries u set state = 'released', settled_at = now()
    from closed where u.job_id = closed.id and u.state = 'reserved'
  ), failed as (
    update public.assets a set status = 'failed', rejection = 'timeout', updated_at = now()
    from closed where a.id = closed.asset_id and a.status in ('analysing', 'converting')
  )
  select count(*) into expired from closed;
  return expired;
end $$;

create function public.asset_list(target_org uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return '[]'::jsonb;
  end if;
  perform private.expire_jobs(target_org);
  return (select coalesce(jsonb_agg(private.asset_json(a) order by a.created_at desc), '[]'::jsonb)
          from public.assets a where a.org_id = target_org);
end $$;

create function public.asset_detail(target_org uuid, target_asset uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  perform private.expire_jobs(target_org);
  return (select private.asset_json(a) from public.assets a where a.org_id = target_org and a.id = target_asset);
end $$;

/** Conversions du mois en cours : celles en attente et celles réussies comptent. */
create function public.asset_usage(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return jsonb_build_object(
    'limit', private.conversion_quota(),
    'used', (select coalesce(sum(u.quantity), 0) from public.usage_entries u
             where u.org_id = target_org and u.kind = 'conversion' and u.state in ('reserved', 'confirmed')
               and u.created_at >= date_trunc('month', now())));
end $$;

/* ── Enchaînement ────────────────────────────────────────────────────────────────────── */

/** Déclare un fichier à envoyer. La clé de l'original est fixée ici, une fois pour toutes. */
create function public.create_asset(target_org uuid, file_name text, file_format public.asset_format, file_size bigint)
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
  insert into public.assets (id, org_id, name, format, size_bytes, original_key, created_by)
  values (new_id, target_org, btrim(file_name), file_format, file_size,
          'org/' || target_org || '/assets/' || new_id || '/original.' || file_format, (select auth.uid()))
  returning * into created;
  return private.asset_json(created);
end $$;

create function private.new_job(a public.assets, job_kind public.job_kind, idem text, max_duration interval)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  secret text := encode(extensions.gen_random_bytes(32), 'hex');
  created public.jobs;
begin
  insert into public.jobs (org_id, asset_id, kind, idempotency_key, callback_hash, deadline_at, created_by)
  values (a.org_id, a.id, job_kind, idem, encode(sha256(convert_to(secret, 'UTF8')), 'hex'), now() + max_duration, (select auth.uid()))
  returning * into created;
  return jsonb_build_object('id', created.id, 'kind', created.kind, 'secret', secret, 'deadlineAt', created.deadline_at);
end $$;

/**
 * L'envoi est terminé : lance l'analyse. Rend `{ asset, job }` ; `job` est vide si cette
 * demande a déjà été traitée (même clé d'idempotence), auquel cas rien n'est relancé.
 */
create function public.asset_uploaded(target_asset uuid, idem text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.assets := private.member_asset(target_asset);
  job jsonb;
begin
  if exists (select 1 from public.jobs j where j.org_id = a.org_id and j.idempotency_key = idem) then
    return jsonb_build_object('asset', private.asset_json(a), 'job', null);
  end if;
  -- Une analyse tombée en panne (convertisseur injoignable, échéance dépassée) se relance.
  if a.status <> 'uploading' and not (a.status = 'failed' and a.analysis is null) then
    raise exception 'asset is not awaiting its analysis' using errcode = 'SF003';
  end if;
  job := private.new_job(a, 'cad_analysis', idem, interval '10 minutes');
  update public.assets set status = 'analysing', rejection = null, updated_at = now() where id = a.id returning * into a;
  return jsonb_build_object('asset', private.asset_json(a), 'job', job);
end $$;

/**
 * L'artisan a confirmé l'échelle et la face avant (EF-21) : réserve le quota et lance la
 * conversion. Refusé tant que l'analyse n'a pas rendu ses cotes.
 */
create function public.confirm_asset(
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
  -- Après un refus ou un échec de conversion, l'artisan peut corriger et relancer.
  -- Un fichier prêt ne se reconvertit pas : des versions partagées en dépendent.
  if a.analysis is null or a.status not in ('needs_confirmation', 'rejected', 'failed') then
    raise exception 'asset is not awaiting confirmation' using errcode = 'SF003';
  end if;
  perform private.expire_jobs(a.org_id);
  -- Verrou sur l'organisation : deux confirmations simultanées ne dépassent pas le quota.
  perform 1 from public.organizations o where o.id = a.org_id for update;
  if (select coalesce(sum(u.quantity), 0) from public.usage_entries u
      where u.org_id = a.org_id and u.kind = 'conversion' and u.state in ('reserved', 'confirmed')
        and u.created_at >= date_trunc('month', now())) >= private.conversion_quota() then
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

/**
 * Résultat d'un job, rendu par le convertisseur à travers l'API. Aucune session : le droit
 * d'écrire vient du secret du job, valable une seule fois et jusqu'à l'échéance.
 * Rend `recorded`, `duplicate` (déjà clos) ou `expired`. Un secret faux : « introuvable ».
 *
 * `result` a été validé par l'API. Les clés de stockage ne viennent JAMAIS de lui : elles sont
 * recalculées ici à partir de l'identité du fichier.
 */
create function public.job_report(target_job uuid, secret text, succeeded boolean, result jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  job public.jobs;
  a public.assets;
  output jsonb;
begin
  select * into job from public.jobs j where j.id = target_job for update;
  if job.id is null or job.callback_hash <> encode(sha256(convert_to(coalesce(secret, ''), 'UTF8')), 'hex') then
    raise exception 'job not found' using errcode = 'SF404';
  end if;
  if job.status <> 'queued' then
    return 'duplicate';
  end if;
  if job.deadline_at < now() then
    perform private.expire_jobs(job.org_id);
    return 'expired';
  end if;
  select * into a from public.assets x where x.id = job.asset_id for update;

  update public.jobs
    set status = case when succeeded then 'succeeded' else 'failed' end::public.job_status,
        finished_at = now(), error = case when succeeded then '' else left(coalesce(result ->> 'reason', 'failed'), 400) end
    where id = job.id;

  if job.kind = 'cad_analysis' then
    if succeeded then
      update public.assets
        set status = 'needs_confirmation', sha256 = result ->> 'sha256', analysis = result -> 'analysis', updated_at = now()
        where id = a.id;
      output := result -> 'preview';
      if output is not null and jsonb_typeof(output) = 'object' then
        insert into public.asset_derivatives (org_id, asset_id, kind, key, size_bytes, triangles, sha256)
        values (a.org_id, a.id, 'preview', private.derivative_key(a, 'preview'),
                (output ->> 'sizeBytes')::bigint, (output ->> 'triangles')::integer, output ->> 'sha256')
        on conflict (asset_id, kind) do update
          set size_bytes = excluded.size_bytes, triangles = excluded.triangles, sha256 = excluded.sha256;
      end if;
    else
      update public.assets
        set status = case when result ->> 'reason' = 'failed' then 'failed' else 'rejected' end::public.asset_status,
            rejection = left(coalesce(result ->> 'reason', 'failed'), 40), report = result -> 'report', updated_at = now()
        where id = a.id;
    end if;
    return 'recorded';
  end if;

  if succeeded then
    for output in select * from jsonb_array_elements(result -> 'outputs') loop
      insert into public.asset_derivatives (org_id, asset_id, kind, key, size_bytes, triangles, max_deviation_m, sha256)
      values (a.org_id, a.id, (output ->> 'kind')::public.derivative_kind,
              private.derivative_key(a, (output ->> 'kind')::public.derivative_kind),
              (output ->> 'sizeBytes')::bigint, (output ->> 'triangles')::integer,
              (output ->> 'maxDeviationM')::numeric, output ->> 'sha256')
      on conflict (asset_id, kind) do update
        set size_bytes = excluded.size_bytes, triangles = excluded.triangles,
            max_deviation_m = excluded.max_deviation_m, sha256 = excluded.sha256;
    end loop;
    update public.assets
      set status = 'ready', report = result -> 'report', rejection = null,
          editability = (result ->> 'editability')::public.asset_editability,
          width_m = (result -> 'dimensions' ->> 'width')::numeric,
          depth_m = (result -> 'dimensions' ->> 'depth')::numeric,
          height_m = (result -> 'dimensions' ->> 'height')::numeric,
          updated_at = now()
      where id = a.id;
    update public.usage_entries set state = 'confirmed', settled_at = now() where job_id = job.id;
  else
    -- Refus (hors tolérance) ou panne : le quota réservé est rendu (EF-34).
    update public.assets
      set status = case when result ->> 'reason' = 'failed' then 'failed' else 'rejected' end::public.asset_status,
          rejection = left(coalesce(result ->> 'reason', 'failed'), 40), report = result -> 'report', updated_at = now()
      where id = a.id;
    update public.usage_entries set state = 'released', settled_at = now() where job_id = job.id;
  end if;
  return 'recorded';
end $$;

/** Le lancement du job a échoué côté API (convertisseur injoignable) : clôt et rend le quota. */
create function public.job_abandon(target_job uuid, secret text)
returns text language sql security definer set search_path = '' as $$
  select public.job_report(target_job, secret, false, jsonb_build_object('reason', 'failed'));
$$;

/* ── Client final ────────────────────────────────────────────────────────────────────── */

/**
 * Fichier importé vu par un client : seulement s'il est invité au projet ET si une version
 * partagée de ce projet contient ce fichier. `null` sinon, sans distinction (EF-04).
 */
create function public.guest_asset(target_project uuid, target_asset uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  guest public.project_guests := private.guest_access(target_project);
  a public.assets;
begin
  if guest.id is null then
    return null;
  end if;
  select x.* into a from public.assets x
  where x.id = target_asset and x.org_id = guest.org_id and x.status = 'ready'
    and exists (
      select 1 from public.document_versions v, jsonb_each(v.document -> 'nodes') n
      where v.project_id = guest.project_id and n.value ->> 'kind' = 'asset' and n.value ->> 'assetId' = target_asset::text);
  if a.id is null then
    return null;
  end if;
  return private.asset_json(a);
end $$;

/* ── Droits et politiques : refus par défaut ─────────────────────────────────────────── */

alter table public.assets enable row level security;
alter table public.asset_derivatives enable row level security;
alter table public.jobs enable row level security;
alter table public.usage_entries enable row level security;

revoke all on public.assets, public.asset_derivatives, public.jobs, public.usage_entries from anon, authenticated;

grant select on public.assets, public.asset_derivatives, public.usage_entries to authenticated;
-- L'empreinte du secret d'un job n'est lisible par personne.
grant select (id, org_id, asset_id, kind, status, idempotency_key, deadline_at, error, created_at, finished_at)
  on public.jobs to authenticated;

create policy assets_select_member on public.assets for select to authenticated using (private.is_org_member(org_id));
create policy asset_derivatives_select_member on public.asset_derivatives for select to authenticated using (private.is_org_member(org_id));
create policy jobs_select_member on public.jobs for select to authenticated using (private.is_org_member(org_id));
create policy usage_entries_select_member on public.usage_entries for select to authenticated using (private.is_org_member(org_id));

revoke all on function
  public.asset_list(uuid), public.asset_detail(uuid, uuid), public.asset_usage(uuid),
  public.create_asset(uuid, text, public.asset_format, bigint), public.asset_uploaded(uuid, text),
  public.confirm_asset(uuid, numeric, public.asset_front, text, public.length_m, public.length_m, public.length_m, text),
  public.job_report(uuid, text, boolean, jsonb), public.job_abandon(uuid, text), public.guest_asset(uuid, uuid),
  private.member_asset(uuid), private.expire_jobs(uuid), private.derivative_key(public.assets, public.derivative_kind),
  private.new_job(public.assets, public.job_kind, text, interval),
  private.conversion_quota(), private.max_assets_per_org()
  from public, anon;
grant execute on function
  public.asset_list(uuid), public.asset_detail(uuid, uuid), public.asset_usage(uuid),
  public.create_asset(uuid, text, public.asset_format, bigint), public.asset_uploaded(uuid, text),
  public.confirm_asset(uuid, numeric, public.asset_front, text, public.length_m, public.length_m, public.length_m, text),
  public.guest_asset(uuid, uuid)
  to authenticated;
-- Le résultat d'un job arrive sans session : le secret du job fait foi.
grant execute on function public.job_report(uuid, text, boolean, jsonb), public.job_abandon(uuid, text) to anon, authenticated;
