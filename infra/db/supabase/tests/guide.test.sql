-- Guide de première connexion : chacun a son état, dans son atelier, et ne lit ni ne
-- modifie celui d'un autre. Le client invité retient sa carte avec son invitation.
-- Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test', now()),
  ('cccccccc-0000-0000-0000-000000000003', 'chloe@atelier-a.test', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@atelier-b.test', now()),
  ('dddddddd-0000-0000-0000-000000000004', 'client-a@example.test', now());

create function pg_temp.login(user_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true);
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

create temp table ctx (name text primary key, id uuid) on commit drop;
grant all on ctx to authenticated, anon;
create function pg_temp.ref(key text) returns uuid language sql as $$ select id from ctx where name = key $$;

insert into public.organizations (id, name, slug) values
  ('a0000000-0000-0000-0000-00000000000a', 'Atelier A', 'atelier-a'),
  ('b0000000-0000-0000-0000-00000000000b', 'Atelier B', 'atelier-b');
insert into public.memberships (org_id, user_id, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('a0000000-0000-0000-0000-00000000000a', 'cccccccc-0000-0000-0000-000000000003', 'member'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000002', 'owner');
insert into ctx (name, id) values ('a', 'a0000000-0000-0000-0000-00000000000a'), ('b', 'b0000000-0000-0000-0000-00000000000b');

/* ── Alice, compte neuf ──────────────────────────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.my_guide(pg_temp.ref('a')), '{"seen":[],"stopped":false}'::jsonb, 'un compte neuf n''a rien vu : le guide s''affiche');
select is(public.update_guide(pg_temp.ref('a'), 'seen', 'welcome'), '{"seen":["welcome"],"stopped":false}'::jsonb, 'l''accueil est noté vu');
select is(public.update_guide(pg_temp.ref('a'), 'seen', 'studio') -> 'seen', '["welcome","studio"]'::jsonb, 'une page s''ajoute aux pages vues');
select is(public.update_guide(pg_temp.ref('a'), 'seen', 'studio') -> 'seen', '["welcome","studio"]'::jsonb, 'une page vue deux fois ne figure qu''une fois');
select is(public.update_guide(pg_temp.ref('a'), 'stop'), '{"seen":["welcome","studio"],"stopped":true}'::jsonb, '« Ne plus afficher » arrête le guide et garde ce qui est vu');
select is(public.update_guide(pg_temp.ref('a'), 'restart'), '{"seen":[],"stopped":false}'::jsonb, '« Revoir le guide » remet tout à zéro');
select throws_ok($$select public.update_guide(pg_temp.ref('a'), 'seen', 'Page !')$$, 'SF400', null, 'une clé mal formée est refusée');
select throws_ok($$select public.update_guide(pg_temp.ref('a'), 'seen', null)$$, 'SF400', null, 'une page vue doit être nommée');
select throws_ok($$select public.update_guide(pg_temp.ref('a'), 'efface')$$, 'SF400', null, 'une action inconnue est refusée');
select throws_ok(
  $$insert into public.guide_states (org_id, user_id, stopped) values (pg_temp.ref('a'), 'aaaaaaaa-0000-0000-0000-000000000001', true)$$,
  '42501', null, 'un membre n''écrit pas la table directement');
select public.update_guide(pg_temp.ref('a'), 'seen', 'projects');

/* ── Chloé, du même atelier : son guide est le sien ──────────────────────────────────── */

select pg_temp.login('cccccccc-0000-0000-0000-000000000003');
select is(public.my_guide(pg_temp.ref('a')), '{"seen":[],"stopped":false}'::jsonb, 'une collègue du même atelier a son propre guide');
select is((select count(*) from public.guide_states), 0::bigint, 'elle ne lit pas la ligne d''Alice');

/* ── Bob, d'un autre atelier ─────────────────────────────────────────────────────────── */

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select is(public.my_guide(pg_temp.ref('a')), null, 'B ne lit pas le guide de l''atelier A');
select throws_ok($$select public.update_guide(pg_temp.ref('a'), 'stop')$$, 'SF404', null, 'B ne touche pas au guide de l''atelier A');
select is((select count(*) from public.guide_states), 0::bigint, 'B ne voit aucune ligne de A');

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.my_guide(pg_temp.ref('a')) -> 'seen', '["projects"]'::jsonb, 'le guide d''Alice n''a pas bougé');

/* ── Atelier suspendu : plus aucun droit, rien n'est supprimé ────────────────────────── */

select pg_temp.logout();
update public.organizations set status = 'suspended' where id = pg_temp.ref('a');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.my_guide(pg_temp.ref('a')), null, 'un atelier suspendu ne rend aucun état');
select pg_temp.logout();
update public.organizations set status = 'active' where id = pg_temp.ref('a');

/* ── Client invité ───────────────────────────────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
with p as (insert into public.projects (org_id, title, client_name) values (pg_temp.ref('a'), 'Salon de A', 'Cliente A') returning id)
  insert into ctx select 'project_a', id from p;
select public.invite_guest(pg_temp.ref('project_a'), 'client-a@example.test', 'Cliente A');

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is(public.guest_guide(pg_temp.ref('project_a')), false, 'le client invité n''a pas encore vu sa carte');
select is(public.guest_guide(pg_temp.ref('project_a'), true), true, 'il la note vue');
select is(public.guest_guide(pg_temp.ref('project_a')), true, 'elle ne revient pas');

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select is(public.guest_guide(pg_temp.ref('project_a'), true), null, 'sans invitation, rien ne dit si le projet existe');

/* ── Un visiteur ─────────────────────────────────────────────────────────────────────── */

select pg_temp.anonymous();
select throws_ok($$select public.my_guide('a0000000-0000-0000-0000-00000000000a')$$, '42501', null, 'un visiteur ne lit aucun guide');
select throws_ok($$select public.guest_guide('a0000000-0000-0000-0000-00000000000a')$$, '42501', null, 'un visiteur n''a pas de carte d''invité');
select throws_ok($$select count(*) from public.guide_states$$, '42501', null, 'un visiteur ne lit pas la table');

select pg_temp.logout();
select * from finish();
rollback;
