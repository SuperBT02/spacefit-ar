-- Phase SaaS 3 : étanchéité des fichiers importés entre deux ateliers, enchaînement
-- envoi → analyse → confirmation → conversion, secret des jobs et quota (EF-21, EF-22, EF-24,
-- EF-34, EF-40). Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@atelier-b.test', now()),
  ('dddddddd-0000-0000-0000-000000000004', 'client-a@example.test', now()),
  ('eeeeeeee-0000-0000-0000-000000000005', 'client-b@example.test', now());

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
create function pg_temp.keep_job(key text, answer jsonb) returns void language sql as $$
  insert into ctx values (key, (answer -> 'job' ->> 'id')::uuid, answer -> 'job' ->> 'secret');
$$;

create function pg_temp.analysis() returns jsonb language sql as $$
  select jsonb_build_object('sha256', repeat('a', 64),
    'analysis', jsonb_build_object('declaredUnit', 'mm', 'rawSize', jsonb_build_object('width', 1600, 'depth', 450, 'height', 800)),
    'preview', jsonb_build_object('sizeBytes', 1200, 'triangles', 48, 'sha256', repeat('b', 64)));
$$;
create function pg_temp.conversion() returns jsonb language sql as $$
  select jsonb_build_object('editability', 'solid',
    'dimensions', jsonb_build_object('width', 1.6, 'depth', 0.4499, 'height', 0.8001),
    'report', jsonb_build_object('maxDeviationM', 0.00013, 'parts', 14),
    'outputs', jsonb_build_array(
      jsonb_build_object('kind', 'web', 'sizeBytes', 120000, 'triangles', 38400, 'maxDeviationM', 0.00013, 'sha256', repeat('c', 64)),
      jsonb_build_object('kind', 'usdz', 'sizeBytes', 160000, 'triangles', 38400, 'maxDeviationM', 0.00013, 'sha256', repeat('d', 64))));
$$;

/* ── Jeu d'essai : un fichier par atelier ────────────────────────────────────────────── */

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
insert into ctx select 'asset_a', (public.create_asset(pg_temp.ref('org_a'), 'buffet.step', 'step', 4800000) ->> 'id')::uuid;

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
insert into ctx select 'org_b', pg_temp.make_org('Atelier B', 'atelier-b');
insert into ctx select 'asset_b', (public.create_asset(pg_temp.ref('org_b'), 'table.glb', 'glb', 11200000) ->> 'id')::uuid;
select pg_temp.keep_job('analysis_b', public.asset_uploaded(pg_temp.ref('asset_b'), 'analysis/b/1'));

/* ── Alice ne voit ni ne touche le fichier de B ──────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is((select count(*)::int from public.assets), 1, 'A ne voit que ses fichiers');
select is((select count(*)::int from public.jobs), 0, 'A ne voit pas les jobs de B');
select is(jsonb_array_length(public.asset_list(pg_temp.ref('org_b'))), 0, 'la liste de B est vide pour A');
select is(public.asset_detail(pg_temp.ref('org_b'), pg_temp.ref('asset_b')), null, 'le détail du fichier de B est vide pour A');
select is(public.asset_usage(pg_temp.ref('org_b')), null, 'le quota de B est illisible pour A');
select throws_ok($$ select public.create_asset(pg_temp.ref('org_b'), 'intrus.step', 'step', 10) $$, 'SF404', null, 'A ne dépose rien chez B');
select throws_ok($$ select public.asset_uploaded(pg_temp.ref('asset_b'), 'analysis/intrus') $$, 'SF404', null, 'A ne lance pas l''analyse du fichier de B');
select throws_ok($$ select public.confirm_asset(pg_temp.ref('asset_b'), 0.001, 'front', '', 1, 1, 1, 'conversion/intrus') $$, 'SF404', null, 'A ne confirme pas le fichier de B');
select throws_ok($$ insert into public.assets (org_id, name, format, size_bytes, original_key) values (pg_temp.ref('org_a'), 'x.step', 'step', 1, 'org/x') $$, '42501', null, 'aucune écriture directe dans assets');
select throws_ok($$ update public.assets set status = 'ready' $$, '42501', null, 'aucun changement d''état direct');
select throws_ok($$ insert into public.usage_entries (org_id, kind, job_id) values (pg_temp.ref('org_a'), 'conversion', gen_random_uuid()) $$, '42501', null, 'aucune écriture directe dans le quota');
select throws_ok($$ select callback_hash from public.jobs $$, '42501', null, 'l''empreinte du secret d''un job n''est lisible par personne');

/* ── Original intact et enchaînement (EF-21, EF-24) ──────────────────────────────────── */

select is((select original_key from public.assets where id = pg_temp.ref('asset_a')),
  'org/' || pg_temp.ref('org_a') || '/assets/' || pg_temp.ref('asset_a') || '/original.step', 'la clé de l''original est sous le dossier de l''atelier');
select throws_ok($$ select public.confirm_asset(pg_temp.ref('asset_a'), 0.001, 'front', 'buffet', 1.6, 0.45, 0.8, 'conversion/a/tot') $$, 'SF003', null, 'pas de conversion avant l''analyse');

select pg_temp.keep_job('analysis_a', public.asset_uploaded(pg_temp.ref('asset_a'), 'analysis/a/1'));
select is((select status::text from public.assets where id = pg_temp.ref('asset_a')), 'analysing', 'l''envoi terminé lance l''analyse');
select is(public.asset_uploaded(pg_temp.ref('asset_a'), 'analysis/a/1') -> 'job', 'null'::jsonb, 'rejouer la même demande ne crée pas de second job');
select is((select count(*)::int from public.jobs), 1, 'un seul job d''analyse');
select throws_ok($$ select public.confirm_asset(pg_temp.ref('asset_a'), 0.001, 'front', 'buffet', 1.6, 0.45, 0.8, 'conversion/a/tot2') $$, 'SF003', null, 'pas de conversion sans cotes analysées');

/* ── Résultat d'un job : le secret du job, et lui seul ───────────────────────────────── */

select pg_temp.anonymous();
select throws_ok($$ select public.job_report(pg_temp.ref('analysis_a'), 'faux-secret', true, pg_temp.analysis()) $$, 'SF404', null, 'un secret faux ne rend aucun résultat');
select throws_ok($$ select public.job_report(pg_temp.ref('analysis_a'), pg_temp.secret('analysis_b'), true, pg_temp.analysis()) $$, 'SF404', null, 'le secret d''un autre job ne vaut rien');
select throws_ok($$ select count(*) from public.assets $$, '42501', null, 'sans session, aucune table n''est lisible');
select is(public.job_report(pg_temp.ref('analysis_a'), pg_temp.secret('analysis_a'), true, pg_temp.analysis()), 'recorded', 'le bon secret enregistre l''analyse');
select is(public.job_report(pg_temp.ref('analysis_a'), pg_temp.secret('analysis_a'), false, '{"reason":"failed"}'), 'duplicate', 'un secret ne sert qu''une fois');

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is((select status::text from public.assets where id = pg_temp.ref('asset_a')), 'needs_confirmation', 'après l''analyse, l''artisan doit confirmer');
select is((select key from public.asset_derivatives where asset_id = pg_temp.ref('asset_a') and kind = 'preview'),
  'org/' || pg_temp.ref('org_a') || '/assets/' || pg_temp.ref('asset_a') || '/preview.glb', 'la clé de l''aperçu est calculée par la base');

/* ── Refus hors tolérance : le quota réservé est rendu (EF-22, EF-34) ─────────────────── */

select pg_temp.keep_job('conversion_a', public.confirm_asset(pg_temp.ref('asset_a'), 0.001, 'front', 'buffet', 1.6, 0.45, 0.8, 'conversion/a/1'));
select is((select status::text from public.assets where id = pg_temp.ref('asset_a')), 'converting', 'la confirmation lance la conversion');
select is((public.asset_usage(pg_temp.ref('org_a')) ->> 'used')::numeric, 1::numeric, 'le quota est réservé au lancement');
select pg_temp.anonymous();
select is(public.job_report(pg_temp.ref('conversion_a'), pg_temp.secret('conversion_a'), false,
  '{"reason":"out_of_tolerance","report":{"maxDeviationM":0.0014}}'), 'recorded', 'le refus est enregistré');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is((select status::text || '/' || rejection from public.assets where id = pg_temp.ref('asset_a')), 'rejected/out_of_tolerance', 'hors tolérance : fichier refusé');
select is((public.asset_usage(pg_temp.ref('org_a')) ->> 'used')::numeric, 0::numeric, 'un refus ne débite pas le quota');
select is((select count(*)::int from public.asset_derivatives where asset_id = pg_temp.ref('asset_a') and kind <> 'preview'), 0, 'aucune sortie refusée n''est servie');

/* ── Durée maximale : un job sans réponse est clos et le quota rendu ─────────────────── */

select pg_temp.keep_job('conversion_a2', public.confirm_asset(pg_temp.ref('asset_a'), 0.001, 'front', 'buffet', 1.6, 0.45, 0.8, 'conversion/a/2'));
select pg_temp.logout();
update public.jobs set deadline_at = now() - interval '1 minute' where id = pg_temp.ref('conversion_a2');
select pg_temp.anonymous();
select is(public.job_report(pg_temp.ref('conversion_a2'), pg_temp.secret('conversion_a2'), true, pg_temp.conversion()), 'expired', 'un résultat arrivé après l''échéance est ignoré');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is((select status::text || '/' || rejection from public.assets where id = pg_temp.ref('asset_a')), 'failed/timeout', 'après l''échéance, le fichier est en échec');
select is((public.asset_usage(pg_temp.ref('org_a')) ->> 'used')::numeric, 0::numeric, 'un job expiré ne débite pas le quota');

/* ── Conversion réussie : quota confirmé, fichier figé ───────────────────────────────── */

select pg_temp.keep_job('conversion_a3', public.confirm_asset(pg_temp.ref('asset_a'), 0.001, 'front', 'buffet', 1.6, 0.45, 0.8, 'conversion/a/3'));
select pg_temp.anonymous();
select is(public.job_report(pg_temp.ref('conversion_a3'), pg_temp.secret('conversion_a3'), true, pg_temp.conversion()), 'recorded', 'la conversion est enregistrée');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is((select status::text from public.assets where id = pg_temp.ref('asset_a')), 'ready', 'le fichier est prêt');
select is((select depth_m::numeric from public.assets where id = pg_temp.ref('asset_a')), 0.4499::numeric, 'les cotes gardées sont celles mesurées sur le modèle');
select is((select count(*)::int from public.asset_derivatives where asset_id = pg_temp.ref('asset_a')), 3, 'aperçu, modèle web et version iPhone');
select is((public.asset_usage(pg_temp.ref('org_a')) ->> 'used')::numeric, 1::numeric, 'une conversion réussie confirme le quota');
select throws_ok($$ select public.confirm_asset(pg_temp.ref('asset_a'), 0.01, 'left', 'buffet', 16, 4.5, 8, 'conversion/a/4') $$, 'SF003', null, 'un fichier prêt ne se reconvertit pas : les versions partagées en dépendent');

/* ── Client final : seulement le fichier d'une version partagée de SON projet ────────── */

insert into public.creations (org_id, id, name, schema_version, document)
  values (pg_temp.ref('org_a'), 'c_buffet', 'Buffet importé', 2,
          jsonb_build_object('nodes', jsonb_build_object('n1', jsonb_build_object('kind', 'asset', 'assetId', pg_temp.ref('asset_a')))));
with p as (insert into public.projects (org_id, title) values (pg_temp.ref('org_a'), 'Salon de A') returning id)
  insert into ctx select 'project_a', id from p;
with v as (insert into public.variants (org_id, project_id, label, creation_id)
  values (pg_temp.ref('org_a'), pg_temp.ref('project_a'), 'Chêne', 'c_buffet') returning id)
  insert into ctx select 'variant_a', id from v;
select public.share_version(pg_temp.ref('variant_a'), 1, '', 1.6, 0.45, 0.8);
select public.invite_guest(pg_temp.ref('project_a'), 'client-a@example.test', 'Cliente A');

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is(public.guest_asset(pg_temp.ref('project_a'), pg_temp.ref('asset_a')) ->> 'name', 'buffet.step', 'la cliente de A lit le fichier de la version partagée');
select is(public.guest_asset(pg_temp.ref('project_a'), pg_temp.ref('asset_b')), null, 'elle ne lit aucun autre fichier');
select pg_temp.login('eeeeeeee-0000-0000-0000-000000000005');
select is(public.guest_asset(pg_temp.ref('project_a'), pg_temp.ref('asset_a')), null, 'un client non invité ne lit rien');

select * from finish();
rollback;
