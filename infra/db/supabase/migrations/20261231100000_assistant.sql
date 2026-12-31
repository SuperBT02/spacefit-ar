-- Phase 5 : assistant de cotes (EF-30 à EF-34). Une demande écrite à l'IA réserve une unité
-- sur la limite de l'atelier, puis est confirmée ou rendue : une demande en échec n'est pas
-- décomptée. Chaque tâche garde son coût réel (jetons facturés), et un plafond de dépense du
-- mois, commun à tous les ateliers, arrête le service quand il est atteint.
--
-- Rien ne s'écrit directement dans `ai_tasks`, même par un membre : `reserve_assistant`,
-- puis `settle_assistant` avec le secret à usage unique rendu à la réservation, que seule
-- l'API détient. Le texte d'une demande n'est jamais gardé en base.

alter table public.organizations
  add column assistant_limit integer not null default 50 check (assistant_limit between 0 and 100000),
  add column render_limit integer not null default 20 check (render_limit between 0 and 100000);

-- Plafond de dépense du mois pour l'IA et les rendus, en dollars. Une seule ligne.
create table private.platform_budget (
  id boolean primary key default true check (id),
  ai_ceiling_usd numeric(10, 2) not null default 50 check (ai_ceiling_usd between 0 and 100000)
);
insert into private.platform_budget default values;

create type public.ai_task_state as enum ('reserved', 'confirmed', 'released');

create table public.ai_tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  state public.ai_task_state not null default 'reserved',
  -- Faux pour la réponse à une question de l'assistant : elle ne compte pas comme une demande.
  counted boolean not null default true,
  follows uuid references public.ai_tasks (id) on delete set null,
  -- Fournie par l'API : rejouer la même demande ne réserve pas deux fois.
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 120),
  -- Empreinte SHA-256 du secret remis à l'API. Le secret lui-même n'est pas stocké.
  settle_hash text not null,
  outcome text check (outcome in ('apply', 'clarify', 'refuse')),
  model text not null default '' check (char_length(model) <= 60),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  -- Coût réel de la tâche, y compris quand elle échoue après un appel facturé.
  cost_usd numeric(10, 6) not null default 0 check (cost_usd between 0 and 100),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (org_id, idempotency_key)
);
create index ai_tasks_org_idx on public.ai_tasks (org_id, created_at);
create index ai_tasks_month_idx on public.ai_tasks (created_at);

alter table public.ai_tasks enable row level security;
revoke all on public.ai_tasks from anon, authenticated;
-- Un membre lit l'usage de son atelier, sans l'empreinte du secret. Il n'écrit rien.
grant select (id, org_id, user_id, state, counted, outcome, created_at, settled_at) on public.ai_tasks to authenticated;
create policy ai_tasks_select_member on public.ai_tasks for select to authenticated using (private.is_org_member(org_id));

/* ── Plafond et usage ────────────────────────────────────────────────────────────────── */

create function private.ai_spent_this_month()
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(t.cost_usd), 0) from public.ai_tasks t where t.created_at >= date_trunc('month', now());
$$;

/** Vrai quand le plafond du mois est atteint : plus aucune demande, pour tous les ateliers. */
create function private.ai_paused()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.ai_spent_this_month() >= (select b.ai_ceiling_usd from private.platform_budget b);
$$;

create function private.assistant_used(target_org uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.ai_tasks t
  where t.org_id = target_org and t.counted and t.state in ('reserved', 'confirmed')
    and t.created_at >= date_trunc('month', now());
$$;

/** Usage de l'assistant pour l'atelier de l'appelant. `null` s'il n'en est pas membre. Aucun montant. */
create function public.assistant_usage(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return jsonb_build_object(
    'limit', (select o.assistant_limit from public.organizations o where o.id = target_org),
    'used', private.assistant_used(target_org),
    'paused', private.ai_paused(),
    'resumesAt', date_trunc('month', now()) + interval '1 month');
end $$;

/**
 * Réserve une demande. Rend `{ task, secret }` ; `task` est vide si cette demande a déjà été
 * traitée (même clé d'idempotence). `follow_up` : la tâche dont l'artisan répond à la question ;
 * sa réponse n'est alors pas décomptée. Une réservation jamais soldée est rendue après 5 minutes.
 */
create function public.reserve_assistant(target_org uuid, idem text, follow_up uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  secret text := encode(extensions.gen_random_bytes(32), 'hex');
  is_answer boolean := false;
  created public.ai_tasks;
begin
  if not private.is_org_member(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  if exists (select 1 from public.ai_tasks t where t.org_id = target_org and t.idempotency_key = idem) then
    return jsonb_build_object('task', null);
  end if;
  -- Verrou sur l'organisation : deux demandes simultanées ne dépassent pas la limite.
  perform 1 from public.organizations o where o.id = target_org for update;
  update public.ai_tasks t set state = 'released', settled_at = now()
    where t.org_id = target_org and t.state = 'reserved' and t.created_at < now() - interval '5 minutes';
  if private.ai_paused() then
    raise exception 'assistant paused' using errcode = 'SF016';
  end if;
  if follow_up is not null then
    is_answer := exists (
      select 1 from public.ai_tasks q
      where q.id = follow_up and q.org_id = target_org and q.user_id = me and q.state = 'confirmed' and q.outcome = 'clarify'
        and q.created_at > now() - interval '1 hour'
        and not exists (select 1 from public.ai_tasks r where r.follows = q.id));
  end if;
  if not is_answer
     and private.assistant_used(target_org) >= (select o.assistant_limit from public.organizations o where o.id = target_org) then
    raise exception 'assistant quota reached' using errcode = 'SF015';
  end if;
  insert into public.ai_tasks (org_id, user_id, counted, follows, idempotency_key, settle_hash)
  values (target_org, me, not is_answer, case when is_answer then follow_up end, idem, encode(sha256(convert_to(secret, 'UTF8')), 'hex'))
  returning * into created;
  return jsonb_build_object('task', created.id, 'secret', secret, 'counted', created.counted);
end $$;

/**
 * Solde une demande avec le secret de sa réservation : confirmée si l'IA a rendu un plan
 * exploitable, rendue sinon (EF-34). Le coût réel est gardé dans les deux cas.
 */
create function public.settle_assistant(
  target_task uuid, secret text, succeeded boolean, task_outcome text, used_model text,
  tokens_in integer, tokens_out integer, cost numeric)
returns text language plpgsql security definer set search_path = '' as $$
declare
  t public.ai_tasks;
begin
  select * into t from public.ai_tasks x where x.id = target_task for update;
  if t.id is null or t.settle_hash <> encode(sha256(convert_to(coalesce(secret, ''), 'UTF8')), 'hex') then
    raise exception 'task not found' using errcode = 'SF404';
  end if;
  if t.state <> 'reserved' then
    return 'duplicate';
  end if;
  if succeeded and (task_outcome is null or task_outcome not in ('apply', 'clarify', 'refuse')) then
    raise exception 'invalid outcome' using errcode = 'SF400';
  end if;
  update public.ai_tasks
    set state = case when succeeded then 'confirmed' else 'released' end::public.ai_task_state,
        outcome = case when succeeded then task_outcome end,
        model = left(coalesce(used_model, ''), 60),
        input_tokens = greatest(coalesce(tokens_in, 0), 0), output_tokens = greatest(coalesce(tokens_out, 0), 0),
        cost_usd = least(greatest(coalesce(cost, 0), 0), 100), settled_at = now()
    where id = t.id;
  return 'ok';
end $$;

/* ── Administrateur : limites, coût réel, plafond ────────────────────────────────────── */

create function public.admin_set_ai_limits(target_org uuid, assistant integer, renders integer)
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
  update public.organizations set assistant_limit = assistant, render_limit = renders where id = target_org returning * into o;
  perform private.audit('limits', o.id, format(
    'Demandes à l''assistant par mois : %s → %s. Rendus par mois : %s → %s.',
    before.assistant_limit, o.assistant_limit, before.render_limit, o.render_limit));
  return jsonb_build_object('assistant', o.assistant_limit, 'renders', o.render_limit);
end $$;

/** Relève ou abaisse le plafond de dépense du mois. Motif obligatoire, inscrit au journal. */
create function public.admin_set_ai_ceiling(ceiling_usd numeric, why text)
returns numeric language plpgsql security definer set search_path = '' as $$
declare
  before numeric;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(why, ''))) < 5 then
    raise exception 'a reason is required' using errcode = 'SF400';
  end if;
  select b.ai_ceiling_usd into before from private.platform_budget b for update;
  update private.platform_budget set ai_ceiling_usd = ceiling_usd where id;
  perform private.audit('limits', null, format('Plafond de l''assistant et des rendus, dollars par mois : %s → %s.', before, ceiling_usd), why);
  return ceiling_usd;
end $$;

/** Dépense réelle du mois et usage par atelier. Des compteurs et des montants, aucun contenu. */
create function public.admin_ai_budget()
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
        'failed', (select count(*) from public.ai_tasks t where t.org_id = o.id and t.state = 'released' and t.created_at >= date_trunc('month', now())),
        'costUsd', (select round(coalesce(sum(t.cost_usd), 0), 2) from public.ai_tasks t where t.org_id = o.id and t.created_at >= date_trunc('month', now())))
        order by o.name)
      from public.organizations o), '[]'::jsonb));
end $$;

revoke all on private.platform_budget from public, anon, authenticated;
revoke all on function
  private.ai_spent_this_month(), private.ai_paused(), private.assistant_used(uuid),
  public.assistant_usage(uuid), public.reserve_assistant(uuid, text, uuid),
  public.settle_assistant(uuid, text, boolean, text, text, integer, integer, numeric),
  public.admin_set_ai_limits(uuid, integer, integer), public.admin_set_ai_ceiling(numeric, text), public.admin_ai_budget()
  from public, anon;
revoke all on function private.ai_spent_this_month(), private.ai_paused(), private.assistant_used(uuid) from authenticated;
grant execute on function
  public.assistant_usage(uuid), public.reserve_assistant(uuid, text, uuid),
  public.settle_assistant(uuid, text, boolean, text, text, integer, integer, numeric),
  public.admin_set_ai_limits(uuid, integer, integer), public.admin_set_ai_ceiling(numeric, text), public.admin_ai_budget()
  to authenticated;
