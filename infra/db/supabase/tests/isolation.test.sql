-- Isolation entre deux organisations. À compléter à CHAQUE migration (voir CLAUDE.md).
-- Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

/* ── Garde-fous de structure : valent pour toute table future ────────────────────────── */

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0, 'toutes les tables publiques ont la RLS activée');

select is(
  (select coalesce(string_agg(t.table_name, ', '), '') from information_schema.tables t
   where t.table_schema = 'public' and t.table_type = 'BASE TABLE'
     and t.table_name not in ('organizations', 'platform_admins')
     and not exists (select 1 from information_schema.columns c
                     where c.table_schema = 'public' and c.table_name = t.table_name and c.column_name = 'org_id')),
  '', 'toutes les tables métier portent org_id');

select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and grantee = 'anon'),
  0, 'le rôle anon n''a aucun droit sur les tables publiques');

select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('DELETE', 'TRUNCATE')),
  0, 'aucune suppression directe possible pour un utilisateur connecté');

/* ── Jeu d'essai : deux artisans, deux organisations ─────────────────────────────────── */

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@atelier-b.test'),
  ('cccccccc-0000-0000-0000-000000000003', 'chloe@sans-atelier.test');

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

create temp table ctx (name text primary key, org_id uuid) on commit drop;
grant all on ctx to authenticated;

-- L'inscription libre est fermée (phase 4) : le jeu d'essai crée ses ateliers comme le fait
-- `admin_create_organization`, sans passer par l'administrateur.
create function pg_temp.make_org(org_name text, org_slug text) returns uuid
language plpgsql security definer as $$
declare created uuid;
begin
  insert into public.organizations (name, slug) values (org_name, org_slug) returning id into created;
  insert into public.memberships (org_id, user_id, role) values (created, auth.uid(), 'owner');
  return created;
end $$;

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
insert into ctx select 'a', pg_temp.make_org('Atelier A', 'atelier-a');
select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
insert into ctx select 'b', pg_temp.make_org('Atelier B', 'atelier-b');

insert into public.creations (org_id, id, name, schema_version, document)
  select org_id, 'c_shared_id', 'Table de B', 1, '{"secret":"B"}' from ctx where name = 'b';

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
insert into public.creations (org_id, id, name, schema_version, document)
  select org_id, 'c_shared_id', 'Table de A', 1, '{"secret":"A"}' from ctx where name = 'a';

/* ── Alice (organisation A) ──────────────────────────────────────────────────────────── */

select is((select count(*)::int from public.organizations), 1, 'A ne voit qu''une organisation');
select is((select slug from public.organizations), 'atelier-a', 'A voit la sienne');
select is((select count(*)::int from public.memberships), 1, 'A ne voit que les adhésions de son organisation');
select is((select role::text from public.memberships), 'owner', 'la créatrice est propriétaire');
select is((select count(*)::int from public.creations), 1, 'A ne voit que ses créations');
select is((select document ->> 'secret' from public.creations), 'A', 'A lit son document, pas celui de B au même identifiant');
select is((select revision from public.creations), 1, 'une création naît en révision 1');

select throws_ok(
  $$insert into public.creations (org_id, id, name, schema_version, document)
    select org_id, 'c_intrus', 'Intrus', 1, '{}' from ctx where name = 'b'$$,
  '42501', null, 'A ne peut pas écrire dans l''organisation B');

select is_empty(
  $$update public.creations set name = 'Piraté', revision = 2
    where org_id = (select org_id from ctx where name = 'b') returning id$$,
  'A ne peut pas modifier une création de B');

select throws_ok(
  $$update public.creations set org_id = (select org_id from ctx where name = 'b'), revision = 2$$,
  '42501', null, 'A ne peut pas déplacer sa création vers B');

select throws_ok(
  $$delete from public.creations$$,
  '42501', null, 'aucune suppression définitive par un utilisateur');

select throws_ok(
  $$insert into public.memberships (org_id, user_id, role)
    select org_id, 'aaaaaaaa-0000-0000-0000-000000000001', 'owner' from ctx where name = 'b'$$,
  '42501', null, 'A ne peut pas s''inscrire dans l''organisation B');

select throws_ok(
  $$insert into public.organizations (name, slug) values ('Pirate', 'pirate')$$,
  '42501', null, 'une organisation ne se crée pas par une écriture directe');

select is_empty(
  $$update public.organizations set name = 'Renommée par A'
    where id = (select org_id from ctx where name = 'b') returning id$$,
  'A ne peut pas renommer l''organisation B');

select throws_ok(
  $$select * from public.platform_admins$$,
  '42501', null, 'la liste des administrateurs de la plateforme est illisible');

select throws_ok(
  $$update public.creations set name = 'Saut', revision = 5$$,
  '23514', null, 'la révision ne peut pas sauter');

select lives_ok(
  $$update public.creations set name = 'Table de A, v2', revision = 2$$,
  'A modifie sa création en passant à la révision suivante');

select is((select updated_by from public.creations), 'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
  'l''auteur de la modification est déduit de la session');

select throws_ok(
  $$select public.create_organization('Autre atelier', 'atelier-c')$$,
  '42501', null, 'un artisan ne crée plus d''organisation lui-même');

/* ── Bob (organisation B) : rien n'a bougé ───────────────────────────────────────────── */

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select is((select count(*)::int from public.organizations), 1, 'B ne voit qu''une organisation');
select is((select name from public.organizations), 'Atelier B', 'l''organisation B n''a pas été renommée');
select is((select count(*)::int from public.creations), 1, 'B ne voit que ses créations');
select is((select name from public.creations), 'Table de B', 'la création de B est intacte');
select is((select revision from public.creations), 1, 'la révision de B n''a pas changé');
select is((select count(*)::int from public.memberships), 1, 'B ne voit que les adhésions de son organisation');

/* ── Chloé (connectée, sans organisation) ────────────────────────────────────────────── */

select pg_temp.login('cccccccc-0000-0000-0000-000000000003');
select is((select count(*)::int from public.organizations), 0, 'sans adhésion, aucune organisation visible');
select is((select count(*)::int from public.creations), 0, 'sans adhésion, aucune création visible');

/* ── Visiteur non connecté ───────────────────────────────────────────────────────────── */

select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$select * from public.creations$$, '42501', null, 'un visiteur ne lit aucune création');
select throws_ok($$select * from public.organizations$$, '42501', null, 'un visiteur ne lit aucune organisation');
select throws_ok(
  $$select public.create_organization('Anonyme', 'anonyme')$$,
  '42501', null, 'un visiteur ne crée pas d''organisation');

select pg_temp.logout();
select * from finish();
rollback;
