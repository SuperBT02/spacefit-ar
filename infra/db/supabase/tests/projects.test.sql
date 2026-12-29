-- Phase SaaS 2 : étanchéité des projets entre deux ateliers, périmètre du client final,
-- versions figées et verrou de fabrication (EF-03 à EF-06, EF-40).
-- Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@atelier-b.test', now()),
  ('dddddddd-0000-0000-0000-000000000004', 'client-a@example.test', now()),
  ('eeeeeeee-0000-0000-0000-000000000005', 'client-b@example.test', now()),
  ('ffffffff-0000-0000-0000-000000000006', 'non-confirme@example.test', null);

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

create temp table ctx (name text primary key, id uuid) on commit drop;
grant all on ctx to authenticated;
create function pg_temp.ref(key text) returns uuid language sql as $$ select id from ctx where name = key $$;

/* ── Jeu d'essai : un projet par atelier ─────────────────────────────────────────────── */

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
insert into ctx select 'org_a', pg_temp.make_org('Atelier A', 'atelier-a');
insert into public.creations (org_id, id, name, schema_version, document)
  values (pg_temp.ref('org_a'), 'c_biblio', 'Bibliothèque', 1, '{"secret":"A","v":1}');
with p as (insert into public.projects (org_id, title, client_name, space_width_m, space_depth_m, space_height_m)
  values (pg_temp.ref('org_a'), 'Salon de A', 'Cliente A', 2.16, 0.4, 2.42) returning id)
  insert into ctx select 'project_a', id from p;
with v as (insert into public.variants (org_id, project_id, label, creation_id)
  values (pg_temp.ref('org_a'), pg_temp.ref('project_a'), 'Chêne', 'c_biblio') returning id)
  insert into ctx select 'variant_a', id from v;

select public.set_branding(pg_temp.ref('org_a'), '#1F4A3D', null);

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
insert into ctx select 'org_b', pg_temp.make_org('Atelier B', 'atelier-b');
insert into public.creations (org_id, id, name, schema_version, document)
  values (pg_temp.ref('org_b'), 'c_biblio', 'Buffet', 1, '{"secret":"B"}');
with p as (insert into public.projects (org_id, title) values (pg_temp.ref('org_b'), 'Entrée de B') returning id)
  insert into ctx select 'project_b', id from p;
with v as (insert into public.variants (org_id, project_id, label, creation_id)
  values (pg_temp.ref('org_b'), pg_temp.ref('project_b'), 'Noyer', 'c_biblio') returning id)
  insert into ctx select 'variant_b', id from v;
insert into ctx select 'version_b', (public.share_version(pg_temp.ref('variant_b'), 1, 'Première', 1.8, 0.45, 0.8)).id;
select public.invite_guest(pg_temp.ref('project_b'), 'client-b@example.test', 'Client B');

/* ── Alice ne voit ni ne touche le projet de B ───────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is((select count(*)::int from public.projects), 1, 'A ne voit que ses projets');
select is((select count(*)::int from public.variants), 1, 'A ne voit que ses variantes');
select is((select count(*)::int from public.document_versions), 0, 'A ne voit pas les versions de B');
select is((select count(*)::int from public.project_guests), 0, 'A ne voit pas les invités de B');
select is(jsonb_array_length(public.project_list(pg_temp.ref('org_b'))), 0, 'la liste des projets de B est vide pour A');
select is(public.project_detail(pg_temp.ref('org_b'), pg_temp.ref('project_b')), null, 'le détail du projet de B est vide pour A');
select throws_ok(
  $$insert into public.projects (org_id, title) values (pg_temp.ref('org_b'), 'Intrus')$$,
  '42501', null, 'A ne crée pas de projet chez B');
select throws_ok(
  $$insert into public.variants (org_id, project_id, label, creation_id)
    values (pg_temp.ref('org_a'), pg_temp.ref('project_b'), 'Intrus', 'c_biblio')$$,
  '23503', null, 'A ne rattache pas une variante au projet de B');
select throws_ok($$select public.share_version(pg_temp.ref('variant_b'), 1, '', 1, 1, 1)$$, 'SF404', null, 'A ne fige pas une variante de B');
select throws_ok($$select public.invite_guest(pg_temp.ref('project_b'), 'espion@example.test', '')$$, 'SF404', null, 'A n''invite personne sur le projet de B');
select throws_ok($$select public.add_comment(pg_temp.ref('project_b'), null, 'coucou')$$, 'SF404', null, 'A ne commente pas le projet de B');
select throws_ok($$select public.start_production(pg_temp.ref('project_b'))$$, 'SF404', null, 'A ne lance pas la fabrication de B');
select throws_ok(
  $$update public.projects set status = 'in_production' where id = pg_temp.ref('project_a')$$,
  '42501', null, 'le statut d''un projet ne s''écrit pas directement');

/* ── Versions figées (EF-03) ─────────────────────────────────────────────────────────── */

insert into ctx select 'v1', (public.share_version(pg_temp.ref('variant_a'), 1, 'Première proposition', 2.12, 0.34, 2.36)).id;
select is((select number from public.document_versions where id = pg_temp.ref('v1')), 1, 'la première version porte le numéro 1');
select is((select status::text from public.projects where id = pg_temp.ref('project_a')), 'shared', 'partager passe le projet en attente du client');
select matches((select sha256 from public.document_versions where id = pg_temp.ref('v1')), '^[0-9a-f]{64}$', 'la version porte une empreinte SHA-256');

update public.creations set document = '{"secret":"A","v":2}', revision = 2 where id = 'c_biblio';
select is((select document ->> 'v' from public.document_versions where id = pg_temp.ref('v1')), '1', 'retoucher la création ne change pas la version figée');
select throws_ok($$select public.share_version(pg_temp.ref('variant_a'), 1, '', 2.12, 0.34, 2.36)$$, 'SF005', null, 'des cotes mesurées sur une révision dépassée sont refusées');
insert into ctx select 'v2', (public.share_version(pg_temp.ref('variant_a'), 2, 'Portes rehaussées', 2.12, 0.34, 2.36)).id;
select is((select number from public.document_versions where id = pg_temp.ref('v2')), 2, 'toute retouche partagée crée un nouveau numéro');
select isnt(
  (select sha256 from public.document_versions where id = pg_temp.ref('v1')),
  (select sha256 from public.document_versions where id = pg_temp.ref('v2')), 'deux documents différents ont deux empreintes');
select throws_ok($$insert into public.document_versions (org_id, project_id, variant_id, number, document, schema_version, sha256, width_m, depth_m, height_m)
  select org_id, project_id, variant_id, 9, '{}', 1, repeat('0', 64), 1, 1, 1 from public.document_versions limit 1$$,
  '42501', null, 'une version ne s''insère pas directement');

/* ── Verrou de fabrication, avant l'accord (EF-06) ───────────────────────────────────── */

select throws_ok($$select public.confirm_survey(pg_temp.ref('project_a'), 2.156, 0.4, 2.418, 0.9, 2.15)$$, 'SF003', null, 'pas de relevé sans version approuvée');
select throws_ok($$select public.start_production(pg_temp.ref('project_a'))$$, 'SF003', null, 'pas de fabrication sans accord ni relevé');

select public.invite_guest(pg_temp.ref('project_a'), 'Client-A@Example.test', 'Cliente A');
select public.invite_guest(pg_temp.ref('project_a'), 'non-confirme@example.test', '');

/* ── Le client de A : son projet, rien d'autre (EF-04) ───────────────────────────────── */

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is((select count(*)::int from public.projects), 0, 'le client ne lit aucune table directement');
select is((select count(*)::int from public.document_versions), 0, 'le client ne lit aucune version directement');
select is(public.guest_project(pg_temp.ref('project_a')) #>> '{project,title}', 'Salon de A', 'le client ouvre son projet');
select is(public.guest_project(pg_temp.ref('project_a')) #>> '{variants,0,version,number}', '2', 'il voit la dernière version figée');
-- La marque de l'atelier habille l'espace du client (EF-41) : son adresse, deux couleurs, la version du logo.
select is(public.guest_project(pg_temp.ref('project_a')) #>> '{organization,slug}', 'atelier-a', 'il voit l''adresse de son atelier');
select is(public.guest_project(pg_temp.ref('project_a')) #>> '{organization,brand,primary}', '#1f4a3d', 'et la couleur de sa marque');
select is((select array_agg(k order by k) from jsonb_object_keys(public.guest_project(pg_temp.ref('project_a')) -> 'organization') k),
  array['brand', 'name', 'slug'], 'rien d''autre de l''atelier ne lui est rendu');
select is(public.guest_project(pg_temp.ref('project_b')), null, 'le client de A n''ouvre pas le projet de B');
select throws_ok($$select public.guest_decide(pg_temp.ref('project_b'), pg_temp.ref('version_b'), 'approved', '')$$, 'SF404', null, 'il n''approuve rien chez B');
select throws_ok($$select public.guest_add_comment(pg_temp.ref('project_b'), null, 'coucou')$$, 'SF404', null, 'il ne commente pas chez B');
select throws_ok($$select public.guest_decide(pg_temp.ref('project_a'), pg_temp.ref('version_b'), 'approved', '')$$, 'SF404', null, 'il n''approuve pas une version d''un autre projet');
select throws_ok($$select public.guest_decide(pg_temp.ref('project_a'), pg_temp.ref('v1'), 'approved', '')$$, 'SF004', null, 'il n''approuve pas une version remplacée');
select throws_ok($$select public.share_version(pg_temp.ref('variant_a'), 1, '', 1, 1, 1)$$, 'SF404', null, 'le client ne fige aucune version');

select public.guest_decide(pg_temp.ref('project_a'), pg_temp.ref('v2'), 'approved', '');

select pg_temp.login('ffffffff-0000-0000-0000-000000000006');
select is(public.guest_project(pg_temp.ref('project_a')), null, 'une adresse non confirmée n''ouvre rien');

/* ── L'accord, le relevé, puis la fabrication ────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is((select status::text from public.projects where id = pg_temp.ref('project_a')), 'approved', 'l''accord du client approuve le projet');
select is((select sha256 from public.approvals), (select sha256 from public.document_versions where id = pg_temp.ref('v2')), 'l''approbation garde l''empreinte de la version');
select throws_ok($$select public.start_production(pg_temp.ref('project_a'))$$, 'SF003', null, 'approuvé mais sans relevé : pas de fabrication');
select lives_ok($$select public.confirm_survey(pg_temp.ref('project_a'), 2.156, 0.4, 2.418, 0.9, 2.15)$$, 'le relevé se confirme sur la version approuvée');
select lives_ok($$select public.start_production(pg_temp.ref('project_a'))$$, 'accord et relevé réunis : la fabrication démarre');
select throws_ok($$select public.share_version(pg_temp.ref('variant_a'), 1, '', 1, 1, 1)$$, 'SF001', null, 'en fabrication, plus de nouvelle version');
select throws_ok($$update public.projects set title = 'Autre' where id = pg_temp.ref('project_a')$$, 'SF001', null, 'en fabrication, le projet est verrouillé');

/* ── Accès retiré ou expiré : plus aucune donnée (EF-04) ─────────────────────────────── */

select public.revoke_guest((select id from public.project_guests where email = 'client-a@example.test'));
select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is(public.guest_project(pg_temp.ref('project_a')), null, 'un accès retiré n''affiche plus rien');

select pg_temp.logout();
update public.project_guests set expires_at = now() - interval '1 minute' where email = 'client-b@example.test';
select pg_temp.login('eeeeeeee-0000-0000-0000-000000000005');
select is(public.guest_project(pg_temp.ref('project_b')), null, 'un lien expiré n''affiche aucune donnée');

select * from finish();
rollback;
