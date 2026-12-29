-- Phase 4 : inscription fermée, administrateur à deux preuves, états et limites d'un
-- atelier, journal en ajout seul, accès au contenu motivé (EF-44).
-- Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(59);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test', now()),
  ('dddddddd-0000-0000-0000-000000000004', 'dave@atelier-d.test', now()),
  ('eeeeeeee-0000-0000-0000-000000000005', 'eve@non-confirmee.test', null),
  ('99999999-0000-0000-0000-000000000009', 'admin@spacefit.test', now());
insert into public.platform_admins (user_id) values ('99999999-0000-0000-0000-000000000009');

create function pg_temp.login(user_id uuid, level text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  -- `aal2` : le code de l'application vient d'être saisi ; `stale` : il l'a été il y a deux heures.
  perform set_config('request.jwt.claims', json_build_object(
    'sub', user_id, 'role', 'authenticated', 'aal', case level when 'stale' then 'aal2' else level end,
    'amr', case when level = 'aal1' then '[]'::json else json_build_array(json_build_object(
      'method', 'totp', 'timestamp', extract(epoch from now() - case level when 'stale' then interval '2 hours' else interval '1 minute' end)::bigint)) end
  )::text, true);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);
end $$;
create function pg_temp.hook(address text) returns text language sql as $$
  select coalesce(public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object('email', address))) -> 'error' ->> 'message', 'allowed');
$$;

create temp table ctx (name text primary key, id uuid) on commit drop;
grant all on ctx to authenticated;
create function pg_temp.ref(key text) returns uuid language sql as $$ select id from ctx where name = key $$;

-- Atelier A, créé hors de l'administrateur pour servir de témoin.
insert into public.organizations (id, name, slug) values ('a0000000-0000-0000-0000-00000000000a', 'Atelier A', 'atelier-a');
insert into public.memberships (org_id, user_id, role) values ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner');

/* ── Un artisan n'est pas administrateur ─────────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.admin_status(), 'none', 'un artisan n''est pas administrateur');
select throws_ok($$select public.admin_organizations()$$, 'SF404', null, 'un artisan ne liste pas les ateliers de la plateforme');
select throws_ok(
  $$select public.admin_create_organization('Pirate', 'pirate', 'pirate@example.test', true, 50, 1000, 10, 30)$$,
  'SF404', null, 'un artisan ne crée pas d''atelier');
select throws_ok($$select public.admin_usage(current_date, current_date)$$, 'SF404', null, 'un artisan ne lit pas la consommation des autres');
select throws_ok($$select public.admin_log('', 10)$$, 'SF404', null, 'un artisan ne lit pas le journal de l''administrateur');
select throws_ok($$select * from public.admin_audit_log$$, '42501', null, 'le journal ne se lit pas par la table');
select throws_ok($$select * from public.organization_invites$$, '42501', null, 'les invitations ne se lisent pas par la table');
select throws_ok($$select * from public.activity_daily$$, '42501', null, 'les compteurs ne se lisent pas par la table');
select throws_ok(
  $$select public.hook_before_user_created('{"user":{"email":"x@example.test"}}'::jsonb)$$,
  '42501', null, 'le crochet d''inscription n''est pas appelable par un utilisateur');
select throws_ok(
  $$update public.organizations set status = 'active', conversion_limit = 9999 where slug = 'atelier-a'$$,
  '42501', null, 'un propriétaire ne change ni son état ni ses limites');

/* ── L'administrateur avec une seule preuve n'a aucun droit ──────────────────────────── */

select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal1');
select is(public.admin_status(), 'needs_second_factor', 'sans deuxième preuve, l''administrateur est invité à la donner');
select throws_ok($$select public.admin_organizations()$$, 'SF404', null, 'sans deuxième preuve, aucune fonction admin ne répond');
select pg_temp.login('99999999-0000-0000-0000-000000000009', 'stale');
select is(public.admin_status(), 'needs_second_factor', 'une deuxième preuve de plus d''une heure est redemandée');
select throws_ok($$select public.admin_organizations()$$, 'SF404', null, 'et aucune fonction admin ne répond d''ici là');

/* ── L'administrateur avec ses deux preuves ──────────────────────────────────────────── */

select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
select is(public.admin_status(), 'ok', 'avec deux preuves, l''administrateur est reconnu');
insert into ctx select 'd', (public.admin_create_organization('Atelier D', 'atelier-d', ' Dave@Atelier-D.test ', false, 20, 1000, 10, 1) ->> 'id')::uuid;
select is(public.admin_organization(pg_temp.ref('d')) ->> 'status', 'pending', 'un atelier créé sans activation est en attente');
select is((select count(*)::int from jsonb_array_elements(public.admin_organizations()) row where row ->> 'slug' in ('atelier-a', 'atelier-d')), 2, 'l''administrateur voit tous les ateliers');
select throws_ok(
  $$select public.admin_create_organization('Doublon', 'atelier-d', 'autre@example.test', true, 20, 1000, 10, 1)$$,
  '23505', null, 'une adresse de vitrine déjà prise est refusée');

/* ── Inscription : seules les adresses connues créent un compte ──────────────────────── */

select pg_temp.logout();
select is(pg_temp.hook('inconnu@example.test'), 'signup_closed', 'une adresse inconnue ne crée pas de compte');
select is(pg_temp.hook('DAVE@atelier-d.test'), 'allowed', 'le propriétaire invité par l''administrateur crée son compte');
insert into private.signup_allowlist (email) values ('futur-admin@spacefit.test');
select is(pg_temp.hook('futur-admin@spacefit.test'), 'allowed', 'une adresse posée à la main crée son compte');
select is(pg_temp.hook(''), 'signup_closed', 'une adresse vide est refusée');

/* ── Le propriétaire invité : rattaché à sa première connexion, bloqué tant que l'atelier attend ── */

select pg_temp.login('eeeeeeee-0000-0000-0000-000000000005');
select is(public.my_organizations(), '[]'::jsonb, 'une adresse non confirmée ne récupère aucune invitation');

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is(public.my_organizations() -> 0 ->> 'status', 'pending', 'le propriétaire voit son atelier, en attente');
select is(public.my_organizations() -> 0 ->> 'role', 'owner', 'il en est le propriétaire');
select throws_ok(
  $$insert into public.creations (org_id, id, name, schema_version, document) values (pg_temp.ref('d'), 'c1', 'Table', 1, '{}')$$,
  '42501', null, 'tant que l''atelier attend, rien ne s''y écrit');

select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
select is(public.admin_set_status(pg_temp.ref('d'), 'active', '') ->> 'status', 'active', 'l''administrateur active l''atelier');

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select lives_ok(
  $$insert into public.creations (org_id, id, name, schema_version, document) values (pg_temp.ref('d'), 'c1', 'Table', 1, '{}')$$,
  'une fois activé, le propriétaire y travaille');
select lives_ok($$select public.record_activity(pg_temp.ref('d'), 'sign_in')$$, 'un membre déclare une connexion pour son atelier');
select throws_ok(
  $$select public.record_activity('a0000000-0000-0000-0000-00000000000a', 'sign_in')$$,
  'SF404', null, 'personne ne gonfle les compteurs d''un autre atelier');
select throws_ok(
  $$select public.record_activity(pg_temp.ref('d'), 'showcase_view')$$,
  'SF400', null, 'les vues de vitrine ne se déclarent pas à la main');

/* ── Limites réglées par l'administrateur ────────────────────────────────────────────── */

insert into public.projects (org_id, title) values (pg_temp.ref('d'), 'Premier projet');
select throws_ok(
  $$insert into public.projects (org_id, title) values (pg_temp.ref('d'), 'Projet de trop')$$,
  'SF010', null, 'la limite de projets actifs bloque le projet suivant');
select throws_ok(
  $$select public.create_asset(pg_temp.ref('d'), 'gros.step', 'step', 2000)$$,
  'SF010', null, 'la limite de stockage bloque un fichier trop lourd');

select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
select is(public.admin_set_limits(pg_temp.ref('d'), 20, 5000, 10, 2) -> 'limits' ->> 'projects', '2', 'l''administrateur relève une limite');
select is(
  (select (row ->> 'signIns')::int from jsonb_array_elements(public.admin_usage(current_date - 1, current_date + 1) -> 'organizations') row
   where row ->> 'orgId' = pg_temp.ref('d')::text),
  1, 'la consommation par atelier compte la connexion déclarée');
select is(
  (select row ->> 'email' from jsonb_array_elements(public.admin_usage(current_date - 1, current_date + 1) -> 'users') row
   where row ->> 'orgId' = pg_temp.ref('d')::text limit 1),
  'dave@atelier-d.test', 'la consommation par utilisateur nomme le membre');

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select lives_ok(
  $$insert into public.projects (org_id, title) values (pg_temp.ref('d'), 'Deuxième projet')$$,
  'la limite relevée laisse passer le projet');

/* ── Accès au contenu : motif, durée, journal ────────────────────────────────────────── */

select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
select throws_ok($$select public.admin_content(pg_temp.ref('d'))$$, 'SF404', null, 'sans accès ouvert, le contenu ne se lit pas');
select throws_ok($$select public.admin_open_content(pg_temp.ref('d'), 'vu')$$, 'SF400', null, 'ouvrir le contenu exige un vrai motif');
select is(
  jsonb_array_length(public.admin_open_content(pg_temp.ref('d'), 'Aide demandée : conversion refusée') -> 'creations'),
  1, 'avec un motif, l''administrateur lit la liste du contenu');
select pg_temp.logout();
select throws_ok(
  $$update public.admin_audit_log set detail = 'effacé'$$, '23514', null, 'le journal ne se modifie pas, même par l''administrateur de la base');
select throws_ok($$delete from public.admin_audit_log$$, '23514', null, 'le journal ne s''efface pas');

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is(jsonb_array_length(public.content_access_log(pg_temp.ref('d'))), 1, 'l''atelier voit l''accès de l''administrateur à son contenu');
select is(public.content_access_log(pg_temp.ref('d')) -> 0 ->> 'reason', 'Aide demandée : conversion refusée', 'avec son motif');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.content_access_log(pg_temp.ref('d')), null, 'un autre atelier ne voit pas ce journal');

/* ── Adresse : le sous-domaine tient, quoi qu'il arrive au domaine propre (EF-42) ───── */

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select throws_ok($$select public.request_domain(pg_temp.ref('d'), 'meubles.atelier-d.tn')$$, 'SF013', null, 'sans accord de l''administrateur, pas de domaine propre');
select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
select is((public.admin_set_domain_allowed(pg_temp.ref('d'), true) ->> 'allowed')::boolean, true, 'l''administrateur ouvre le droit au domaine propre');
select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is(public.request_domain(pg_temp.ref('d'), ' Meubles.Atelier-D.tn ') -> 'domain' ->> 'status', 'pending', 'le propriétaire demande son domaine : en attente');
select throws_ok($$select public.request_domain(pg_temp.ref('d'), 'pas un domaine')$$, '23514', null, 'un nom d''hôte invalide est refusé');
select throws_ok($$select public.admin_set_domain_status(pg_temp.ref('d'), 'active')$$, 'SF404', null, 'un propriétaire ne met pas lui-même son domaine en service');
select throws_ok($$update public.org_domains set status = 'active'$$, '42501', null, 'ni par une écriture directe');
select pg_temp.logout();
set local role anon;
select is(public.public_showcase_host('meubles.atelier-d.tn'), null, 'un domaine en attente ne sert aucune vitrine');
select is(public.public_showcase('atelier-d') ->> 'slug', 'atelier-d', 'pendant ce temps, le sous-domaine continue de fonctionner');
select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
select is(public.admin_set_domain_status(pg_temp.ref('d'), 'active') -> 'domain' ->> 'status', 'active', 'l''administrateur met le domaine en service');
select pg_temp.logout();
set local role anon;
select is(public.public_showcase_host('MEUBLES.atelier-d.tn'), 'atelier-d', 'le domaine en service mène à la vitrine de l''atelier');
select is(public.public_showcase('atelier-d') ->> 'slug', 'atelier-d', 'et le sous-domaine reste valable après');
select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.workshop_domain(pg_temp.ref('d')), null, 'un autre atelier ne lit pas cette adresse');

/* ── Suspension ──────────────────────────────────────────────────────────────────────── */

select pg_temp.login('99999999-0000-0000-0000-000000000009', 'aal2');
select throws_ok($$select public.admin_set_status(pg_temp.ref('d'), 'suspended', '')$$, 'SF400', null, 'suspendre exige un motif');
select public.admin_set_status(pg_temp.ref('d'), 'suspended', 'Test terminé');

select pg_temp.login('dddddddd-0000-0000-0000-000000000004');
select is((select count(*)::int from public.creations), 0, 'suspendu, l''atelier ne lit plus rien, et rien n''est supprimé');

select pg_temp.logout();
select * from finish();
rollback;
