-- Assistant de cotes (EF-30 à EF-34) : chaque atelier a sa limite et son usage, étanches à
-- l'autre ; une demande en échec n'est pas décomptée ; la réponse à une question non plus ;
-- le plafond du mois arrête tout le monde ; rien ne s'écrit sans passer par les fonctions.
-- Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test', now()),
  ('cccccccc-0000-0000-0000-000000000003', 'chloe@atelier-a.test', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@atelier-b.test', now()),
  ('99999999-0000-0000-0000-000000000009', 'admin@spacefit.test', now());
insert into public.platform_admins (user_id) values ('99999999-0000-0000-0000-000000000009');

create function pg_temp.login(user_id uuid, level text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object(
    'sub', user_id, 'role', 'authenticated', 'aal', level,
    'amr', case when level = 'aal1' then '[]'::json else json_build_array(json_build_object(
      'method', 'totp', 'timestamp', extract(epoch from now() - interval '1 minute')::bigint)) end
  )::text, true);
end $$;
create function pg_temp.anonymous() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'anon', true);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);
end $$;

create temp table ctx (name text primary key, value jsonb) on commit drop;
grant all on ctx to authenticated, anon;
create function pg_temp.keep(key text, data jsonb) returns jsonb language sql as $$
  insert into ctx (name, value) values (key, data) on conflict (name) do update set value = excluded.value returning value $$;
create function pg_temp.task(key text) returns uuid language sql as $$ select (value ->> 'task')::uuid from ctx where name = key $$;
create function pg_temp.secret(key text) returns text language sql as $$ select value ->> 'secret' from ctx where name = key $$;

insert into public.organizations (id, name, slug, assistant_limit) values
  ('a0000000-0000-0000-0000-00000000000a', 'Atelier A', 'atelier-a', 3),
  ('b0000000-0000-0000-0000-00000000000b', 'Atelier B', 'atelier-b', 50);
insert into public.memberships (org_id, user_id, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('a0000000-0000-0000-0000-00000000000a', 'cccccccc-0000-0000-0000-000000000003', 'member'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000002', 'owner');

/* ── Alice réserve, l'API solde ──────────────────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.assistant_usage('a0000000-0000-0000-0000-00000000000a') - 'resumesAt', '{"limit":3,"used":0,"paused":false}'::jsonb, 'un atelier neuf n''a rien consommé');
select isnt(pg_temp.keep('t1', public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0001')) ->> 'task', null, 'une demande se réserve');
select is((public.assistant_usage('a0000000-0000-0000-0000-00000000000a') ->> 'used')::int, 1, 'la réservation compte tout de suite');
select is(public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0001') -> 'task', 'null'::jsonb, 'la même clé ne réserve pas deux fois');
select throws_ok($$ select public.settle_assistant(pg_temp.task('t1'), 'mauvais-secret', true, 'apply', 'claude-sonnet-5-6', 2480, 150, 0.00646) $$, 'SF404', null, 'sans le secret, la demande ne se solde pas');
select is(public.settle_assistant(pg_temp.task('t1'), pg_temp.secret('t1'), true, 'apply', 'claude-sonnet-5-6', 2480, 150, 0.00646), 'ok', 'l''API solde la demande réussie');
select is(public.settle_assistant(pg_temp.task('t1'), pg_temp.secret('t1'), false, null, '', 0, 0, 0), 'duplicate', 'une demande soldée ne se solde pas deux fois');
select is((public.assistant_usage('a0000000-0000-0000-0000-00000000000a') ->> 'used')::int, 1, 'une demande confirmée reste comptée');

/* ── Un échec n'est pas décompté (EF-34), son coût réel est gardé ────────────────────── */

select pg_temp.keep('t2', public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0002'));
select is(public.settle_assistant(pg_temp.task('t2'), pg_temp.secret('t2'), false, null, 'claude-sonnet-5-6', 2480, 40, 0.00536), 'ok', 'l''API solde la demande en échec');
select is((public.assistant_usage('a0000000-0000-0000-0000-00000000000a') ->> 'used')::int, 1, 'une demande en échec n''est pas décomptée');
select throws_ok($$ select public.settle_assistant(pg_temp.task('t2'), pg_temp.secret('t2') || 'x', true, 'apply', '', 0, 0, 0) $$, 'SF404', null, 'un secret faux reste refusé après coup');

/* ── La réponse à une question ne compte pas ─────────────────────────────────────────── */

select pg_temp.keep('q', public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0003'));
select is(public.settle_assistant(pg_temp.task('q'), pg_temp.secret('q'), true, 'clarify', 'claude-sonnet-5-6', 2480, 120, 0.00616), 'ok', 'l''assistant pose une question : la demande est comptée');
select is(pg_temp.keep('r', public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0004', pg_temp.task('q'))) ->> 'counted', 'false', 'la réponse à une question n''est pas décomptée');
select is(public.settle_assistant(pg_temp.task('r'), pg_temp.secret('r'), true, 'apply', 'claude-sonnet-5-6', 2600, 150, 0.0067), 'ok', 'la réponse se solde comme une demande');
select is((public.assistant_usage('a0000000-0000-0000-0000-00000000000a') ->> 'used')::int, 2, 'deux demandes comptées : la première et la question');
select is(pg_temp.keep('r2', public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0005', pg_temp.task('q'))) ->> 'counted', 'true', 'une seule réponse gratuite par question');
select is(public.settle_assistant(pg_temp.task('r2'), pg_temp.secret('r2'), true, 'apply', 'claude-sonnet-5-6', 2600, 150, 0.0067), 'ok', 'la deuxième réponse est une demande ordinaire');

/* ── Limite de l'atelier ─────────────────────────────────────────────────────────────── */

select throws_ok($$ select public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0006') $$, 'SF015', null, 'la limite de l''atelier bloque la demande suivante');
select pg_temp.login('cccccccc-0000-0000-0000-000000000003');
select throws_ok($$ select public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0007') $$, 'SF015', null, 'la limite vaut pour tous les membres de l''atelier');
select is((select count(*) from public.ai_tasks)::int, 5, 'un membre voit les tâches de son atelier');
select throws_ok($$ select settle_hash from public.ai_tasks $$, '42501', null, 'l''empreinte du secret ne se lit pas');
select throws_ok($$ insert into public.ai_tasks (org_id, idempotency_key, settle_hash) values ('a0000000-0000-0000-0000-00000000000a', 'directe-0001', 'x') $$, '42501', null, 'un membre n''écrit pas directement une tâche');
select throws_ok($$ update public.ai_tasks set state = 'released' $$, '42501', null, 'un membre ne rend pas lui-même une demande');
select throws_ok($$ update public.organizations set assistant_limit = 1000 where id = 'a0000000-0000-0000-0000-00000000000a' $$, '42501', null, 'un membre ne règle pas sa propre limite');

/* ── Étanchéité entre deux ateliers ──────────────────────────────────────────────────── */

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select is((select count(*) from public.ai_tasks)::int, 0, 'Bob ne voit aucune tâche de l''atelier A');
select is(public.assistant_usage('a0000000-0000-0000-0000-00000000000a'), null, 'Bob ne lit pas l''usage de l''atelier A');
select throws_ok($$ select public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0008') $$, 'SF404', null, 'Bob ne réserve pas pour l''atelier A');
select is((public.assistant_usage('b0000000-0000-0000-0000-00000000000b') ->> 'used')::int, 0, 'l''usage de l''atelier A ne touche pas celui de B');
select isnt(pg_temp.keep('b1', public.reserve_assistant('b0000000-0000-0000-0000-00000000000b', 'demande-0001')) ->> 'task', null, 'la même clé sert dans un autre atelier');
select is(pg_temp.keep('b2', public.reserve_assistant('b0000000-0000-0000-0000-00000000000b', 'demande-0009', pg_temp.task('q'))) ->> 'counted', 'true', 'la question d''un autre atelier ne rend pas une réponse gratuite');
select throws_ok($$ select public.admin_ai_budget() $$, 'SF404', null, 'un artisan ne lit pas la dépense de la plateforme');
select throws_ok($$ select public.admin_set_ai_limits('b0000000-0000-0000-0000-00000000000b', 1000, 1000) $$, 'SF404', null, 'un artisan ne règle pas ses limites');
select throws_ok($$ select public.admin_set_ai_ceiling(1000, 'plus de budget') $$, 'SF404', null, 'un artisan ne touche pas au plafond');

select pg_temp.anonymous();
select throws_ok($$ select public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0010') $$, '42501', null, 'un visiteur n''a pas accès à l''assistant');

/* ── Administrateur : coût réel, limites, plafond ────────────────────────────────────── */

select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
-- La base locale peut contenir d'autres ateliers : on lit la ligne de l'atelier A.
create function pg_temp.budget_row(target uuid) returns jsonb language sql as $$
  select item from jsonb_array_elements(public.admin_ai_budget() -> 'organizations') as item where item ->> 'id' = target::text $$;
select is(pg_temp.budget_row('a0000000-0000-0000-0000-00000000000a') ->> 'costUsd', '0.03', 'le coût du mois additionne le coût réel, échecs compris');
select is(pg_temp.budget_row('a0000000-0000-0000-0000-00000000000a') ->> 'assistantUsed', '3', 'l''administrateur lit l''usage de chaque atelier');
select is(public.admin_set_ai_limits('a0000000-0000-0000-0000-00000000000a', 10, 5), '{"assistant":10,"renders":5}'::jsonb, 'l''administrateur règle les deux limites');
select pg_temp.logout();
select is((select count(*) from public.admin_audit_log where kind = 'limits' and org_id = 'a0000000-0000-0000-0000-00000000000a')::int, 1, 'le réglage est inscrit au journal');
select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
select is(public.admin_set_ai_ceiling(0.02, 'essai du plafond'), 0.02, 'l''administrateur règle le plafond du mois');

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select throws_ok($$ select public.reserve_assistant('a0000000-0000-0000-0000-00000000000a', 'demande-0011') $$, 'SF016', null, 'plafond atteint : l''assistant s''arrête pour tous');
select is(public.assistant_usage('a0000000-0000-0000-0000-00000000000a') ->> 'paused', 'true', 'l''atelier est prévenu de la pause');

select * from finish();
rollback;
