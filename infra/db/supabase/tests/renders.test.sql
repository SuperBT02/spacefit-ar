-- Rendus photoréalistes (EF-34) : chaque atelier a sa limite et ses rendus, étanches à l'autre ;
-- un rendu échoué ou sans réponse ne consomme pas le quota ; le résultat ne s'écrit qu'avec le
-- secret du rendu ; le plafond du mois, commun à l'assistant, arrête tout le monde.
-- Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test', now()),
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
create function pg_temp.id(key text) returns uuid language sql as $$ select (value -> 'render' ->> 'id')::uuid from ctx where name = key $$;
create function pg_temp.secret(key text) returns text language sql as $$ select value ->> 'secret' from ctx where name = key $$;
create function pg_temp.shoot(org uuid, idem text) returns jsonb language sql as $$
  select public.create_render(org, idem, 'Bibliothèque Trame', '{"ambiance":"studio","angle":"three_quarter","format":"landscape"}'::jsonb, 1.8, 0.34, 2.1) $$;

insert into public.organizations (id, name, slug, render_limit) values
  ('a0000000-0000-0000-0000-00000000000a', 'Atelier A', 'atelier-a', 2),
  ('b0000000-0000-0000-0000-00000000000b', 'Atelier B', 'atelier-b', 20);
insert into public.memberships (org_id, user_id, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000002', 'owner');

/* ── Alice lance un rendu, le worker rend son résultat ───────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.render_usage('a0000000-0000-0000-0000-00000000000a') - 'resumesAt', '{"limit":2,"used":0,"paused":false}'::jsonb, 'un atelier neuf n''a rien consommé');
select is(pg_temp.keep('r1', pg_temp.shoot('a0000000-0000-0000-0000-00000000000a', 'rendu-0001')) -> 'render' ->> 'state', 'queued', 'un rendu se crée en attente');
select is(
  (select value ->> 'inputKey' from ctx where name = 'r1'),
  'org/a0000000-0000-0000-0000-00000000000a/renders/' || pg_temp.id('r1') || '/model.glb',
  'la clé du modèle est calculée par la base, sous le dossier de l''atelier');
select is((public.render_usage('a0000000-0000-0000-0000-00000000000a') ->> 'used')::int, 1, 'le rendu en attente compte tout de suite');
select is(pg_temp.shoot('a0000000-0000-0000-0000-00000000000a', 'rendu-0001') -> 'render', 'null'::jsonb, 'la même clé ne crée pas deux rendus');
select throws_ok($$ select public.render_report(pg_temp.id('r1'), 'x', true, '{}'::jsonb) $$, 'SF404', null, 'tant que le rendu n''est pas lancé, aucun résultat n''est accepté');
select isnt(pg_temp.keep('r1', public.start_render(pg_temp.id('r1'))) ->> 'secret', null, 'le modèle envoyé, le rendu se lance et tire son secret');
select throws_ok($$ select public.start_render(pg_temp.id('r1')) $$, 'SF003', null, 'un rendu ne se lance qu''une fois');
select is(public.member_render(pg_temp.id('r1')) ->> 'outputKey', (select value ->> 'outputKey' from ctx where name = 'r1'), 'l''atelier retrouve son rendu et ses clés');

select pg_temp.anonymous();
select throws_ok($$ select public.render_report(pg_temp.id('r1'), 'mauvais-secret', true, '{}'::jsonb) $$, 'SF404', null, 'sans le secret, le résultat est refusé');
select is(public.render_report(pg_temp.id('r1'), pg_temp.secret('r1'), true, '{"computeSeconds":8.1,"costUsd":0.0026,"outputBytes":1330031}'::jsonb), 'ok', 'le worker rend son résultat sans session, avec le secret');
select is(public.render_report(pg_temp.id('r1'), pg_temp.secret('r1'), false, '{"reason":"x"}'::jsonb), 'duplicate', 'un résultat ne s''écrit qu''une fois');
select throws_ok($$ select public.create_render('a0000000-0000-0000-0000-00000000000a', 'rendu-anon1', 'x', '{}'::jsonb, 1, 1, 1) $$, '42501', null, 'un visiteur ne lance pas de rendu');

/* ── Un rendu échoué ne consomme pas le quota (EF-34) ────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.list_renders('a0000000-0000-0000-0000-00000000000a') -> 0 ->> 'state', 'succeeded', 'le rendu réussi est listé');
select is((public.list_renders('a0000000-0000-0000-0000-00000000000a') -> 0 ->> 'sizeBytes')::int, 1330031, 'avec la taille de son image');
select pg_temp.keep('r2', pg_temp.shoot('a0000000-0000-0000-0000-00000000000a', 'rendu-0002'));
select pg_temp.keep('r2', public.start_render(pg_temp.id('r2')));
select is((public.render_usage('a0000000-0000-0000-0000-00000000000a') ->> 'used')::int, 2, 'deux rendus comptés');
select throws_ok($$ select pg_temp.shoot('a0000000-0000-0000-0000-00000000000a', 'rendu-0003') $$, 'SF017', null, 'la limite de l''atelier bloque le rendu suivant');
select is(public.render_report(pg_temp.id('r2'), pg_temp.secret('r2'), false, '{"reason":"dimension_mismatch","computeSeconds":2.5,"costUsd":0.0008}'::jsonb), 'ok', 'le worker signale un échec');
select is((public.render_usage('a0000000-0000-0000-0000-00000000000a') ->> 'used')::int, 1, 'le rendu échoué n''est pas décompté');
select is(public.member_render(pg_temp.id('r2')) -> 'render' ->> 'error', 'dimension_mismatch', 'la raison de l''échec est gardée');

/* ── Un rendu sans réponse est clos à son échéance ───────────────────────────────────── */

select pg_temp.keep('r3', pg_temp.shoot('a0000000-0000-0000-0000-00000000000a', 'rendu-0004'));
select pg_temp.keep('r3', public.start_render(pg_temp.id('r3')));
select pg_temp.logout();
update public.renders set deadline_at = now() - interval '1 minute' where id = pg_temp.id('r3');
select pg_temp.anonymous();
select is(public.render_report(pg_temp.id('r3'), pg_temp.secret('r3'), true, '{"outputBytes":10}'::jsonb), 'expired', 'un résultat arrivé après l''échéance est refusé');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.member_render(pg_temp.id('r3')) -> 'render' ->> 'state', 'expired', 'le rendu sans réponse est clos');
select is((public.render_usage('a0000000-0000-0000-0000-00000000000a') ->> 'used')::int, 1, 'et son unité est rendue');

/* ── Rien ne s'écrit directement ─────────────────────────────────────────────────────── */

select is((select count(*) from public.renders)::int, 3, 'un membre voit les rendus de son atelier');
select throws_ok($$ select callback_hash from public.renders $$, '42501', null, 'l''empreinte du secret ne se lit pas');
select throws_ok($$ update public.renders set state = 'failed' $$, '42501', null, 'un membre ne change pas l''état d''un rendu');
select throws_ok($$ insert into public.renders (org_id, label, recipe, width_m, depth_m, height_m, idempotency_key, callback_hash, deadline_at, input_key, output_key) values ('a0000000-0000-0000-0000-00000000000a', 'x', '{}', 1, 1, 1, 'directe-0001', 'x', now(), 'org/b/x', 'org/b/y') $$, '42501', null, 'un membre n''écrit pas directement un rendu');
select throws_ok($$ select public.create_render('a0000000-0000-0000-0000-00000000000a', 'rendu-0005', 'x', '{}'::jsonb, 0, 1, 1) $$, '23514', null, 'une cote nulle est refusée');

/* ── Étanchéité entre deux ateliers ──────────────────────────────────────────────────── */

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select is((select count(*) from public.renders)::int, 0, 'Bob ne voit aucun rendu de l''atelier A');
select is(public.list_renders('a0000000-0000-0000-0000-00000000000a'), null, 'Bob ne liste pas les rendus de l''atelier A');
select is(public.member_render(pg_temp.id('r1')), null, 'Bob n''obtient ni le rendu ni ses clés');
select is(public.render_usage('a0000000-0000-0000-0000-00000000000a'), null, 'Bob ne lit pas l''usage de l''atelier A');
select throws_ok($$ select pg_temp.shoot('a0000000-0000-0000-0000-00000000000a', 'rendu-0006') $$, 'SF404', null, 'Bob ne lance pas de rendu pour l''atelier A');
select throws_ok($$ select public.start_render(pg_temp.id('r1')) $$, 'SF404', null, 'ni ne relance un rendu de l''atelier A');
select is((public.render_usage('b0000000-0000-0000-0000-00000000000b') ->> 'used')::int, 0, 'l''usage de A ne touche pas celui de B');

/* ── Administrateur et plafond commun ────────────────────────────────────────────────── */

select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
create function pg_temp.budget_row(target uuid) returns jsonb language sql as $$
  select item from jsonb_array_elements(public.admin_ai_budget() -> 'organizations') as item where item ->> 'id' = target::text $$;
select is(pg_temp.budget_row('a0000000-0000-0000-0000-00000000000a') - 'costUsd' - 'name' - 'id' - 'status',
  '{"assistantLimit":50,"renderLimit":2,"assistantUsed":0,"renderUsed":1,"failed":2}'::jsonb, 'l''administrateur lit l''usage des rendus et les échecs');
select is(public.admin_set_ai_ceiling(0, 'essai du plafond'), 0::numeric, 'plafond ramené à zéro pour l''essai');
select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select throws_ok($$ select pg_temp.shoot('b0000000-0000-0000-0000-00000000000b', 'rendu-0007') $$, 'SF016', null, 'plafond atteint : les rendus s''arrêtent pour tous');

select * from finish();
rollback;
