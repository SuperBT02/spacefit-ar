-- Rendus joints à une version (phase 5) : seul l'atelier joint, seulement un rendu réussi aux
-- cotes de la version ; le client invité ne voit que les rendus de la dernière version figée de
-- SON projet, et rien sans invitation valable.
-- Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@atelier-b.test', now()),
  ('cccccccc-0000-0000-0000-000000000003', 'sonia@example.test', now()),
  ('dddddddd-0000-0000-0000-000000000004', 'karim@example.test', now());

create function pg_temp.login(user_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);
end $$;

-- Deux ateliers, chacun avec un projet, une variante, des versions figées et un client invité.
insert into public.organizations (id, name, slug) values
  ('a0000000-0000-0000-0000-00000000000a', 'Atelier A', 'atelier-a'),
  ('b0000000-0000-0000-0000-00000000000b', 'Atelier B', 'atelier-b');
insert into public.memberships (org_id, user_id, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000002', 'owner');
insert into public.creations (org_id, id, name, schema_version, document) values
  ('a0000000-0000-0000-0000-00000000000a', 'c_biblio', 'Bibliothèque', 1, '{}'),
  ('b0000000-0000-0000-0000-00000000000b', 'c_buffet', 'Buffet', 1, '{}');
insert into public.projects (id, org_id, title) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'Salon de A'),
  ('b1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000b', 'Entrée de B');
insert into public.variants (id, org_id, project_id, label, creation_id) values
  ('a2000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000001', 'Noyer', 'c_biblio'),
  ('b2000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000001', 'Chêne', 'c_buffet');
insert into public.document_versions (id, org_id, project_id, variant_id, number, document, schema_version, sha256, width_m, depth_m, height_m) values
  ('a3000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 1, '{}', 1, repeat('a', 64), 1.6, 0.34, 2.0),
  ('a3000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 2, '{}', 1, repeat('b', 64), 1.8, 0.34, 2.1),
  ('b3000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 1, '{}', 1, repeat('c', 64), 1.8, 0.34, 2.1);
insert into public.project_guests (org_id, project_id, email, expires_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000001', 'sonia@example.test', now() + interval '10 days'),
  ('b0000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000001', 'karim@example.test', now() + interval '10 days');

create function pg_temp.render(render_id uuid, org uuid, render_state public.render_state, w numeric, h numeric) returns void language sql as $$
  insert into public.renders (id, org_id, label, recipe, width_m, depth_m, height_m, state, idempotency_key, callback_hash, deadline_at, input_key, output_key, output_bytes)
  values (render_id, org, 'Bibliothèque', '{"ambiance":"studio","angle":"three_quarter","format":"landscape"}', w, 0.34, h, render_state,
          'cle-' || render_id, 'x', now() + interval '20 minutes', 'org/' || org || '/renders/' || render_id || '/model.glb',
          'org/' || org || '/renders/' || render_id || '/image.png', case when render_state = 'succeeded' then 1000 end) $$;
select pg_temp.render('a4000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'succeeded', 1.8, 2.1);
select pg_temp.render('a4000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', 'succeeded', 1.6, 2.0);
select pg_temp.render('a4000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-00000000000a', 'failed', 1.8, 2.1);
select pg_temp.render('b4000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-00000000000b', 'succeeded', 1.8, 2.1);

/* ── L'atelier joint ses rendus ──────────────────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.attach_render('a4000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000002') ->> 'versionId', 'a3000000-0000-0000-0000-000000000002', 'un rendu réussi se joint à la version aux mêmes cotes');
select throws_ok($$ select public.attach_render('a4000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-000000000002') $$, 'SF018', null, 'un rendu aux autres cotes ne se joint pas à cette version');
select is(public.attach_render('a4000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-000000000001') ->> 'versionId', 'a3000000-0000-0000-0000-000000000001', 'il se joint à la version dont il a les cotes');
select throws_ok($$ select public.attach_render('a4000000-0000-0000-0000-000000000003', 'a3000000-0000-0000-0000-000000000002') $$, 'SF003', null, 'un rendu échoué ne se joint pas');
select throws_ok($$ select public.attach_render('a4000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000001') $$, 'SF404', null, 'ni à une version d''un autre atelier');
select throws_ok($$ select public.attach_render('b4000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000002') $$, 'SF404', null, 'on ne joint pas le rendu d''un autre atelier');
select throws_ok($$ update public.renders set version_id = 'a3000000-0000-0000-0000-000000000002' $$, '42501', null, 'la jonction ne s''écrit pas directement');

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select throws_ok($$ select public.attach_render('a4000000-0000-0000-0000-000000000001', null) $$, 'SF404', null, 'Bob ne détache pas un rendu de l''atelier A');
select is(public.attach_render('b4000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000001') ->> 'versionId', 'b3000000-0000-0000-0000-000000000001', 'Bob joint son propre rendu');

/* ── Le client invité ne voit que les rendus de la dernière version de son projet ────── */

select pg_temp.login('cccccccc-0000-0000-0000-000000000003');
select is(jsonb_array_length(public.guest_renders('a1000000-0000-0000-0000-000000000001')), 1, 'Sonia voit un rendu : celui de la dernière version');
select is(public.guest_renders('a1000000-0000-0000-0000-000000000001') -> 0 ->> 'id', 'a4000000-0000-0000-0000-000000000001', 'pas celui d''une version remplacée');
select is(public.guest_render('a1000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000001') ->> 'outputKey',
  'org/a0000000-0000-0000-0000-00000000000a/renders/a4000000-0000-0000-0000-000000000001/image.png', 'elle obtient la clé de son image');
select is(public.guest_render('a1000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000002'), null, 'pas celle d''une version remplacée');
select is(public.guest_render('a1000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000001'), null, 'ni celle d''un autre atelier');
select is(public.guest_renders('b1000000-0000-0000-0000-000000000001'), null, 'elle ne voit rien du projet de B');
select is(public.guest_render('b1000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000001'), null, 'même en nommant un rendu de B');
select is((select count(*) from public.renders)::int, 0, 'elle ne lit pas la table des rendus');
select throws_ok($$ select public.attach_render('a4000000-0000-0000-0000-000000000001', null) $$, 'SF404', null, 'elle ne détache rien');

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is(jsonb_array_length(public.guest_renders('b1000000-0000-0000-0000-000000000001')), 1, 'Karim voit le rendu de son projet');
select is(public.guest_renders('a1000000-0000-0000-0000-000000000001'), null, 'et rien du projet de A');

/* ── Invitation expirée, rendu détaché ───────────────────────────────────────────────── */

select pg_temp.logout();
update public.project_guests set expires_at = now() - interval '1 day' where email = 'karim@example.test';
select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is(public.guest_renders('b1000000-0000-0000-0000-000000000001'), null, 'invitation expirée : plus aucun rendu');

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select public.attach_render('a4000000-0000-0000-0000-000000000001', null) is not null as detached;
select pg_temp.login('cccccccc-0000-0000-0000-000000000003');
select is(public.guest_renders('a1000000-0000-0000-0000-000000000001'), '[]'::jsonb, 'un rendu détaché disparaît pour le client');

select * from finish();
rollback;
