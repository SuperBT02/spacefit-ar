-- Matières de l'atelier : chaque atelier a sa palette, et un meuble publié ne propose au
-- client que des matières qui en viennent.
-- Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@atelier-b.test', now());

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

create temp table ctx (name text primary key, id uuid, secret text) on commit drop;
grant all on ctx to authenticated, anon;
create function pg_temp.ref(key text) returns uuid language sql as $$ select id from ctx where name = key $$;
create function pg_temp.secret(key text) returns text language sql as $$ select secret from ctx where name = key $$;

insert into public.organizations (id, name, slug, showcase_limit) values
  ('a0000000-0000-0000-0000-00000000000a', 'Atelier A', 'atelier-a', 5),
  ('b0000000-0000-0000-0000-00000000000b', 'Atelier B', 'atelier-b', 5);
insert into public.memberships (org_id, user_id, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000002', 'owner');
insert into ctx (name, id) values ('a', 'a0000000-0000-0000-0000-00000000000a'), ('b', 'b0000000-0000-0000-0000-00000000000b');

/* ── Alice compose sa palette ─────────────────────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.workshop_materials(pg_temp.ref('a')), '[]'::jsonb, 'une palette neuve est vide');
select is(
  public.set_workshop_materials(pg_temp.ref('a'), '[{"material":"noyer","label":"Noyer d''Amérique"},{"material":"hetre","label":null},{"material":"marbre-beige-veine","label":"  "}]'),
  '[{"material":"noyer","label":"Noyer d''Amérique"},{"material":"hetre","label":null},{"material":"marbre-beige-veine","label":null}]'::jsonb,
  'la palette garde l''ordre choisi et le nom donné par l''atelier');
select throws_ok(
  $$select public.set_workshop_materials(pg_temp.ref('a'), '[{"material":"hetre"},{"material":"hetre"}]')$$,
  'SF400', null, 'une matière ne figure qu''une fois');
select throws_ok(
  $$select public.set_workshop_materials(pg_temp.ref('a'), '[{"material":"bois de rose !"}]')$$,
  '23514', null, 'une clé mal formée est refusée');
select throws_ok(
  $$select public.set_workshop_materials(pg_temp.ref('a'), (select jsonb_agg(jsonb_build_object('material', 'm' || n)) from generate_series(1, 81) n))$$,
  'SF400', null, 'la palette est plafonnée à 80 matières');
select is(jsonb_array_length(public.workshop_materials(pg_temp.ref('a'))), 3, 'un refus laisse la palette intacte');
select throws_ok(
  $$insert into public.org_materials (org_id, material, position) values (pg_temp.ref('a'), 'chene', 9)$$,
  '42501', null, 'un membre n''écrit pas la table directement');

/* ── La publication respecte la palette ──────────────────────────────────────────────── */

insert into public.creations (org_id, id, name, schema_version, document) values (pg_temp.ref('a'), 'c_buffet', 'Buffet', 1, '{"nodes":{}}');
select throws_ok(
  $$select public.publish_showcase_item(pg_temp.ref('a'), 'c_buffet', 1, 'Buffet', '', 1.6, 0.45, 0.8,
    '{"bois":{"label":"Bois","options":[{"material":"noyer"},{"material":"wenge"}]}}', true, true)$$,
  'SF014', null, 'une matière hors palette ne peut pas être proposée au client');
select lives_ok(
  $$select public.publish_showcase_item(pg_temp.ref('a'), 'c_buffet', 1, 'Buffet', '', 1.6, 0.45, 0.8,
    '{"bois":{"label":"Bois","options":[{"material":"oak"},{"material":"noyer"},{"material":"hetre","finish":"huile"}]}}', true, true)$$,
  'la matière du meuble lui-même passe toujours, les autres viennent de la palette');
select lives_ok(
  $$select public.publish_showcase_item(pg_temp.ref('a'), 'c_buffet', 1, 'Buffet', '', 1.6, 0.45, 0.8, '{}', true, true)$$,
  'un meuble sans choix de matière se publie');

/* ── Bob, d'un autre atelier ─────────────────────────────────────────────────────────── */

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select is(public.workshop_materials(pg_temp.ref('a')), null, 'B ne lit pas la palette de A');
select is((select count(*) from public.org_materials), 0::bigint, 'B ne voit aucune ligne de A dans la table');
select throws_ok(
  $$select public.set_workshop_materials(pg_temp.ref('a'), '[]')$$,
  'SF404', null, 'B ne modifie pas la palette de A');
insert into public.creations (org_id, id, name, schema_version, document) values (pg_temp.ref('b'), 'c_table', 'Table', 1, '{"nodes":{}}');
select lives_ok(
  $$select public.publish_showcase_item(pg_temp.ref('b'), 'c_table', 1, 'Table', '', 2, 0.95, 0.75,
    '{"plateau":{"label":"Plateau","options":[{"material":"chene"},{"material":"wenge"}]}}', true, true)$$,
  'sans palette, un atelier propose toute la bibliothèque');

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(jsonb_array_length(public.workshop_materials(pg_temp.ref('a'))), 3, 'la palette de A n''a pas bougé');

/* ── Un visiteur ─────────────────────────────────────────────────────────────────────── */

select pg_temp.anonymous();
select throws_ok($$select public.workshop_materials('a0000000-0000-0000-0000-00000000000a')$$, '42501', null, 'un visiteur ne lit aucune palette');
select throws_ok($$select count(*) from public.org_materials$$, '42501', null, 'un visiteur ne lit pas la table');

select pg_temp.logout();
select * from finish();
rollback;
